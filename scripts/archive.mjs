// Build downloads and checksums from the exact assets in this web build.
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

const media = 'dist/app/media/'
const hash = (data) => createHash('sha256').update(data).digest('hex')
const checksums = []
await mkdir(output, { recursive: true })

async function archive(name, folder, paths, level) {
  const inputs = {}
  for (const key of Object.keys(paths).sort()) inputs[folder + '/' + key] = await readFile(paths[key])
  const bundle = zipSync(inputs, { level, mtime: new Date(2026, 0, 1) })
  const decoded = unzipSync(bundle)
  for (const [file, data] of Object.entries(inputs)) assert(data.equals(decoded[file]), file + ' differs')
  await writeFile(output + name, bundle)
  checksums.push(hash(bundle) + '  ' + name)
  console.log(
    name +
      ' · ' +
      (bundle.length / 1048576).toFixed(1) +
      ' MiB · verified ' +
      Object.keys(paths).length +
      ' entries',
  )
}

await archive('Trama-offline.zip', 'Trama', files, 6)

// Each caption in this demo has a single time interval and plain text.
// Derive numbered SubRip cues from the same captions the web player uses.
const captions = await readFile(media + 'trama.vtt', 'utf8')
const [head, ...cues] = captions.trim().split(/\r?\n\r?\n/)
assert.equal(head, 'WEBVTT')
assert(cues.length > 0)
const srt =
  cues
    .map((cue, index) => {
      const [timing, ...text] = cue.split(/\r?\n/)
      assert(/^\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}$/.test(timing))
      assert(text.length)
      return [String(index + 1), timing.replaceAll('.', ','), ...text].join('\n')
    })
    .join('\n\n') + '\n\n'
await writeFile(output + 'trama.en.srt', srt)
await archive(
  'Trama-X.zip',
  'Trama-X',
  {
    'trama.mp4': media + 'trama.mp4',
    'post.txt': media + 'post.txt',
    'trama.en.srt': output + 'trama.en.srt',
    'trama.vtt': media + 'trama.vtt',
    'poster.png': media + 'poster.png',
    'cover.png': media + 'cover.png',
    'LICENSE.txt': 'LICENSE',
  },
  0,
)
checksums.push(hash(srt) + '  trama.en.srt')
for (const file of ['trama.mp4', 'trama.webm', 'trama.vtt', 'post.txt']) {
  checksums.push(hash(await readFile(media + file)) + '  ' + file)
}
await writeFile(output + 'SHA256SUMS.txt', checksums.join('\n') + '\n')
