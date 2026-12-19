/// <reference lib="webworker"/>
import * as duck from 'duckdb-local'
import { ranged, type DataFile } from '../lib/ranges'
import { RangeHandle } from './rangeHandle'
import { bytes } from '../lib/format'
import {
  queryDef,
  initialPageSize,
  numeric,
  temporal,
  type Column,
  type Row,
  type Cell,
  type Result,
  type QueryCard,
  type Profile,
  type Plot,
  type Page,
} from '../model'
import type { Cmd, Reply, Modules, Job, Output } from './messages'
import { makePlot } from './chart'
import {
  sampleProjection,
  withOrigins,
  scopeSQL,
  samplingSQL,
  stripDelimiter,
  validateAST,
  ident,
  literal,
} from './sql'
const selfWorker = globalThis as unknown as DedicatedWorkerGlobalScope
function post(m: Reply) {
  selfWorker.postMessage(m)
}
let db: duck.DuckDBBindings, conn: duck.DuckDBConnection
let schema: Column[] | undefined
let count: number | undefined
let active: string
let remote: RangeHandle | undefined
let seedBytes = 0
const raw = "SELECT * FROM read_parquet('source.parquet', hive_partitioning = false)"
const elapsed = (t: number) => Math.max(0.01, performance.now() - t)
function stage(stage: string) {
  post({ type: 'stage', id: active, stage })
}

// The wasm-eH extension loader expects a synchronous XMLHttpRequest. Give it
// an in-memory mapping containing only the three signed bundled extensions.
// No native XHR, fetch, file paths, or URLs are passed through from SQL.
function isolate(modules: Modules) {
  const files = new Map(
    Object.entries(modules.extensions).map(([name, buffer]) => [
      'https://extensions.duckdb.org/v1.5.4/wasm_eh/' + name + '.duckdb_extension.wasm',
      buffer,
    ]),
  )
  const deny = () => {
    throw new Error('External connections are disabled.')
  }
  class LocalLoader {
    response?: ArrayBuffer
    status = 0
    open(method: string, url: string, async: boolean) {
      if (method !== 'GET' || async !== false || !files.has(url)) return deny()
      this.response = files.get(url)
      this.status = 200
    }
    send() {}
  }
  for (const name of [
    'XMLHttpRequest',
    'fetch',
    'WebSocket',
    'EventSource',
    'importScripts',
    'WebTransport',
    'Worker',
    'SharedWorker',
  ]) {
    Object.defineProperty(globalThis, name, {
      value: name === 'XMLHttpRequest' ? LocalLoader : deny,
      writable: false,
      configurable: false,
    })
  }
  return () => files.clear()
}

async function init({ module, extensions }: Modules, file: DataFile) {
  const clear = isolate({ module, extensions })
  db = await duck.createDuckDB(
    { mvp: { mainModule: 'local:eh', mainWorker: '' }, eh: { mainModule: 'local:eh', mainWorker: '' } },
    new duck.VoidLogger(),
    duck.BROWSER_RUNTIME,
  )
  // Supply an already compiled and shareable module. This avoids a network
  // loader in the SQL worker and makes cancellation by termination inexpensive.
  const engine = db as unknown as {
    instantiateWasm: (
      imports: WebAssembly.Imports,
      ready: (instance: WebAssembly.Instance, m: WebAssembly.Module) => void,
    ) => unknown
  }
  let fatal!: (e: unknown) => void
  const failure = new Promise<never>((_, reject) => {
    fatal = reject
  })
  engine.instantiateWasm = (imports, ready) => {
    globalThis.DUCKDB_RUNTIME = duck.BROWSER_RUNTIME
    WebAssembly.instantiate(module, imports)
      .then((instance) => ready(instance, module))
      .catch(fatal)
    return []
  }
  await Promise.race([db.instantiate(() => {}), failure])
  db.open({
    maximumThreads: 1,
    allowUnsignedExtensions: false,
    query: { castBigIntToDouble: false, castDecimalToDouble: false },
    opfs: { fileHandling: 'manual' },
  })
  conn = db.connect()
  for (const name of ['json', 'parquet', 'icu']) conn.query('LOAD ' + name)
  clear()
  // Coalesce adjacent Parquet column reads inside DuckDB. The built-in
  // external file cache can then reuse the selected ranges. Bypass the
  // second WASM 16 KiB page layer, which amplifies browser IPC for big files.
  // A logical read-only file in either mode, never a URL in SQL.
  if (ranged(file)) {
    remote = new RangeHandle(file)
    seedBytes = file.seed.reduce((size, part) => size + part.bytes.length, 0)
    db.registerFileHandle('source.parquet', remote, duck.DuckDBDataProtocol.BROWSER_FSACCESS, true)
  } else db.registerFileHandle('source.parquet', file, duck.DuckDBDataProtocol.BROWSER_FILEREADER, true)
  for (const setting of [
    "TimeZone='UTC'",
    "allowed_paths=['source.parquet']",
    'enable_external_access=false',
    'autoload_known_extensions=false',
    'autoinstall_known_extensions=false',
    'allow_community_extensions=false',
    'threads=1',
    'prefetch_all_parquet_files=true',
    ...(remote ? ['parquet_metadata_cache=true'] : []),
    "max_temp_directory_size='0B'",
    "memory_limit='384MB'",
    'enable_geoparquet_conversion=false',
    "allowed_configs=['memory_limit']",
    'lock_configuration=true',
  ]) {
    conn.query('SET ' + setting)
  }
}
function parse(sql: string) {
  if (!sql.trim() || sql.includes('\0')) throw new Error('Enter valid SQL for the data view.')
  const query = stripDelimiter(sql, db.tokenize(sql))
  const stmt = conn.prepare(
    'SELECT json_serialize_sql(CAST(? AS VARCHAR), skip_null:=true,skip_default:=true) AS tree',
  )
  try {
    const value = stmt.query(query).getChildAt(0)?.get(0)
    return { query, ...validateAST(JSON.parse(String(value))) }
  } finally {
    stmt.close()
  }
}
function describe(sql: string): Column[] {
  const t = conn.query('DESCRIBE SELECT * FROM (\n' + sql + '\n) AS __schema')
  const names = t.getChildAt(0)!,
    types = t.getChildAt(1)!
  return Array.from({ length: t.numRows }, (_, i) => ({
    name: String(names.get(i)),
    type: String(types.get(i)),
  }))
}
function columns() {
  return (schema ??= describe(raw))
}
function safeNumber(n: unknown) {
  const v = Number(n)
  if (!Number.isSafeInteger(v) || v < 0)
    throw new Error('The row count exceeds the safe integer range for this interface.')
  return v
}
function size(sql: string) {
  return safeNumber(
    conn
      .query('SELECT count(*) FROM (\n' + sql + '\n) AS __count')
      .getChildAt(0)!
      .get(0),
  )
}
function grid(sql: string, cols: Column[], limit: number, page = 0): Page {
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(page * limit))
    throw new Error('Invalid page.')
  if (cols.length * (limit + 1) > 300000)
    throw new Error('Too many cells. Reduce the page size or select fewer columns.')
  // Output pagination is deliberately outside the user query and its aggregates.
  // Conversion by DuckDB keeps DECIMAL, BIGINT, timestamps, structs and nulls
  // distinguishable instead of routing them through a JS double or Date.
  // Cap only the outgoing representation, after SQL and LIMIT. Keep one extra
  // code point so clipped cells can always be flagged, including non-BMP text.
  // This bounds the Arrow transfer even for pages containing many long blobs.
  const variable = cols.filter(
    ({ type }) =>
      !temporal(type) && !/^(BOOLEAN|UUID)$/.test(type) && (!numeric(type) || /^(BIGNUM|VARINT)$/.test(type)),
  ).length
  const cap = Math.max(64, Math.min(32768, Math.floor(9_000_000 / (limit * Math.max(1, variable)))))
  const cast = 'CAST(COLUMNS(*) AS VARCHAR)'
  const display = variable ? 'left(' + cast + ', ' + (cap + 1) + ')' : cast
  const q =
    'SELECT ' +
    display +
    ' FROM (SELECT * FROM (\n' +
    sql +
    '\n) AS __q LIMIT ' +
    (limit + 1) +
    ' OFFSET ' +
    limit * page +
    ') AS __p'
  const t = conn.query(q)
  const vecs = cols.map((_, i) => t.getChildAt(i)!)
  let partial = false
  const rows: Row[] = Array.from({ length: Math.min(t.numRows, limit) }, (_, r) =>
    vecs.map((v) => {
      const s = v.get(r) as Cell
      if (s === null) return null
      if (typeof s !== 'string')
        throw new Error('Could not display a value as text. Use CAST to convert it explicitly.')
      if (s.length > cap) {
        // JavaScript indexes UTF-16 units, DuckDB LEFT counts Unicode code points.
        let end = 0,
          points = 0
        for (const c of s) {
          if (points++ === cap) {
            partial = true
            return s.slice(0, end) + '… [truncated]'
          }
          end += c.length
        }
      }
      return s
    }),
  )
  return { rows, columns: cols, more: t.numRows > limit, partial, page }
}
// The first row group of a wide Parquet can be hundreds of MiB. Select
// useful, small leaf columns from its footer and keep the full schema.
let footerNulls: number[] | undefined
const chunkStart = 'coalesce(nullif(dictionary_page_offset,0),data_page_offset)'
async function remotePreview(cols: Column[]) {
  if (!remote || !count) return cols
  const meta = conn.query(`SELECT path_in_schema, max(total_compressed_size) FILTER(WHERE row_group_id=0),
      CASE WHEN count(stats_null_count)=count(*) AND sum(num_values)=${count}
            AND bool_and(num_values=row_group_num_rows) THEN sum(stats_null_count) END,
      max(${chunkStart}) FILTER(WHERE row_group_id=0)
    FROM parquet_metadata('source.parquet') GROUP BY path_in_schema`)
  const weights = new Map<string, number>()
  const offsets = new Map<string, number>()
  const nulls = new Map<string, number>()
  for (let i = 0; i < meta.numRows; i++) {
    const name = String(meta.getChildAt(0)!.get(i))
    weights.set(name, Number(meta.getChildAt(1)!.get(i)))
    offsets.set(name, Number(meta.getChildAt(3)!.get(i)))
    const n = meta.getChildAt(2)!.get(i)
    if (n != null && Number(n) >= 0 && Number(n) <= count) nulls.set(name, Number(n))
  }
  if (
    meta.numRows === cols.length &&
    cols.every((c) => nulls.has(c.name) && !/^(STRUCT|MAP|UNION)|\[\d*\]$/i.test(c.type))
  )
    footerNulls = cols.map((c) => nulls.get(c.name)!)
  const lookup = (c: Column) => weights.get(c.name) ?? Infinity
  const names = [
    'EventTime',
    'RegionID',
    'OS',
    'UserAgent',
    'ResolutionWidth',
    'ResolutionHeight',
    'IsMobile',
  ]
  const order = names.every((n) => weights.has(n)) ? names.map((n) => cols.find((c) => c.name === n)!) : cols
  let left = 4 * 1024 * 1024
  const list: Column[] = []
  for (const c of order) {
    if (c && lookup(c) <= left && lookup(c) > 0) {
      list.push(c)
      left -= lookup(c)
      if (list.length === 8) break
    }
  }
  await remote.warm(list.map((c) => ({ at: offsets.get(c.name)!, length: lookup(c) })))
  return list
}
async function profile(): Promise<Profile> {
  const t = performance.now()
  const cols = columns()
  if (!cols.length) throw new Error('This Parquet file has no readable columns.')
  count = size(raw)
  const pageStarted = performance.now()
  const view = await remotePreview(cols)
  const projection = view.length === cols.length && view.every((c, i) => c === cols[i]) ? undefined : view
  const query = projection
    ? 'SELECT ' + view.map((c) => ident(c.name)).join(', ') + ' FROM (' + raw + ') AS source_rows'
    : raw
  const g = view.length ? grid(query, view, initialPageSize(cols.length)) : { rows: [], partial: false }
  const pageMs = elapsed(pageStarted)
  const warnings: string[] = []
  if (g.partial) warnings.push('The preview truncates long text. Queries use the complete values.')
  if (cols.some((c) => /^(STRUCT|MAP|UNION|BLOB|BIT|GEOMETRY)|\[\d*\]$/i.test(c.type)))
    warnings.push(
      'Complex and binary values use DuckDB’s text representation. Use SQL to extract their components.',
    )
  if (cols.some((c) => /WITH TIME ZONE|TIMESTAMPTZ/.test(c.type)))
    warnings.push('Timestamps with a time zone are shown in UTC.')
  try {
    const tree = conn.query("SELECT name,num_children FROM parquet_schema('source.parquet')")
    const names = tree.getChildAt(0)!,
      children = tree.getChildAt(1)!
    let index = 0,
      descendants = 0
    for (let i = 1; i < tree.numRows; i++) {
      if (descendants === 0) {
        const col = cols[index++]
        if (col && names.get(i) !== col.name && warnings.length < 5)
          warnings.push(
            'DuckDB shows “' +
              names.get(i) +
              '” as “' +
              col.name +
              '” to distinguish duplicate column names.',
          )
      } else descendants--
      descendants += Number(children.get(i) ?? 0)
    }
  } catch {
    /* A missing logical schema does not prevent reading the file. */
  }
  return {
    columns: cols,
    count,
    rows: g.rows,
    projection,
    fullNulls: footerNulls,
    received: remote ? seedBytes + remote.transferred : undefined,
    nulls: cols.map((c, i) => {
      const index = projection ? view.indexOf(c) : i
      return index < 0 ? undefined : g.rows.reduce((n, r) => n + Number(r[index] === null), 0)
    }),
    elapsed: elapsed(t),
    pageMs,
    engine: db.getVersion(),
    warnings,
    partial: g.partial,
  }
}
function stats(): Output {
  const t = performance.now(),
    cols = columns(),
    nulls: number[] = []
  for (let i = 0; i < cols.length; i += 128) {
    const part = cols.slice(i, i + 128)
    stage('Counting nulls in columns ' + (i + 1) + '–' + (i + part.length) + ' of ' + cols.length)
    const result = conn.query(
      'SELECT ' +
        part.map((c, j) => 'count(*) FILTER (WHERE ' + ident(c.name) + ' IS NULL) AS n' + j).join(', ') +
        ' FROM (' +
        raw +
        ') AS source_rows',
    )
    part.forEach((_, j) => nulls.push(safeNumber(result.getChildAt(j)!.get(0))))
  }
  return { type: 'stats', nulls, ms: elapsed(t) }
}
// Binding and execution share the same parser, access policy and scope.
// A describe job stops after resolving the output schema.
function bind(input: QueryCard) {
  const card = queryDef.parse(input)
  const s = card.settings
  conn.query("SET memory_limit='" + s.memory + "MB'")
  const began = performance.now()
  const { query, skip, refs, origins } = parse(card.sql)
  const scope = scopeSQL(s, columns())
  const useView = (source: string) => conn.query('CREATE OR REPLACE TEMP VIEW data AS ' + source)
  useView(scope)
  const cols = withOrigins(describe(query), columns(), origins)
  return { card, s, began, query, skip, refs, scope, useView, cols }
}
// DuckDB decides whether the SQL really scans complete columns. Use the
// physical plan only as an optimization and leave every result to DuckDB.
type Plan = { name: string; children: Plan[]; extra_info?: Record<string, unknown> }
async function warmAggregate(query: string) {
  if (!remote) return
  let blocks
  try {
    const plan = conn.query('EXPLAIN (FORMAT JSON) ' + query)
    const nodes = JSON.parse(String(plan.getChildAt(1)!.get(0))) as Plan[]
    let node = nodes[0],
      aggregate = false
    while (node && node.children.length === 1) {
      if (/^(HASH_GROUP_BY|PERFECT_HASH_GROUP_BY|UNGROUPED_AGGREGATE)$/.test(node.name)) aggregate = true
      else if (!['PROJECTION', 'ORDER_BY', 'TOP_N'].includes(node.name)) return
      node = node.children[0]
    }
    const info = node?.extra_info
    if (
      !aggregate ||
      node.name.trim() !== 'READ_PARQUET' ||
      !info ||
      Object.keys(info).some((k) => /filter/i.test(k))
    )
      return
    const names = [info.Projections].flat()
    if (
      !names.length ||
      names.length > 8 ||
      names.some((n) => typeof n !== 'string' || !columns().some((c) => c.name === n))
    )
      return
    const meta = conn.query(
      'SELECT ' +
        chunkStart +
        ",total_compressed_size FROM parquet_metadata('source.parquet') WHERE path_in_schema IN (" +
        names.map((n) => literal(String(n))).join(',') +
        ') LIMIT 1025',
    )
    blocks = Array.from({ length: meta.numRows }, (_, i) => ({
      at: Number(meta.getChildAt(0)!.get(i)),
      length: Number(meta.getChildAt(1)!.get(i)),
    }))
  } catch {
    return
  }
  await remote.warm(blocks)
}
async function run(job: Extract<Job, { kind: 'run' }>): Promise<Output> {
  const { page, runId, mode } = job
  const { card, s, began, query, skip, refs, scope, useView, cols } = bind(job.card)
  function compute(t: number, extra: Partial<Result>): Result {
    const g = grid(query, cols, s.pageSize, page)
    let plot: Plot | undefined
    try {
      plot = makePlot(query, card.viz, g, grid)
    } catch (e) {
      plot = {
        status: 'config',
        message: failure(e).message,
        x: '',
        y: '',
        points: [],
        limited: false,
        omitted: 0,
      }
    }
    const total = job.total ? size(query) : !g.more ? page * s.pageSize + g.rows.length : undefined
    return { runId, version: card.version, grid: g, plot, ms: elapsed(t), outputCount: total, ...extra }
  }
  let info = skip
  const sampleOnly = mode === 'preview' || mode === 'compare'
  if (sampleOnly && skip) throw new Error(skip)
  if ((sampleOnly || (mode === 'both' && s.sample.enabled)) && !skip) {
    stage('Running sample')
    try {
      const plan = samplingSQL(scope, s.sample, sampleProjection(refs, columns()))
      const r = conn.query('CREATE OR REPLACE TEMP TABLE __sample AS ' + plan)
      const sampleCount = safeNumber(r.getChildAt(0)!.get(0))
      useView('SELECT * FROM __sample')
      const result = compute(began, { sampleCount })
      if (sampleOnly) return { type: 'result', mode: 'preview', result }
      post({ id: active, type: 'preview', result })
    } catch (e) {
      if (sampleOnly) throw e
      info = 'Sample skipped. ' + failure(e).message
    } finally {
      useView(scope)
      conn.query('DROP TABLE IF EXISTS __sample')
    }
  }
  stage('Running full query')
  const t = performance.now()
  const scopeCount = s.filters.length
    ? undefined
    : count === undefined
      ? undefined
      : Math.min(count, s.inputLimit ?? count)
  if (remote && !s.inputLimit && !s.filters.length) await warmAggregate(query)
  const result = compute(t, { skip: s.sample.enabled ? info : undefined, blocked: skip, scopeCount })
  return { type: 'result', mode: 'full', result }
}
// Decide whether to retire the WASM heap from the engine diagnostic. The
// scheduler never needs to interpret a translated message or SQL excerpt.
function failure(e: unknown) {
  const message = (e instanceof Error ? e.message : String(e))
    .replaceAll('source.parquet', 'the selected file')
    .slice(0, 2400)
  const diagnostic = message.split('\n', 1)[0]
  if (/binder error|referenced column/i.test(diagnostic))
    return { restart: false, message: 'Could not resolve a column or function. ' + message }
  if (/conversion error|cast error/i.test(diagnostic))
    return { restart: false, message: 'Incompatible types. ' + message }
  if (
    /out of memory|failed to allocate|memory access out of bounds|memory limit|allocation failed|could not allocate|could not offload/i.test(
      diagnostic,
    )
  )
    return {
      restart: true,
      message:
        'Out of memory. Select fewer columns, reduce the scope or sample size, or raise the memory limit. ' +
        message,
    }
  return { restart: /internal error|fatal error|invalidated/i.test(diagnostic), message }
}
async function execute(job: Job): Promise<Output> {
  if (job.kind === 'run') return run(job)
  if (job.kind === 'describe') {
    const { cols, skip } = bind(job.card)
    return { type: 'describe', columns: cols, skip }
  }
  conn.query("SET memory_limit='384MB'")
  if (job.kind === 'stats') return stats()
  return { type: 'inspect', profile: await profile() }
}
selfWorker.onmessage = async ({ data }: MessageEvent<Cmd>) => {
  try {
    if (data.type === 'init') {
      await init(data.modules, data.file)
      post({ type: 'ready' })
      return
    }
    active = data.id
    const job = data.job
    remote?.begin(
      job.kind === 'inspect' ? 12 : job.kind === 'run' ? (job.card.settings.network ?? 256) : 256,
      (n) => stage('Reading Parquet · ' + bytes(n)),
    )
    const value = await execute(job)
    if (value.type === 'result' && remote) value.result.received = remote.transferred
    post({ id: active, type: 'done', value })
  } catch (e) {
    const { message, restart } = failure(e)
    post({
      id: data.type === 'task' ? data.id : undefined,
      type: 'failed',
      restart,
      message:
        data.type === 'task' && data.job.kind === 'inspect' && !remote
          ? 'Could not read this Parquet file. Check for corruption, encryption or unsupported types, then reconnect. ' +
            message
          : message,
    })
  }
}
