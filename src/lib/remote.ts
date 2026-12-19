import {
  type RangedFile,
  type Identity,
  type Span,
  type DataFile,
  spanUrl,
  contentRange,
  checkSpan,
  identity,
  statusError,
  networkError,
  missingRange,
  parseLink,
  bridgePath,
  sourceName,
  maxWhole,
  probeSize,
  maxSpan,
  MiB,
} from './ranges'

const invalid = 'This URL did not return valid Parquet data. Check that it points directly to the file.'
const marker = (b: Uint8Array, i: number) =>
  b[i] === 80 && b[i + 1] === 65 && b[i + 2] === 82 && b[i + 3] === 49

// A server can ignore Range, omit a length or lie about it. Check headers
// before reading and enforce the byte cap again on the decoded stream.
async function bounded(r: Response, max: number, exact?: number) {
  const size = r.headers.get('content-length')
  if (size !== null && Number(size) > max) throw new Error(missingRange)
  if (!r.body) throw new Error(invalid)
  const reader = r.body.getReader()
  const pieces: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > max) {
      void reader.cancel().catch(() => {})
      throw new Error(missingRange)
    }
    pieces.push(value)
  }
  if (exact !== undefined && length !== exact) throw new Error('Incomplete Parquet file. Try reconnecting.')
  const out = new Uint8Array(length)
  let at = 0
  for (const piece of pieces) {
    out.set(piece, at)
    at += piece.length
  }
  return out
}
function inMemory(b: Uint8Array<ArrayBuffer>, name: string, lastModified: number) {
  if (!marker(b, 0) || b.length < 12 || !marker(b, b.length - 4)) throw new Error(invalid)
  return new File([b], name, { type: 'application/vnd.apache.parquet', lastModified })
}
export async function connectUrl(
  input: string,
  signal: AbortSignal,
  progress: (text: string) => void,
): Promise<{ file: DataFile; address: string }> {
  const url = parseLink(input, location.origin)
  const path = bridgePath(url)
  const endpoint = path ? new URL(path, location.href).href : url.href
  const local = new URL(endpoint).origin === location.origin
  const name = sourceName(url)
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, 60000)
  const request = async (start?: number, end?: number) => {
    const r = await fetch(start === undefined ? endpoint : spanUrl(endpoint, start, end!), {
      method: start === undefined ? 'HEAD' : 'GET',
      headers: start === undefined ? {} : { Range: 'bytes=' + start + '-' + end },
      credentials: local ? 'same-origin' : 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
      redirect: local ? 'error' : 'follow',
    })
    if (!r.ok) throw new Error(statusError(r.status))
    return r
  }
  const span = async (f: Identity, at: number, end: number): Promise<Span> => {
    const r = await request(at, end - 1)
    if (r.status !== 206) throw new Error(statusError(r.status))
    checkSpan((n) => r.headers.get(n), f, at, end - 1)
    return { at, bytes: await bounded(r, end - at, end - at) }
  }
  try {
    signal.throwIfAborted()
    const first = await request(0, probeSize - 1)
    const header = (n: string) => first.headers.get(n)
    if (first.status === 200) {
      progress('Reading the file into memory…')
      const data = await bounded(first, maxWhole)
      return { file: inMemory(data, name, identity(header, data.length).lastModified), address: url.href }
    }
    if (first.status !== 206) throw new Error(statusError(first.status))
    // Content-Range is not a CORS-safelisted response header. Recover the
    // total from HEAD for hosts that only expose Content-Length.
    let size = contentRange(header)?.size
    if (!size) {
      // The requested range ended early, so this is a complete small file.
      // Check both Parquet markers before accepting it. Presigned GETs often
      // cannot be reused for HEAD.
      const length = Number(header('content-length'))
      if (Number.isSafeInteger(length) && length >= 12 && length < probeSize) {
        const data = await bounded(first, length, length)
        return { file: inMemory(data, name, identity(header, length).lastModified), address: url.href }
      }
      const head = await request()
      size = Number(head.headers.get('content-length'))
      if (!Number.isSafeInteger(size) || size <= 0)
        throw new Error('The server must expose Content-Range or return the size in a HEAD response.')
    }
    const f = identity(header, size)
    const len = Math.min(size, probeSize)
    checkSpan(header, f, 0, len - 1)
    const start = await bounded(first, len, len)
    if (!marker(start, 0) || size < 12) throw new Error(invalid)
    if (size <= 4 * MiB) {
      const data = new Uint8Array(size)
      data.set(start)
      if (size > len) data.set((await span(f, len, size)).bytes, len)
      return { file: inMemory(data, name, f.lastModified), address: url.href }
    }
    progress('Reading the schema and row count…')
    const mid = Math.floor((size - probeSize) / 2)
    const [center, tail] = await Promise.all([span(f, mid, mid + probeSize), span(f, size - probeSize, size)])
    if (!marker(tail.bytes, probeSize - 4)) throw new Error(invalid)
    const footer = new DataView(tail.bytes.buffer).getUint32(probeSize - 8, true) + 8
    if (footer < 9 || footer > size - 4) throw new Error(invalid)
    if (footer > 32 * MiB) throw new Error('The schema exceeds 32 MiB. Open this Parquet file locally.')
    const more: Promise<Span>[] = []
    for (let i = size - footer; i < tail.at; i += maxSpan)
      more.push(span(f, i, Math.min(tail.at, i + maxSpan)))
    const file: RangedFile = {
      kind: 'ranges',
      name,
      endpoint,
      relay: Boolean(path),
      ...f,
      seed: [{ at: 0, bytes: start }, center, tail, ...(await Promise.all(more))],
    }
    return { file, address: url.href }
  } catch (e) {
    if (signal.aborted) throw signal.reason
    if (controller.signal.aborted) throw new Error('The server took too long to respond. Try again.')
    controller.abort()
    if (e instanceof TypeError) throw new Error(networkError)
    throw e
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}
