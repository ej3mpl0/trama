import {
  filterText,
  scalar,
  temporal,
  type Card,
  type Column,
  type Filter,
  type QueryCard,
  type Viz,
} from '../model'
import { ident } from '../engine/sql'
import cases from '../../docs/cases.sql?raw'

const statements = cases
  .split(/^-- \d+ · .+$/m)
  .slice(1)
  .map((s) => s.trim())
export const casebook = {
  taxis_nyc: {
    title: 'Daily demand in Midtown',
    question: 'How does average daily demand change on weekends?',
    sql: statements[0],
  },
  sales: {
    title: 'Technology returns',
    question: 'How much revenue still has an unknown return status?',
    sql: statements[1],
  },
  sensors: {
    title: 'Alerts per sensor in the East',
    question: 'Which sensor has the highest alert rate?',
    sql: statements[2],
  },
}
export const numberOf = (index: number) => String(index + 1).padStart(2, '0')
export const normalized = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
export function matchCard(card: Card, search: string) {
  const values = [
    card.title,
    ...(card.type === 'note' ? [card.text] : [card.question, ...card.settings.filters.map(filterText)]),
  ]
  return !search || values.some((x) => normalized(x).includes(search))
}

// Use the original SQL value, never the displayed, rounded, or clipped label.
// A calculated or complex column is not an unambiguous predicate on the source.
export function cellFilter(
  col: Column | undefined,
  value: string | null,
  partial: boolean,
  filterCount: number,
): Filter | undefined {
  if (
    !col?.origin ||
    filterCount >= 32 ||
    partial ||
    (value !== null && (value.length > 8192 || value.includes('\0') || !scalar(col.type)))
  )
    return
  return { column: col.origin, op: value === null ? 'is null' : '=', value: value ?? '' }
}
export type Breakdown = { col: Column; unit: 'hour' | 'day' | 'month' | 'value' }
export function breakdowns(columns: Column[], filters: Filter[]) {
  const fixed = new Set(filters.filter((f) => f.op === '=' || f.op === 'is null').map((f) => f.column))
  const time: Breakdown[] = [],
    groups: Breakdown[] = [],
    other: Breakdown[] = []
  for (const col of columns) {
    if (fixed.has(col.name) || !scalar(col.type) || col.name.length > 20000) continue
    if (temporal(col.type)) {
      if (col.type !== 'DATE') time.push({ col, unit: 'hour' })
      if (!/^TIME( |$)/.test(col.type)) time.push({ col, unit: 'month' }, { col, unit: 'day' })
    } else if (/^(VARCHAR|BOOLEAN|ENUM|CHAR|TEXT)/.test(col.type)) groups.push({ col, unit: 'value' })
    else other.push({ col, unit: 'value' })
  }
  return time.concat(groups, other)
}
export function breakdownLabel(choice: Breakdown) {
  const { col, unit } = choice
  return unit === 'value'
    ? col.name
    : (unit === 'hour' ? 'Hour of ' : unit === 'day' ? 'Day of ' : 'Month of ') + col.name
}
export function byColumn(
  choice: Breakdown,
  filters: Filter[],
): Pick<QueryCard, 'sql' | 'viz' | 'title' | 'question'> {
  const { col, unit } = choice
  const n = ident(col.name)
  const grouped = unit === 'value'
  const expr = grouped
    ? n
    : unit === 'hour'
      ? 'HOUR(' + n + ') AS hour'
      : unit === 'day'
        ? 'CAST(' + n + ' AS DATE) AS day'
        : "DATE_TRUNC('month', " + n + ')::DATE AS month'
  const x = grouped ? col.name : unit
  const y = x.toLowerCase() === 'rows' ? 'row_count' : 'rows'
  const sql =
    'SELECT ' +
    expr +
    ',\n       COUNT(*) AS ' +
    y +
    '\nFROM data\nGROUP BY 1\nORDER BY ' +
    (grouped ? '2 DESC, 1' : '1')
  const viz: Viz = {
    kind: grouped ? 'bar' : 'line',
    x,
    y,
    agg: 'none',
    limit: grouped ? 12 : null,
    order: 'original',
    color: grouped ? 'blue' : 'coral',
  }
  const fixed = filters.findLast((f) => f.op === '=' && !!f.value)
  const utc = !grouped && /WITH TIME ZONE|TIMESTAMPTZ/.test(col.type) ? ' (UTC)' : ''
  const title = ((fixed?.value || 'Rows') + ' by ' + x + utc).slice(0, 200)
  const question = (
    'How many rows are there by ' +
    breakdownLabel(choice).toLocaleLowerCase('en') +
    utc +
    '?'
  ).slice(0, 5000)
  return { sql, viz, title, question }
}
