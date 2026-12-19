import { z } from 'zod'

z.config({ jitless: true })

const short = z.string().max(512)
const id = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,100}$/)
  .refine(
    (s) => !Object.hasOwn(Object.prototype, s) && s !== 'prototype' && s !== '__profile' && s !== '__stats',
  )
const pos = z.number().min(-1000000).max(1000000)
const natural = z.number().int().nonnegative().safe()
export const colDef = z.object({ name: z.string().max(65536), type: z.string().max(131072) })
export type Column = z.infer<typeof colDef> & { origin?: string }
export type Cell = string | null
export type Row = Cell[]
export const examples = ['taxis_nyc', 'sales', 'sensors', 'requests'] as const
export type Example = (typeof examples)[number]
const sourceDef = z.object({
  name: short,
  path: z.string().max(4096),
  size: natural,
  lastModified: natural,
  signature: z.string().regex(/^[0-9a-f]{64}$/),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  example: z.enum(examples).optional(),
  remote: z
    .object({ host: short, mode: z.enum(['ranges', 'memory']), hits: z.boolean().optional() })
    .optional(),
  fileKey: id.optional(),
  columns: z.array(colDef).min(1).max(50000),
  count: natural,
})
export type Source = z.infer<typeof sourceDef>
export const filterOps = [
  '=',
  '<>',
  '>',
  '>=',
  '<',
  '<=',
  'contains',
  'starts with',
  'is null',
  'is not null',
] as const
export const filterDef = z.object({
  column: colDef.shape.name,
  op: z.enum(filterOps),
  value: z.string().max(8192),
})
export type Filter = z.infer<typeof filterDef>
const sampleDef = z
  .object({
    enabled: z.boolean(),
    unit: z.enum(['rows', 'percent']),
    size: z.number().positive(),
    seed: z.number().int().min(0).max(2147483647),
  })
  .superRefine((v, ctx) => {
    if (v.unit === 'rows' && (!Number.isInteger(v.size) || v.size > 500000))
      ctx.addIssue({ code: 'custom', message: 'Choose 1 to 500,000 rows.', path: ['size'] })
    if (v.unit === 'percent' && (v.size < 0.001 || v.size >= 100))
      ctx.addIssue({
        code: 'custom',
        message: 'The percentage must be at least 0.001 and less than 100.',
        path: ['size'],
      })
  })
export type Sampling = z.infer<typeof sampleDef>
export const settingsDef = z.object({
  filters: z.array(filterDef).max(32),
  inputLimit: natural.positive().nullable(),
  pageSize: natural.min(1).max(500),
  seconds: natural.min(1).max(600),
  network: natural.min(1).max(16384).optional(),
  memory: natural.min(32).max(2048),
  sample: sampleDef,
})
export type Settings = z.infer<typeof settingsDef>
export const vizDef = z.object({
  kind: z.enum(['bar', 'line', 'table']),
  x: colDef.shape.name,
  y: colDef.shape.name,
  agg: z.enum(['none', 'sum', 'avg', 'count', 'min', 'max']),
  limit: natural.min(1).max(500).nullable(),
  order: z.enum(['original', 'asc', 'desc', 'value']),
  color: z.enum(['violet', 'teal', 'blue', 'coral', 'amber']),
})
export type Viz = z.infer<typeof vizDef>
const frame = { id, x: pos, y: pos, w: z.number().min(200).max(3200), h: z.number().min(100).max(2400) }
export const queryDef = z.object({
  ...frame,
  type: z.literal('query'),
  title: short,
  question: z.string().max(5000),
  sql: z.string().max(50000),
  pending: z.boolean().optional(),
  settings: settingsDef,
  viz: vizDef,
  version: natural.max(1000000000),
})
export type QueryCard = z.infer<typeof queryDef>
const noteDef = z.object({
  ...frame,
  type: z.literal('note'),
  title: short,
  text: z.string().max(20000),
  tint: z.enum(['yellow', 'lilac', 'mint', 'rose']),
  review: z.enum(['query', 'source', 'deleted']).optional(),
})
export type NoteCard = z.infer<typeof noteDef>
export type Card = QueryCard | NoteCard
const port = z.enum(['top', 'bottom', 'left', 'right'])
export type Port = z.infer<typeof port>
const linkDef = z.object({
  id,
  from: id,
  to: id,
  sourcePort: port,
  targetPort: port,
  filter: filterDef.optional(),
})
export type Link = z.infer<typeof linkDef>
const vpDef = z.object({
  x: pos,
  y: pos,
  zoom: z.number().min(0.16).max(2.5),
  width: natural.optional(),
  height: natural.optional(),
})
export type Viewport = z.infer<typeof vpDef>
export const projectDef = z
  .object({
    format: z.literal('trama'),
    version: z.literal(1),
    id,
    name: short,
    updated: natural,
    source: sourceDef.nullable(),
    cards: z.array(z.discriminatedUnion('type', [queryDef, noteDef])).max(400),
    links: z.array(linkDef).max(1000),
    view: vpDef.nullable(),
  })
  .superRefine((p, c) => {
    const ids = new Set(p.cards.map((n) => n.id))
    if (ids.size !== p.cards.length || new Set(p.links.map((n) => n.id)).size !== p.links.length)
      c.addIssue({ code: 'custom', message: 'Duplicate identifiers.' })
    const checked: Link[] = []
    for (const edge of p.links) {
      if (!ids.has(edge.to) || !ids.has(edge.from) || !canLink(checked, edge.from, edge.to))
        c.addIssue({ code: 'custom', message: 'Circular, duplicate or incomplete link.' })
      checked.push(edge)
    }
  })
export type Project = z.infer<typeof projectDef>
export function canLink(links: Link[], from: string, to: string) {
  if (from === to || links.some((l) => l.from === from && l.to === to)) return false
  const seen = new Set<string>(),
    queue = [to]
  while (queue.length) {
    const n = queue.pop()!
    if (n === from) return false
    if (!seen.has(n)) {
      seen.add(n)
      for (const l of links) if (l.from === n) queue.push(l.to)
    }
  }
  return true
}
export function uid() {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
}
export function blank(name = 'Untitled'): Project {
  return {
    format: 'trama',
    version: 1,
    id: uid(),
    name,
    source: null,
    cards: [],
    links: [],
    view: null,
    updated: Date.now(),
  }
}
// Start wide sources with the same manageable page as the inspector.
export function initialPageSize(columnCount: number) {
  return Math.max(1, Math.min(50, Math.floor(50000 / Math.max(1, columnCount))))
}
export const defaults = (): Settings => ({
  filters: [],
  inputLimit: null,
  pageSize: 50,
  seconds: 45,
  memory: 384,
  sample: { enabled: true, unit: 'rows', size: 10000, seed: 42 },
})
export function queryCard(x = 0, y = 0): QueryCard {
  return {
    id: uid(),
    type: 'query',
    title: 'New query',
    sql: 'SELECT *\nFROM data',
    question: '',
    version: 1,
    settings: defaults(),
    viz: { kind: 'table', x: '', y: '', agg: 'none', limit: null, order: 'original', color: 'blue' },
    x,
    y,
    w: 494,
    h: 335,
  }
}
export function noteCard(x = 0, y = 0): NoteCard {
  return { type: 'note', id: uid(), title: 'Note', text: '', tint: 'yellow', x, y, w: 338, h: 180 }
}
export type Profile = {
  columns: Column[]
  count: number
  rows: Row[]
  projection?: Column[]
  received?: number
  nulls: (number | undefined)[]
  fullNulls?: number[]
  partial?: boolean
  elapsed: number
  pageMs: number
  engine: string
  warnings: string[]
}
export type Page = { rows: Row[]; columns: Column[]; page: number; more: boolean; partial: boolean }
export type Plot = {
  status: 'ok' | 'limit' | 'config' | 'empty'
  message?: string
  points: Row[]
  x: string
  y: string
  limited: boolean
  omitted: number
}
export type Result = {
  grid: Page
  received?: number
  plot?: Plot
  ms: number
  sampleCount?: number
  skip?: string
  blocked?: string
  scopeCount?: number
  outputCount?: number
  runId: string
  version: number
}
export type Phase = 'idle' | 'queued' | 'running' | 'preview' | 'complete' | 'cancelled' | 'error' | 'stale'
export type Run = {
  nodeId: string
  runId: string
  version: number
  phase: Phase
  stage?: string
  error?: string
  reference?: Result
  preview?: Result
  final?: Result
  display: 'preview' | 'final'
  page?: number
}
export const getResult = (r?: Run) =>
  r?.display === 'preview'
    ? (r.preview ?? r.final)
    : (r?.final ?? r?.preview ?? (r?.phase === 'queued' || r?.phase === 'running' ? r?.reference : undefined))
export const busy = (r?: Run) => r?.phase === 'queued' || r?.phase === 'running' || r?.phase === 'preview'
export const numeric = (t: string) =>
  /^(U?(TINY|SMALL|BIG|HUGE)?INT(EGER)?|FLOAT(4|8)?|DOUBLE( PRECISION)?|REAL|DECIMAL(\(\d+,\s*\d+\))?|BIGNUM|VARINT)$/i.test(
    t,
  )
export const temporal = (t: string) =>
  /^(DATE|TIMESTAMP(_[A-Z]+)?( WITH TIME ZONE)?|TIME( WITH TIME ZONE)?)$/i.test(t)
export const scalar = (t: string) =>
  numeric(t) || temporal(t) || /^(BOOLEAN|VARCHAR|UUID|ENUM\b.*|CHAR|TEXT|INTERVAL)$/i.test(t)
export const opNames: Record<Filter['op'], string> = {
  '=': '=',
  '<>': '≠',
  '>': '>',
  '>=': '≥',
  '<': '<',
  '<=': '≤',
  contains: 'contains',
  'starts with': 'starts with',
  'is null': 'is null',
  'is not null': 'is not null',
}
export const noValue = (op: Filter['op']) => op === 'is null' || op === 'is not null'
export const filterText = (f: Filter) =>
  [f.column, opNames[f.op], noValue(f.op) ? '' : f.value || "''"].join(' ').trim()

export function sameFilter(a: Filter, b: Filter) {
  return a.column === b.column && a.op === b.op && (noValue(a.op) || a.value === b.value)
}
