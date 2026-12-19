import {
  sameFilter,
  numeric,
  temporal,
  type Card,
  type Filter,
  type Plot,
  type QueryCard,
  type Run,
  type Row,
  type Column,
} from '../model'
import { numberOf } from './analysis'

export type Branch = {
  card: QueryCard
  number: string
  x: Column
  y: Column
  plot: Plot
  hourly: boolean
  timeColumn?: string
  code: string
}
export type Pair = { left: Branch; right: Branch; groups: [Filter, Filter]; common: Filter[] }
type Runs = Record<string, Run | undefined>

// Only alias and quotation differences in this exact generated expression
// can be ignored. Other metrics require the very same SQL and actual axes.
const hourlyCount =
  /^SELECT\s+HOUR\(("[^"]*(?:""[^"]*)*"|[a-z_]\w*)\)\s+AS\s+hour\s*,\s*COUNT\(\*\)\s+AS\s+[a-z_]\w*\s+FROM\s+data\s+GROUP\s+BY\s+(?:hour|1)\s+ORDER\s+BY\s+(?:hour|1)\s*;?$/i
function branch(card: Card, i: number, run?: Run): Branch | undefined {
  if (
    card.type !== 'query' ||
    card.viz.kind !== 'line' ||
    card.viz.limit !== null ||
    card.viz.agg !== 'none' ||
    card.viz.order !== 'original' ||
    card.settings.inputLimit !== null ||
    !card.settings.filters.length
  )
    return
  const full = run?.final
  const plot = full?.plot
  if (
    run?.phase !== 'complete' ||
    run.display !== 'final' ||
    run.version !== card.version ||
    full?.version !== card.version ||
    full?.sampleCount !== undefined ||
    !plot ||
    plot.status !== 'ok' ||
    plot.limited ||
    full.grid.partial ||
    plot.points.some((p) => p[0] === null)
  )
    return
  const x = full.grid.columns.find((c) => c.name === plot.x)
  const y = full.grid.columns.find((c) => c.name === plot.y)
  if (!x || !y || !numeric(y.type) || (!numeric(x.type) && !temporal(x.type))) return
  if (numeric(x.type) && plot.points.some(([v]) => !/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v!))) return
  const statement = card.sql.trim()
  const grouped = x.name.toLowerCase() === 'hour' ? hourlyCount.exec(statement) : undefined
  const hourly =
    /\bhour\s*\(/i.test(statement) &&
    x.name.toLowerCase() === 'hour' &&
    plot.points.every((p) => /^([0-9]|1\d|2[0-3])$/.test(p[0]!))
  const timeColumn = grouped?.[1].replace(/^"|"$/g, '').replaceAll('""', '"')
  const code = grouped
    ? JSON.stringify(['hour-count', timeColumn])
    : JSON.stringify([statement, x.name, y.name])
  return { card, plot, x, y, hourly, timeColumn, number: numberOf(i), code }
}
function changingGroup(left: Filter[], right: Filter[]) {
  if (left.length !== right.length) return
  const rest = right.slice()
  const diff: Filter[] = [],
    common: Filter[] = []
  for (const f of left) {
    const i = rest.findIndex((g) => sameFilter(f, g))
    if (i < 0) diff.push(f)
    else {
      common.push(f)
      rest.splice(i, 1)
    }
  }
  if (diff.length !== 1 || diff[0].op !== '=' || rest[0].op !== '=' || rest[0].column !== diff[0].column)
    return
  return { groups: [diff[0], rest[0]] as [Filter, Filter], common }
}
// Construct each candidate once per immutable store snapshot. The buttons
// only need a yes/no answer, so stop as soon as a peer is found.
export function branchIndex(cards: Card[], runs: Runs) {
  const byId = new Map<string, Branch>()
  const buckets = new Map<string, Branch[]>()
  cards.forEach((card, i) => {
    const item = branch(card, i, runs[card.id])
    if (!item) return
    byId.set(card.id, item)
    const peers = buckets.get(item.code)
    if (peers) peers.push(item)
    else buckets.set(item.code, [item])
  })
  function pairs(id: string, firstOnly = false) {
    const left = byId.get(id)
    const result: Pair[] = []
    if (!left) return result
    for (const right of buckets.get(left.code) ?? []) {
      if (left === right || left.x.type !== right.x.type || left.y.type !== right.y.type) continue
      const differences = changingGroup(left.card.settings.filters, right.card.settings.filters)
      if (!differences) continue
      result.push({ left, right, ...differences })
      if (firstOnly) break
    }
    return result
  }
  return pairs
}
export function comparisons(id: string, cards: Card[], runs: Runs) {
  return branchIndex(cards, runs)(id)
}
export function alignPair(pair: Pair) {
  const { left, right, groups } = pair
  const series = [left, right].map((b) => new Map(b.plot.points.map((p) => [p[0]!, p[1]])))
  const hourly = left.hourly && right.hourly
  let keys: string[]
  if (hourly) keys = Array.from({ length: 24 }, (_, i) => String(i))
  else {
    keys = [...new Set([...series[0].keys(), ...series[1].keys()])]
    if (numeric(left.x.type)) keys.sort(numericOrder)
    else keys.sort()
  }
  const labels = keys.map((k) => (hourly ? k.padStart(2, '0') + ':00' : k))
  const rows: Row[] = keys.map((k, i) => [labels[i], series[0].get(k) ?? null, series[1].get(k) ?? null])
  const cols = [
    { name: left.plot.x, type: hourly ? 'VARCHAR' : left.x.type },
    ...groups.map((g, i) => ({ name: g.value || "''", type: i === 0 ? left.y.type : right.y.type })),
  ]
  return { rows, cols, labels }
}

// Coordinates use pixels, but ordering and rankings must use the original
// SQL values, including distinct decimals that map to the same JS number.
export function numericOrder(a: string, b: string) {
  if (a === b) return 0
  const x = Number(a),
    y = Number(b)
  if (x < y) return -1
  if (x > y) return 1
  if (/^[+-]?\d+$/.test(a) && /^[+-]?\d+$/.test(b)) {
    const m = BigInt(a),
      n = BigInt(b)
    return m < n ? -1 : m > n ? 1 : 0
  }
  const larger = exactGap(a, b)?.larger
  return larger === 0 ? 1 : larger === 1 ? -1 : 0
}

export function maximum(rows: Row[], k = 1) {
  let index = -1,
    count = 0
  for (let i = 0; i < rows.length; i++) {
    const value = rows[i][k]
    if (rows[i][0] === null || value === null) continue
    const order = index < 0 ? 1 : numericOrder(value, rows[index][k]!)
    if (order > 0) {
      index = i
      count = 1
    } else if (order === 0) count++
  }
  return { index, count }
}

// Retain the decimal scale supplied by DuckDB. Never round a subtraction
// through binary floats or silently substitute zero for a missing group.
export function exactGap(a: string | null, b: string | null) {
  if (a === null || b === null || ![a, b].every((v) => /^[+-]?\d{1,40}(?:\.\d{1,38})?$/.test(v))) return
  const digits = Math.max(a.split('.')[1]?.length ?? 0, b.split('.')[1]?.length ?? 0)
  const scaled = (s: string) => {
    const [w, f = ''] = s.split('.')
    return BigInt(w + f.padEnd(digits, '0'))
  }
  const delta = scaled(a) - scaled(b)
  const raw = (delta < 0n ? -delta : delta).toString().padStart(digits + 1, '0')
  return {
    value: digits ? raw.slice(0, -digits) + '.' + raw.slice(-digits) : raw,
    larger: delta === 0n ? null : delta > 0n ? 0 : 1,
  }
}
