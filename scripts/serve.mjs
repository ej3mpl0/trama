// Static application, plus a bounded public ClickHouse byte reader.
// No route accepts a Parquet upload or runs SQL.
import { clickhouse } from './clickhouse.mjs'
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { extname, resolve, relative } from 'node:path'
import { pipeline } from 'node:stream'
import { createBrotliCompress, createGzip, constants } from 'node:zlib'
import { promisify } from 'node:util'
import { createWriteStream } from 'node:fs'
const pipe = promisify(pipeline)
const base = resolve('dist/app')
const opt = (name, defaultValue) =>
  process.argv.find((x) => x.startsWith('--' + name + '='))?.split('=')[1] ?? defaultValue
const port = Number(opt('port', '3000'))
const host = opt('host', '127.0.0.1')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.sql': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.srt': 'application/x-subrip; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.parquet': 'application/vnd.apache.parquet',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
}
const csp =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; font-src 'self' data:; connect-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'"
async function compress(root) {
  for (const child of await readdir(root, { withFileTypes: true })) {
    const file = resolve(root, child.name)
    if (child.isDirectory()) {
      await compress(file)
      continue
    }
    if (!/\.(wasm|js|css|html|json)$/.test(file)) continue
    const m = await stat(file)
    if (m.size < 700) continue
    const br = await stat(file + '.br').catch(() => null)
    if (br && br.mtimeMs >= m.mtimeMs) continue
    await Promise.all([
      pipe(
        createReadStream(file),
        createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
        createWriteStream(file + '.br'),
      ),
      pipe(createReadStream(file), createGzip({ level: 6 }), createWriteStream(file + '.gz')),
    ])
  }
}
if (process.argv.includes('--compress')) {
  await compress(base)
} else {
  await stat(base + '/index.html')
  async function serve(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', csp)
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()')
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD' })
      res.end()
      return
    }
    try {
      const { pathname } = new URL(req.url, 'http://localhost')
      const name = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
      const file = resolve(base, '.' + name)
      const type = types[extname(name)]
      if (!type || relative(base, file).startsWith('..')) throw Error()
      // A standalone movie navigation creates a media document. Its own
      // response must permit the video, including partial responses.
      const video = type.startsWith('video/')
      if (name === '/index.html')
        res.setHeader(
          'Content-Security-Policy',
          csp.replace("connect-src 'self'", "connect-src 'self' https:"),
        )
      if (video || name === '/demo.html') res.setHeader('Content-Security-Policy', csp + "; media-src 'self'")

      const accepts = req.headers['accept-encoding'] ?? ''
      let path = file
      for (const [method, suffix] of [
        ['br', '.br'],
        ['gzip', '.gz'],
      ]) {
        if (
          accepts.includes(method) &&
          (await stat(file + suffix)
            .then((t) => t.isFile())
            .catch(() => false))
        ) {
          path = file + suffix
          res.setHeader('Content-Encoding', method)
          break
        }
      }
      const info = await stat(path)
      if (!info.isFile()) throw Error()
      res.setHeader('Content-Type', type)
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader(
        'Cache-Control',
        name.startsWith('/assets/') ? 'private,max-age=31536000,immutable' : 'private,no-cache',
      )
      const tag = '"' + info.size.toString(16) + '-' + Math.round(info.mtimeMs).toString(16) + '"'
      res.setHeader('ETag', tag)
      if (name.startsWith('/downloads/'))
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="' + encodeURIComponent(name.split('/').at(-1)) + '"',
        )
      if (req.headers['if-none-match'] === tag) {
        res.writeHead(304)
        res.end()
        return
      }
      let range
      if (video || name.endsWith('.parquet')) {
        res.setHeader('Accept-Ranges', 'bytes')
        const raw = req.headers.range
        const current = !req.headers['if-range'] || req.headers['if-range'] === tag
        // Single byte ranges suffice for native streaming and seeking. Fall
        // back to a normal response for multi-part or unknown range units.
        const match = raw && current && req.method === 'GET' && /^bytes=(\d*)-(\d*)$/i.exec(raw)
        if (match && (match[1] || match[2])) {
          const start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]))
          const end = match[1] && match[2] ? Math.min(info.size - 1, Number(match[2])) : info.size - 1
          if (start > end || start >= info.size) {
            res.writeHead(416, { 'Content-Range': 'bytes */' + info.size, 'Content-Length': '0' })
            res.end()
            return
          }
          range = { start, end }
          res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + info.size)
        }
      }
      res.setHeader('Content-Length', range ? range.end - range.start + 1 : info.size)
      res.writeHead(range ? 206 : 200)
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      pipeline(createReadStream(path, range), res, () => {})
    } catch {
      res.writeHead(404)
      res.end()
    }
  }
  const server = createServer((req, res) => clickhouse(req, res, () => void serve(req, res)))
  server.listen(port, host, () => console.log('Trama listening at http://' + host + ':' + port))
}
