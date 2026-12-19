import {
  type Span,
  type RangedFile,
  spanUrl,
  maxSpan,
  MiB,
  checkSpan,
  checkIdentity,
  networkError,
  statusError,
} from '../lib/ranges'

// DuckDB's synchronous handle protocol is confined to the dedicated worker.
// Capture the transports before the SQL sandbox disables network globals.
// Only this fixed file and valid, bounded reads are available to DuckDB.
const Reader = globalThis.XMLHttpRequest
const get = globalThis.fetch.bind(globalThis)
const capacity = 32 * MiB
export type Block = { at: number; length: number }
export class RangeHandle {
  private cache: Span[] = []
  private cached = 0
  private count = 0
  private limit = 0
  private progress?: (n: number) => void
  constructor(private readonly file: RangedFile) {}
  getSize() {
    return this.file.size
  }
  flush() {}
  begin(limitMiB: number, progress: (n: number) => void) {
    this.count = 0
    this.limit = limitMiB * MiB
    this.progress = progress
  }
  get transferred() {
    return this.count
  }
  // Returns an existing slice or a gap that ends before the next cached byte.
  private find(at: number, end: number): Span | number {
    let stop = Math.min(end, at + maxSpan)
    for (const block of this.file.seed) {
      if (block.at <= at && at < block.at + block.bytes.length) return block
      if (block.at > at) stop = Math.min(stop, block.at)
    }
    for (let i = 0; i < this.cache.length; i++) {
      const block = this.cache[i]
      if (block.at <= at && at < block.at + block.bytes.length) {
        this.cache.splice(i, 1)
        this.cache.unshift(block)
        return block
      }
      if (block.at > at) stop = Math.min(stop, block.at)
    }
    return stop
  }
  private save(block: Span) {
    this.count += block.bytes.length
    this.progress?.(this.count)
    this.cache.unshift(block)
    this.cached += block.bytes.length
    while (this.cached > capacity || this.cache.length > 1024) this.cached -= this.cache.pop()!.bytes.length
    return block
  }
  private readSpan(at: number, end: number): Span {
    const stop = this.find(at, end)
    if (typeof stop !== 'number') return stop
    if (this.count + stop - at > this.limit)
      throw new Error(
        'Remote read limit reached at ' +
          this.limit / MiB +
          ' MiB. Select fewer columns, limit the input rows or adjust the limit in Scope.',
      )
    const req = new Reader()
    try {
      req.open('GET', spanUrl(this.file.endpoint, at, stop - 1), false)
      req.responseType = 'arraybuffer'
      req.setRequestHeader('Range', 'bytes=' + at + '-' + (stop - 1))
      req.send()
    } catch {
      throw new Error(networkError)
    }
    if (req.status !== 206) throw new Error(statusError(req.status))
    checkSpan((n) => req.getResponseHeader(n), this.file, at, stop - 1)
    if (!req.response || req.response.byteLength !== stop - at) throw new Error('Incomplete Parquet read.')
    return this.save({ at, bytes: new Uint8Array(req.response as ArrayBuffer) })
  }
  read(out: Uint8Array, { at }: { at: number }) {
    if (!Number.isSafeInteger(at) || at < 0 || at > this.file.size)
      throw new Error('Invalid position in the Parquet file.')
    const end = Math.min(at + out.byteLength, this.file.size)
    let offset = at
    while (offset < end) {
      const { at: start, bytes } = this.readSpan(offset, end)
      const part = bytes.subarray(offset - start, end - start)
      out.set(part, offset - at)
      offset += part.length
    }
    return offset - at
  }
  // Only for ranges known to be needed (the projected preview or a full,
  // unfiltered aggregation). With other plans DuckDB itself decides what to
  // skip. No speculative fetch for a filtered query, LIMIT or COUNT(*).
  async warm(blocks: Block[]) {
    if (!blocks.length || blocks.length > 1024) return
    const merged: { at: number; end: number }[] = []
    for (const { at, length } of blocks.sort((a, b) => a.at - b.at)) {
      if (
        !Number.isSafeInteger(at) ||
        !Number.isSafeInteger(length) ||
        at < 4 ||
        length <= 0 ||
        at + length > this.file.size
      )
        return
      const prior = merged.at(-1)
      if (prior && at - prior.end <= 512) prior.end = Math.max(prior.end, at + length)
      else merged.push({ at, end: at + length })
    }
    const gaps: Block[] = []
    let total = 0
    for (const { at, end } of merged) {
      let cursor = at
      while (cursor < end) {
        const part = this.find(cursor, end)
        if (typeof part === 'number') {
          gaps.push({ at: cursor, length: part - cursor })
          total += part - cursor
          if (total > capacity || this.count + total > this.limit) return
          cursor = part
        } else cursor = part.at + part.bytes.length
      }
    }
    if (!gaps.length) return
    // A public ClickHouse query can need many tiny, disjoint chunks.
    // Send at most 16 ranges per relay call. Direct and signed URLs always
    // use standard single-range HTTP and keep their original query string.
    const packets: Block[][] = []
    let size = 0
    for (const gap of gaps) {
      const current = packets.at(-1)
      if (!current || !this.file.relay || current.length >= 16 || size + gap.length > MiB) {
        packets.push([gap])
        size = gap.length
      } else {
        current.push(gap)
        size += gap.length
      }
    }
    const controller = new AbortController()
    const next = async () => {
      while (!controller.signal.aborted) {
        const packet = packets.shift()
        if (!packet) return
        const batch = packet.length > 1
        const { at, length: firstLength } = packet[0]
        const end = at + firstLength - 1
        const ranges = packet.map((p) => p.at + '-' + (p.at + p.length - 1)).join(',')
        const length = packet.reduce((n, p) => n + p.length, 0)
        const url = batch ? this.file.endpoint + '&batch=' + ranges : spanUrl(this.file.endpoint, at, end)
        const r = await get(url, {
          headers: batch ? {} : { Range: 'bytes=' + ranges },
          signal: controller.signal,
          credentials: 'same-origin',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          redirect: this.file.relay ? 'error' : 'follow',
        })
        if (r.status !== (batch ? 200 : 206)) throw new Error(statusError(r.status))
        if (batch) {
          if (r.headers.get('x-trama-ranges') !== ranges) throw new Error('Unexpected Parquet ranges.')
          checkIdentity((n) => r.headers.get(n), this.file, Number(r.headers.get('x-trama-size')))
        } else checkSpan((n) => r.headers.get(n), this.file, at, end)
        const bytes = new Uint8Array(length)
        const reader = r.body?.getReader()
        if (!reader) throw new Error(networkError)
        let received = 0
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (received + value.length > length)
            throw new Error('The Parquet chunk exceeds the requested size.')
          bytes.set(value, received)
          received += value.length
        }
        if (received !== length) throw new Error('Incomplete Parquet read.')
        let offset = 0
        for (const gap of packet) {
          this.save({ at: gap.at, bytes: batch ? bytes.slice(offset, offset + gap.length) : bytes })
          offset += gap.length
        }
      }
    }
    try {
      const concurrency = packets.some((p) => p.length > 1) ? 2 : 6
      await Promise.all(Array.from({ length: Math.min(packets.length, concurrency) }, next))
    } catch (e) {
      controller.abort()
      if (e instanceof TypeError) throw new Error(networkError)
      throw e
    }
  }
}
