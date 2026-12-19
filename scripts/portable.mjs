// Self-contained HTML. No CDN, file:// fetch or cross-origin isolation needed.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
const source = 'dist/portable/'
const assets = [
  'engine/fingerprint.js',
  'engine/licenses.txt',
  'engine/query.js',
  'engine/duckdb.wasm',
  'engine/parquet.wasm',
  'engine/icu.wasm',
  'engine/json.wasm',
  'examples/taxis_nyc.parquet',
  'examples/sales.parquet',
  'examples/sensors.parquet',
  'examples/requests.parquet',
]
let html = await readFile(source + 'index.html', 'utf8')
const jsTag = html.match(/<script type="module" crossorigin src="\.\/(.*?)"><\/script>/)
const cssTag = html.match(/<link rel="stylesheet" crossorigin href="\.\/(.*?)">/)
if (!jsTag || !cssTag) throw new Error('Build assets are missing.')
const js = (await readFile(source + jsTag[1], 'utf8')).replace(/<\/script/gi, '<\\/script')
const css = await readFile(source + cssTag[1], 'utf8')
const inlined = await Promise.all(
  assets.map(async (path) => {
    const data = await readFile('public/' + path)
    const hash = createHash('sha256').update(data).digest('hex')
    const cache = 'dist/portable-cache/' + hash + '.gz'
    let compressed
    try {
      compressed = await readFile(cache)
    } catch {
      compressed = gzipSync(data, { level: 8 })
      await mkdir('dist/portable-cache', { recursive: true })
      await writeFile(cache, compressed)
    }
    return (
      '<script type="application/octet-stream" id="asset-' +
      path +
      '">' +
      compressed.toString('base64') +
      '</script>'
    )
  }),
)
const scriptHash = createHash('sha256').update(js).digest('base64')
const csp =
  "default-src 'none'; script-src 'sha256-" +
  scriptHash +
  "' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'"
html = html
  .replace('<head>', '<head>\n<meta http-equiv="Content-Security-Policy" content="' + csp + '">')
  .replace(jsTag[0], '')
  .replace(cssTag[0], () => '<style>' + css + '</style>')
  .replace('</body>', () => inlined.join('\n') + '\n<script type="module">' + js + '</script>\n</body>')
await mkdir('dist/offline', { recursive: true })
await writeFile('dist/offline/Trama.html', html)
console.log('Trama.html · ' + (Buffer.byteLength(html) / 1048576).toFixed(1) + ' MiB')
