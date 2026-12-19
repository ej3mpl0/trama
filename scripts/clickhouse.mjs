// Public, read-only range relay for datasets.clickhouse.com, which serves
// ranges but does not allow browser CORS. No arbitrary hosts, SQL or uploads.
import { Agent, get } from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'

const pool = new Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 4, proxyEnv: process.env })
const prefix = '/api/clickhouse'
const MiB = 1024 * 1024
const common = {
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'private, no-store, no-transform',
  'Content-Security-Policy': "default-src 'none'; sandbox",
}
const failure = (status) => new Response(null, { status, headers: common })
let active = 0

export function parseRead(url, headers) {
  const params = url.searchParams
  const path = params.get('file') ?? ''
  if (path.length > 512 || !/^(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.parquet$/i.test(path)) return 404
  const range = headers.get('range')
  const single = params.get('r')
  const batch = params.get('batch')
  if (params.getAll('file').length !== 1 || params.size !== 1 + Number(single !== null || batch !== null))
    return 400
  if (range && !/^bytes=\d+-\d+$/.test(range)) return 416
  if (range && (batch !== null || (single !== null && range !== 'bytes=' + single))) return 416
  const spec = batch ?? single ?? range?.slice(6)
  if (!spec || spec.length > 768) return 416
  const parts = spec.split(',')
  if (batch !== null && (parts.length < 2 || parts.length > 16)) return 416
  if (batch === null && parts.length !== 1) return 416
  const spans = []
  let bytes = 0
  for (const part of parts) {
    if (!/^(0|[1-9]\d*)-(0|[1-9]\d*)$/.test(part)) return 416
    const [start, end] = part.split('-').map(Number)
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      end < start ||
      start <= (spans.at(-1)?.end ?? -1)
    )
      return 416
    bytes += end - start + 1
    if (bytes > (batch === null ? 4 * MiB : MiB)) return 416
    spans.push({ start, end })
  }
  return { path, batch, spans }
}

function requestSpan(path, { start, end }, signal) {
  return new Promise((resolve, reject) => {
    const req = get(
      'https://datasets.clickhouse.com/' + path,
      {
        agent: pool,
        headers: { Range: 'bytes=' + start + '-' + end, 'Accept-Encoding': 'identity' },
        signal,
      },
      (r) => {
        if (r.statusCode !== 206) {
          const code = r.statusCode
          r.destroy()
          if ([403, 404, 416, 429].includes(code)) return resolve(code)
          return reject(new Error('Upstream unavailable'))
        }
        const span = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers['content-range'] || '')
        const size = span ? Number(span[3]) : 0
        const last = Math.min(end, size - 1)
        const length = last - start + 1
        if (
          !span ||
          !Number.isSafeInteger(size) ||
          Number(span[1]) !== start ||
          Number(span[2]) !== last ||
          length <= 0 ||
          Number(r.headers['content-length']) !== length ||
          (r.headers['content-encoding'] && r.headers['content-encoding'] !== 'identity')
        ) {
          r.destroy()
          return resolve(502)
        }
        const body = Buffer.alloc(length)
        let used = 0
        r.on('data', (chunk) => {
          if (used + chunk.length > length) return r.destroy(new Error('Oversized chunk'))
          chunk.copy(body, used)
          used += chunk.length
        })
        r.once('error', reject)
        r.once('end', () => {
          if (used !== length) return reject(new Error('Truncated response'))
          resolve({
            body,
            size,
            range: r.headers['content-range'],
            tag: r.headers.etag,
            modified: r.headers['last-modified'],
          })
        })
      },
    )
    req.once('error', reject)
  })
}

// No retry for denied access, invalid ranges, changed versions or rate limits.
async function readSpan(path, interval, signal) {
  try {
    return await requestSpan(path, interval, signal)
  } catch {
    signal.throwIfAborted()
    await delay(120, undefined, { signal })
    return requestSpan(path, interval, signal)
  }
}

export async function relay(request) {
  if (request.method !== 'GET') return failure(405)
  if (request.headers.get('sec-fetch-site') === 'cross-site') return failure(403)
  const read = parseRead(new URL(request.url), request.headers)
  if (typeof read === 'number') return failure(read)
  if (active >= 24) return failure(429)
  active++
  const local = new AbortController()
  const signal = AbortSignal.any([local.signal, request.signal, AbortSignal.timeout(30000)])
  try {
    const { path, spans, batch } = read
    // A batch is an ordered, concatenated body of at most 1 MiB. Check the
    // identity of every response before returning any bytes to the worker.
    const results = []
    for (let i = 0; i < spans.length; i += 4) {
      const group = await Promise.all(spans.slice(i, i + 4).map((range) => readSpan(path, range, signal)))
      for (const result of group) {
        if (typeof result === 'number') return failure(result)
        const first = results[0]
        if (
          first &&
          (result.size !== first.size || result.tag !== first.tag || result.modified !== first.modified)
        )
          return failure(409)
        results.push(result)
      }
    }
    const first = results[0]
    const headers = new Headers(common)
    if (batch) {
      if (spans.at(-1).end >= first.size) return failure(416)
      // A CDN can compress a 200 response and weaken or replace its ETag.
      // The source identity belongs to the Parquet object, not this batch.
      if (first.tag) headers.set('X-Trama-Source-ETag', first.tag)
      if (first.modified) headers.set('X-Trama-Source-Last-Modified', first.modified)
      const body = Buffer.concat(results.map((result) => result.body))
      headers.set('X-Trama-Ranges', batch)
      headers.set('X-Trama-Size', String(first.size))
      headers.set('Content-Type', 'application/octet-stream')
      headers.set('Content-Length', String(body.length))
      return new Response(body, { status: 200, headers })
    }
    if (first.tag) headers.set('ETag', first.tag)
    if (first.modified) headers.set('Last-Modified', first.modified)
    headers.set('Content-Type', 'application/vnd.apache.parquet')
    headers.set('Content-Length', String(first.body.length))
    headers.set('Content-Range', first.range)
    headers.set('Accept-Ranges', 'bytes')
    return new Response(first.body, { status: 206, headers })
  } catch {
    return failure(502)
  } finally {
    local.abort()
    active--
  }
}

// Dev, preview and the standalone server use the same handler as Vercel.
export function clickhouse(req, res, next) {
  if (req.url?.split('?')[0] !== prefix) return next()
  const controller = new AbortController()
  res.once('close', () => {
    if (!res.writableFinished) controller.abort()
  })
  const request = {
    url: 'http://localhost' + req.url,
    method: req.method,
    headers: new Headers(req.headers),
    signal: controller.signal,
  }
  void relay(request)
    .then(async (response) => {
      if (res.destroyed) return
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined)
    })
    .catch(() => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
}
