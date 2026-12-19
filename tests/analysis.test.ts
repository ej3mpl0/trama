import { describe, expect, test } from 'vitest'
import {
  queryCard,
  noteCard,
  projectDef,
  blank,
  type Filter,
  type QueryCard,
  type Run,
  type Row,
} from '../src/model'
import { breakdowns, byColumn, casebook, cellFilter, matchCard, normalized } from '../src/lib/analysis'
import { affectsEvidence, flagNotes, editedLink } from '../src/lib/review'
import { comparisons, alignPair, exactGap, maximum, numericOrder } from '../src/lib/contrast'
import { exampleProject, templates } from '../src/lib/examples'
const zone: Filter = { column: 'zone', op: '=', value: 'Chelsea' }
const time = { name: 'pickup', type: 'TIMESTAMP' }
const text = { name: 'zone', type: 'VARCHAR', origin: 'zone' }
describe('Interpretation and lineage', () => {
  test('Each example note has a follow-up query', () => {
    for (const t of Object.values(casebook)) {
      expect(t.sql).toMatch(/^SELECT /)
      expect(t.sql).toMatch(/FROM data/)
      expect(t.sql.split(';')).toHaveLength(2)
    }
  })
  test('Breakdowns respect column types and fixed filters', () => {
    const date = { name: 'fecha', type: 'DATE' },
      hour = { name: 'hour', type: 'TIME' }
    const result = breakdowns([text, time, date, hour, { name: 'obj', type: 'STRUCT(a VARCHAR)' }], [zone])
    expect(result.map((r) => r.col.name + '-' + r.unit)).toEqual([
      'pickup-hour',
      'pickup-month',
      'pickup-day',
      'fecha-month',
      'fecha-day',
      'hour-hour',
    ])
    expect(byColumn(result[0], [zone])).toMatchObject({
      title: 'Chelsea by hour',
      viz: { kind: 'line', x: 'hour', y: 'rows' },
    })
    expect(byColumn(result[2], []).sql).toContain('CAST("pickup" AS DATE)')
    expect(byColumn(result[1], []).sql).toContain("DATE_TRUNC('month'")
  })
  test('Quote identifiers, limit visible points and avoid alias collisions', () => {
    const weird = { col: { name: 'Name con "comillas"', type: 'VARCHAR' }, unit: 'value' } as const
    const result = byColumn(weird, [zone])
    expect(result.sql).toContain('"Name con ""comillas"""')
    expect(result.sql).not.toContain('Chelsea')
    expect(result.viz.limit).toBe(12)
    expect(byColumn({ col: { name: 'ROWS', type: 'VARCHAR' }, unit: 'value' }, []).viz.y).toBe('row_count')
  })
  test('Filter exact values and nulls only when the source column is known', () => {
    expect(cellFilter(text, '', false, 2)).toEqual({ column: 'zone', value: '', op: '=' })
    expect(cellFilter(text, null, false, 2)).toEqual({ column: 'zone', value: '', op: 'is null' })
    expect(
      cellFilter({ name: 'alias', type: 'DECIMAL(25,6)', origin: 'real' }, '123456789012345.123400', false, 1)
        ?.value,
    ).toBe('123456789012345.123400')
    expect(cellFilter({ ...text, origin: undefined }, 'value', false, 0)).toBeUndefined()
    expect(cellFilter(text, 'x'.repeat(8193), false, 0)).toBeUndefined()
    expect(cellFilter({ ...text, type: 'STRUCT(x INTEGER)' }, '{x:2}', false, 0)).toBeUndefined()
    expect(cellFilter(text, 'xxx…', true, 1)).toBeUndefined()
    expect(cellFilter(text, 'x', false, 32)).toBeUndefined()
    expect(cellFilter(text, 'x\0y', false, 0)).toBeUndefined()
  })
  test('Follow unambiguous replacements and drop ambiguous or removed filters', () => {
    const ex = exampleProject('taxis_nyc'),
      link = ex.links.find((l) => !!l.filter)!
    const old = [link.filter!]
    const other = { ...zone, value: 'SoHo' }
    expect(editedLink(link, old, [zone]).filter).toEqual(zone)
    expect(editedLink(link, old, old)).toBe(link)
    expect(editedLink(link, old, []).filter).toBeUndefined()
    expect(editedLink(link, old, [zone, other]).filter).toBeUndefined()
    expect(editedLink(link, [...old, other], [other]).filter).toBeUndefined()
  })
  test('Search titles, questions, notes and scope without accents', () => {
    const c = queryCard()
    c.settings.filters = [zone]
    c.question = '¿Cuál es el máximo?'
    expect(matchCard(c, normalized('MÁXIMO'))).toBe(true)
    expect(matchCard(c, normalized('chelsea'))).toBe(true)
    expect(matchCard({ ...noteCard(), text: 'Mantener el índice' }, 'indice')).toBe(true)
    expect(matchCard(c, '90')).toBe(false)
  })
  test('Preserve notes and flag only the affected evidence', () => {
    const ex = exampleProject('taxis_nyc')
    const original = ex.cards[1] as QueryCard
    const aux = noteCard()
    const cards = flagNotes([...ex.cards, aux], ex.links, 'query', original.id)
    expect(cards[3]).toMatchObject({ text: templates.taxis_nyc.note.text, review: 'query' })
    expect(cards[4]).toBe(aux)
    expect(affectsEvidence(original, { ...original, title: 'otro' })).toBe(false)
    expect(affectsEvidence(original, { ...original, sql: 'SELECT * FROM data' })).toBe(true)
    expect(
      affectsEvidence(original, { ...original, settings: { ...original.settings, filters: [zone] } }),
    ).toBe(true)
    expect(projectDef.safeParse({ ...ex, cards }).success).toBe(true)
    expect(projectDef.safeParse({ ...blank(), cards: [{ ...aux, review: 'otro' }] }).success).toBe(false)
  })
})
function source() {
  const ex = exampleProject('taxis_nyc')
  const a = ex.cards[1] as QueryCard
  const b = { ...queryCard(), ...byColumn({ col: time, unit: 'hour' }, [zone]) }
  b.settings.filters = [zone]
  const filled = (c: QueryCard, points: Row[]): Run => ({
    version: 1,
    phase: 'complete',
    display: 'final',
    nodeId: c.id,
    runId: c.id,
    final: {
      version: 1,
      ms: 6,
      runId: c.id,
      grid: {
        columns: [
          { name: 'hour', type: 'BIGINT' },
          { name: c.viz.y, type: 'BIGINT' },
        ],
        page: 0,
        partial: false,
        rows: points,
        more: false,
      },
      plot: { points, status: 'ok', x: 'hour', y: c.viz.y, omitted: 0, limited: false },
    },
  })
  const runs = {
    [a.id]: filled(a, [
      ['0', '0'],
      ['3', '12'],
      ['17', '5251'],
      ['18', '5676'],
    ]),
    [b.id]: filled(b, [
      ['0', '10'],
      ['17', '3677'],
    ]),
  }
  return { a, b, runs, pairs: () => comparisons(a.id, [a, b], runs) }
}
describe('Branch comparison', () => {
  test('Align hours and keep missing values distinct from zero', () => {
    const { pairs } = source()
    const { rows } = alignPair(pairs()[0])
    expect(rows).toHaveLength(24)
    expect(rows[0]).toEqual(['00:00', '0', '10'])
    expect(rows[3]).toEqual(['03:00', '12', null])
    expect(rows[4]).toEqual(['04:00', null, null])
    expect(rows[17]).toEqual(['17:00', '5251', '3677'])
  })
  test('Exclude samples, stale versions, limited inputs and truncated charts', () => {
    const { pairs, b, runs } = source()
    runs[b.id].display = 'preview'
    expect(pairs()).toHaveLength(0)
    runs[b.id].display = 'final'
    b.settings.inputLimit = 100
    expect(pairs()).toHaveLength(0)
    b.settings.inputLimit = null
    b.viz.limit = 12
    expect(pairs()).toHaveLength(0)
    b.viz.limit = null
    runs[b.id].version++
    expect(pairs()).toHaveLength(0)
  })
  test('Reject incompatible metrics and scopes', () => {
    const { pairs, a, b } = source()
    b.sql = b.sql.replace('COUNT(*)', 'SUM(fare)')
    expect(pairs()).toHaveLength(0)
    b.sql = a.sql
    b.settings.filters = [zone, { column: 'payment', op: '=', value: 'Cash' }]
    expect(pairs()).toHaveLength(0)
    b.settings.filters = [...a.settings.filters]
    expect(pairs()).toHaveLength(0)
  })
  test('Compare peaks without rounding a 20-digit decimal', () => {
    const lo = '2.12345678901234567890',
      hi = '2.12345678901234567891'
    expect(Number(lo)).toBe(Number(hi))
    expect(
      maximum([
        ['a', lo],
        ['b', hi],
        ['c', null],
        [null, '4'],
      ]),
    ).toEqual({ index: 1, count: 1 })
    expect(
      maximum([
        ['a', '-1.10'],
        ['b', '-1.1'],
        ['c', '-1.11'],
      ]),
    ).toEqual({ index: 0, count: 2 })
    expect(maximum([['a', null]])).toEqual({ index: -1, count: 0 })
  })
  test('Sort decimal keys and large integers at their original precision', () => {
    const x = [
      '-0.12345678901234567892',
      '-0.12345678901234567891',
      '0',
      '1.1',
      '9007199254740992',
      '9007199254740993',
    ]
    expect(x.slice().reverse().sort(numericOrder)).toEqual(x)
    const { pairs, a, runs } = source()
    runs[a.id].final!.plot!.points[0][0] = 'NaN'
    expect(pairs()).toHaveLength(0)
  })
  test('Exact differences and missing groups', () => {
    expect(exactGap('5251', '3677')).toEqual({ value: '1574', larger: 0 })
    expect(exactGap('-0.30', '0.1')).toEqual({ value: '0.40', larger: 1 })
    expect(exactGap('110.00', '110')).toEqual({ value: '0.00', larger: null })
    expect(exactGap(null, '0')).toBeUndefined()
    expect(exactGap('1e10', '0')).toBeUndefined()
  })
})

test('Example thumbnails use the verified peaks of all four series', async () => {
  const { exampleSeries } = await import('../src/lib/reference')
  const peaks = [
    ['taxis_nyc', 24, 18, 5676],
    ['sales', 12, 11, 275583.33],
    ['sensors', 24, 14, 29.53],
    ['requests', 24, 14, 120],
  ] as const
  for (const [key, n, idx, peak] of peaks) {
    const series = exampleSeries(key)
    expect(series).toHaveLength(n)
    expect(Math.max(...series)).toBe(peak)
    expect(series.indexOf(peak)).toBe(idx)
  }
})
