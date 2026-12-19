import { LocalDB } from '../src/engine/queue'
import { type Settings, type Viz, queryCard, uid, type QueryCard, type Result } from '../src/model'
import { exampleFile } from '../src/lib/assets'
import { quickHash, fullHash } from '../src/lib/storage'
import { exampleProject } from '../src/lib/examples'
import type { Example } from '../src/model'

let current: LocalDB
export type Options = {
  sql: string
  key?: string
  settings?: Partial<Settings>
  viz?: Partial<Viz>
  mode?: 'both' | 'full' | 'preview'
  page?: number
  card?: QueryCard
}
async function connect(example?: Example) {
  current?.close()
  const file = example
    ? await exampleFile(example)
    : document.querySelector<HTMLInputElement>('#file')!.files![0]
  current = new LocalDB(file)
  const o = await current.request('inspect', { kind: 'inspect' })
  if (o.type !== 'inspect') throw Error('Missing profile')
  return o.profile
}
async function query(options: Options) {
  const c = options.card ?? queryCard()
  c.sql = options.sql
  Object.assign(c.settings, options.settings)
  Object.assign(c.viz, options.viz)
  let preview: Result | undefined
  const out = await current.request(
    options.key ?? 'test',
    { kind: 'run', mode: options.mode ?? 'full', runId: uid(), page: options.page ?? 0, card: c },
    {
      preview: (p) => {
        preview = p
      },
    },
  )
  if (out.type !== 'result') throw new Error('Missing result')
  return { result: out.result, preview }
}
async function stats() {
  return current.request('stats', { kind: 'stats' })
}
function cancel(key: string) {
  current.cancel(key)
}
async function fingerprint() {
  const file = current.file
  return { quick: await quickHash(file), full: await fullHash(file, () => {}, new AbortController().signal) }
}
async function snapshot(key: Example) {
  const p = await connect(key)
  const file = current.file
  const doc = exampleProject(key)
  const cards = []
  for (const c of doc.cards) {
    if (c.type !== 'query') continue
    const r = (await query({ card: c, sql: c.sql })).result
    cards.push({ sql: c.sql, settings: c.settings, viz: c.viz, grid: r.grid, plot: r.plot })
  }
  return {
    file: {
      name: file.name,
      size: file.size,
      count: p.count,
      lastModified: file.lastModified,
      signature: await quickHash(file),
      example: key,
      path: 'examples/' + file.name,
      columns: p.columns,
    },
    cards,
  }
}
const api = { connect, query, stats, cancel, fingerprint, snapshot }
declare global {
  interface Window {
    tramaTest: typeof api
  }
}
window.tramaTest = api
