import { numeric, type Cell, type Column } from '../model'
const integers = new Intl.NumberFormat('en-US', { useGrouping: 'always', maximumFractionDigits: 0 })
export const int = (value: number | bigint) => integers.format(value)
export const ms = (v: number) =>
  v < 1
    ? '< 1 ms'
    : v < 1000
      ? int(v) + ' ms'
      : (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' s'
export function bytes(v: number) {
  const k = Math.min(4, Math.floor(Math.log10(Math.max(v, 1)) / 3))
  return (
    (v / 1000 ** k).toLocaleString('en-US', { maximumFractionDigits: 2 }) +
    ' ' +
    ['B', 'kB', 'MB', 'GB', 'TB'][k]
  )
}
export function formatValue(value: Cell, column: Column) {
  if (value === null) return 'NULL'
  if (!numeric(column.type) || !/^[-+]?\d+(?:\.\d+)?$/.test(value)) return value
  // Group the string itself. Large exact decimals and 64-bit integers never
  // pass through a JavaScript floating point value in the table.
  const [i, d] = value.split('.')
  const s = i.length < 2048 ? i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : i
  return d === undefined ? s : s + '.' + d
}
export function tickLabels(values: number[]) {
  // Increase precision until neighbouring ticks remain visibly different.
  const normal = values.map(compact)
  if (new Set(normal).size === values.length) return normal
  for (let digits = 4; digits <= 16; digits += 2) {
    const f = new Intl.NumberFormat('en-US', { maximumSignificantDigits: digits, useGrouping: 'always' })
    const labels = values.map((n) => f.format(n))
    if (new Set(labels).size === values.length && Math.max(...labels.map((s) => s.length)) <= 14)
      return labels
  }
  return values.map((n) => String(n))
}
export function compact(v: number) {
  const a = Math.abs(v)
  const f = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (a >= 1e12) return f(v / 1e12) + 'T'
  if (a >= 1e9) return f(v / 1e9) + 'B'
  if (a >= 1e6) return f(v / 1e6) + 'M'
  if (a >= 1000) return f(v / 1000) + 'K'
  if (a > 0 && a < 0.01) return v.toExponential(1)
  return f(v)
}
export const pretty = (name: string) =>
  name.substring(0, 1).toLocaleUpperCase('en') + name.slice(1).replaceAll('_', ' ')
export const measure = (col: Column) =>
  numeric(col.type)
    ? 'number'
    : /^TIME|^DATE/.test(col.type)
      ? 'time'
      : col.type === 'BOOLEAN'
        ? 'boolean'
        : col.type === 'VARCHAR'
          ? 'text'
          : 'complex'
export function csvCell(s: Cell) {
  if (s === null) return ''
  const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(s) && !/^[-+]?\d+([.]\d+)?$/.test(s) ? "'" + s : s
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function csv(cols: Column[], rows: Cell[][]) {
  return '\uFEFF' + [cols.map((c) => c.name), ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
}
export function filename(s: string) {
  return (
    s
      .normalize('NFC')
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
      .slice(0, 112)
      .replace(/[. ]+$/, '') || 'trama'
  )
}
