import { build } from 'esbuild'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'

const dir = 'public/engine/'
const duckDir = 'node_modules/@duckdb/duckdb-wasm/dist/'
const files = {
  icu: 'ecdbbb29331f72103b8eb227db5792f186b191a4f7a359db8dda9919b0a736de',
  json: '993b19f7929cc305b2529c548f2842e8e7a5b112d1c88f31c84798b51901ca16',
  parquet: '4845705bbd69fc9ad52878d96a505c73cae4a6c509822079cc2413e5eb437f95',
}
await mkdir(dir, { recursive: true })
for (const [ext, sha] of Object.entries(files)) {
  const path = 'vendor/' + ext + '.duckdb_extension.wasm'
  if (
    createHash('sha256')
      .update(await readFile(path))
      .digest('hex') !== sha
  )
    throw new Error('Extension checksum mismatch for ' + path)
  await copyFile(path, dir + ext + '.wasm')
}
await copyFile(duckDir + 'duckdb-eh.wasm', dir + 'duckdb.wasm')
await build({
  entryPoints: ['src/engine/worker.ts'],
  alias: { 'duckdb-local': resolve(duckDir + 'duckdb-browser-blocking.mjs') },
  format: 'iife',
  platform: 'browser',
  bundle: true,
  target: 'es2022',
  outfile: dir + 'query.js',
  minify: true,
  legalComments: 'eof',
})
await import('./licenses.mjs')
await build({
  entryPoints: ['src/engine/hash-worker.ts'],
  format: 'iife',
  platform: 'browser',
  bundle: true,
  target: 'es2022',
  outfile: dir + 'fingerprint.js',
  minify: true,
  legalComments: 'eof',
})
