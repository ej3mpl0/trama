// Reproduce the exact copyright notices that accompany the locked dependencies.
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const text = (path) => readFile(path, 'utf8')
const { packages } = JSON.parse(await text('package-lock.json'))
const parts = [
  'TRAMA · THIRD-PARTY NOTICES AND LICENSES',
  'The engine components and production dependencies retain their original licenses.',
]
for (const [name, where] of [
  ['DuckDB v1.5.4 · JSON, Parquet, ICU', 'duckdb'],
  ['Unicode · ICU', 'icu'],
  ['Apache Parquet', 'parquet'],
]) {
  parts.push(name + '\n\n' + (await text('vendor/licenses/' + where + '.txt')).trim())
}
const notices = new Map()
for (const [path, pkg] of Object.entries(packages)) {
  if (!path || pkg.dev) continue
  const name = path.split('node_modules/').at(-1)
  const files = (await readdir(path)).filter((x) => /^(licen[cs]e|copying|notice|ofl)(\.|$)/i.test(x))
  const names = files.map((f) => join(path, f))
  if (name === '@duckdb/duckdb-wasm') names.push('vendor/licenses/duckdb-wasm.txt')
  if (!names.length) throw new Error('Missing license for ' + name)
  const body = (await Promise.all(names.sort().map(text))).map((s) => s.trim()).join('\n\n')
  const line = name + ' ' + pkg.version + ' · ' + (pkg.license ?? 'MIT')
  notices.set(body, [...new Set([...(notices.get(body) ?? []), line])])
}
for (const [body, names] of notices) parts.push(names.join('\n') + '\n\n' + body)
await mkdir('public/engine', { recursive: true })
await writeFile('public/engine/licenses.txt', parts.join('\n\n' + '─'.repeat(64) + '\n\n') + '\n')
