import type { Column, Page, Plot, Row, Viz } from '../model'
import { chartSQL, axes, maxPoints } from './sql'
type Reader = (sql: string, cols: Column[], limit: number) => Page

// Use an in-memory page only when it fully determines the chart. For any
// aggregation, ordering or missing points the worker evaluates the real SQL.
export function makePlot(sql: string, v: Viz, g: Page, read?: Reader): Plot | undefined {
  if (v.kind === 'table') return
  const { x, y } = axes(v, g.columns)
  const out: Plot = { status: 'ok', x, y, points: [], limited: false, omitted: 0 }
  if (!x || !y || x === y)
    return {
      ...out,
      status: 'config',
      message: 'Choose two different axes. Use a numeric measure or a count for Y.',
    }
  const cap = maxPoints(v)
  if (v.limit && v.limit > cap)
    return { ...out, status: 'config', message: 'The limit is ' + cap + ' for this chart type.' }
  const n = v.limit ?? cap
  let pairs: Row[], more: boolean
  if (
    !g.page &&
    (!g.more || g.rows.length >= n) &&
    !g.partial &&
    v.agg === 'none' &&
    v.order === 'original'
  ) {
    const ix = g.columns.findIndex((c) => c.name === x),
      iy = g.columns.findIndex((c) => c.name === y)
    pairs = g.rows.slice(0, n).map((r) => [r[ix], r[iy]])
    more = g.more || g.rows.length > n
  } else {
    if (!read) return
    const p = read(
      chartSQL(sql, v, x, y),
      [
        { name: 'x_axis', type: '' },
        { name: 'y_axis', type: '' },
      ],
      n,
    )
    if (p.partial)
      return {
        ...out,
        status: 'config',
        message: 'Labels are too long. Use a shorter SQL expression.',
      }
    pairs = p.rows
    more = p.more
  }
  if (more && !v.limit)
    return {
      ...out,
      status: 'limit',
      message: 'More than ' + cap + ' points. Group the rows or set a visible limit.',
    }
  if (!pairs.length) return { ...out, status: 'empty' }
  out.limited = more
  const labels = new Set()
  for (const [a, b] of pairs) {
    if (b !== null && (!Number.isFinite(Number(b)) || Math.abs(Number(b)) > Number.MAX_SAFE_INTEGER))
      return {
        ...out,
        status: 'config',
        message: 'The measure is infinite or exceeds safe numeric precision. Rescale it in SQL.',
      }
    if (a === null || b === null) out.omitted++
    if (a !== null && labels.has(a))
      return {
        ...out,
        status: 'config',
        message: 'Multiple measurements share an X value. Choose an aggregation to group them.',
      }
    labels.add(a)
  }
  if (out.omitted === pairs.length)
    return { ...out, status: 'empty', message: 'Every point contains a null value. Check the table.' }
  out.points = pairs
  return out
}
