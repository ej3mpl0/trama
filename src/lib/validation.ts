import type { QueryCard } from '../model'
import { maxPoints } from '../engine/sql'
export function invalid(c: QueryCard) {
  const s = c.settings,
    a = s.sample,
    v = c.viz
  const integer = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max
  if (c.title.length > 512) return 'The title is too long.'
  if (s.filters.length > 32) return 'Use up to 32 input filters.'
  if (!c.sql.trim()) return 'Enter a SQL query.'
  if (c.sql.length > 50000) return 'The query exceeds 50,000 characters.'
  if (!integer(s.pageSize, 1, 500)) return 'Choose 1 to 500 rows per page.'
  if (!integer(s.seconds, 1, 600)) return 'Choose 1 to 600 seconds.'
  if (s.network !== undefined && !integer(s.network, 1, 16384))
    return 'Set the remote read limit between 1 and 16,384 MiB.'
  if (!integer(s.memory, 32, 2048)) return 'Choose 32 to 2,048 MB.'
  if (!integer(a.seed, 0, 2147483647)) return 'Use a whole number between 0 and 2,147,483,647 for the seed.'
  if (a.unit === 'rows' && !integer(a.size, 1, 500000)) return 'Choose 1 to 500,000 sample rows.'
  if (a.unit === 'percent' && !(a.size >= 0.001 && a.size < 100))
    return 'Choose a percentage of at least 0.001 and less than 100.'
  if (s.inputLimit !== null && !integer(s.inputLimit, 1, Number.MAX_SAFE_INTEGER))
    return 'The input limit must be a positive whole number.'
  if (v.limit !== null && !integer(v.limit, 1, maxPoints(v)))
    return 'The chart supports between 1 and ' + maxPoints(v) + ' points.'
  return null
}
