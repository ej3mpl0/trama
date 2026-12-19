// Build the downloadable ZIP and a manifest for the exact files in this web build.
import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { unzipSync, zipSync } from 'fflate'
import { strict as assert } from 'node:assert'

const output = 'dist/app/downloads/'
const files = {
  'Trama.html': 'dist/offline/Trama.html',
  'LICENSE.txt': 'LICENSE',
  'THIRD-PARTY-NOTICES.txt': 'public/engine/licenses.txt',
  'README.txt': 'docs/offline.txt',
}
for (const name of ['taxis_nyc', 'sales', 'sensors', 'requests'])
  files['examples/' + name + '.parquet'] = 'public/examples/' + name + '.parquet'
for (const name of ['cases.sql', 'queries.sql', 'incident.sql', 'trips.csv', 'incident.csv'])
  files['examples/' + name] = 'docs/' + name

const inputs = {}
for (const name of Object.keys(files).sort()) inputs['Trama/' + name] = await readFile(files[name])
const bundle = zipSync(inputs, { level: 6, mtime: new Date(2026, 0, 1) })
const decoded = unzipSync(bundle)
for (const [name, data] of Object.entries(inputs)) assert(data.equals(decoded[name]), name + ' differs')
await mkdir(output, { recursive: true })
const archive = 'Trama-offline.zip'
await writeFile(output + archive, bundle)

const hash = (data) => createHash('sha256').update(data).digest('hex')
const checksums = [hash(bundle) + '  ' + archive]
for (const file of ['trama.mp4', 'trama.webm', 'trama.vtt', 'post.txt']) {
  checksums.push(hash(await readFile('dist/app/media/' + file)) + '  ' + file)
}
await writeFile(output + 'SHA256SUMS.txt', checksums.join('\n') + '\n')
console.log(
  archive +
    ' · ' +
    (bundle.length / 1048576).toFixed(1) +
    ' MiB · verified ' +
    Object.keys(files).length +
    ' entries',
)
