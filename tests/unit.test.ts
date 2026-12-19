import { describe, test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  blank,
  canLink,
  queryCard,
  projectDef,
  queryDef,
  defaults,
  initialPageSize,
  filterText,
  numeric,
  type Link,
} from '../src/model'
import {
  validateAST,
  stripDelimiter,
  scopeSQL,
  ident,
  literal,
  chartSQL,
  axes,
  samplingSQL,
} from '../src/engine/sql'
import { firstTable } from '../src/lib/firstTable'
import { propose, suggestions } from '../src/lib/prompt'
import { formatValue, csvCell, tickLabels } from '../src/lib/format'
import { exampleProject } from '../src/lib/examples'
import { portableProject, readProject, quickHash, fullHash, difference } from '../src/lib/storage'
const cols = [
  { name: 'zone', type: 'VARCHAR' },
  { name: 'pickup', type: 'TIMESTAMP' },
  { name: 'fare', type: 'DECIMAL(9,2)' },
  { name: 'área "X"', type: 'INTEGER' },
]
describe('Scope and identifiers', () => {
  test('Escape quotes and preserve literal semicolons', () => {
    expect(ident('área "X"')).toBe('"área ""X"""')
    expect(literal("l'Horta; 5")).toBe("'l''Horta; 5'")
    expect(() => ident('a\0b')).toThrow()
    expect(() => literal('a\0b')).toThrow()
  })
  test('Lexer offsets refer to UTF-8 bytes', () => {
    const sql = 'SELECT "área", 1 FROM data; -- hola'
    const at = Buffer.byteLength(sql.split(';')[0])
    expect(stripDelimiter(sql, { offsets: [0, at], types: [4, 3] })).toBe('SELECT "área", 1 FROM data')
  })
  test('Filter before limiting and sampling', () => {
    const s = defaults()
    s.filters = [
      { column: 'zone', op: '=', value: "l'Horta" },
      { column: 'fare', op: 'is not null', value: '' },
    ]
    s.inputLimit = 7
    const sql = scopeSQL(s, cols)
    expect(sql).toContain(`WHERE "zone" = 'l''Horta' AND "fare" IS NOT NULL LIMIT 7`)
    expect(samplingSQL(sql, s.sample)).toContain(
      'LIMIT 7) AS scoped_rows USING SAMPLE reservoir(10000 ROWS) REPEATABLE(42)',
    )
    expect(filterText(s.filters[1])).toBe('fare is not null')
  })
  test('Reject missing fields and incompatible filters without rounding', () => {
    for (const [column, value] of [
      ['falta', 'hola'],
      ['fare', '1,25'],
      ['fare', '2,321'],
      ['área "X"', '1.1'],
    ]) {
      expect(() => scopeSQL({ ...defaults(), filters: [{ column, op: '=', value }] }, cols)).toThrow()
    }
  })
  test('Keep chart limits outside the SQL calculation', () => {
    const viz = { ...queryCard().viz, agg: 'avg' as const, limit: 8 }
    const sql = chartSQL('SELECT * FROM data', viz, 'zone', 'fare')
    expect(sql).toContain('avg("fare")')
    expect(sql).toContain('GROUP BY 1')
    expect(sql).not.toContain('LIMIT 8')
    expect(axes(viz, cols)).toEqual({ x: 'zone', y: 'fare' })
  })
  test('Reject invalid settings and out-of-range values', () => {
    const q = queryCard()
    for (const patch of [
      { seconds: 0 },
      { seconds: 601 },
      { memory: 20 },
      { memory: 4000 },
      { pageSize: 501 },
      { pageSize: 0 },
      { inputLimit: -4 },
      { sample: { enabled: true, unit: 'percent', size: 100, seed: 2 } },
    ]) {
      expect(queryDef.safeParse({ ...q, settings: { ...q.settings, ...patch } }).success).toBe(false)
    }
  })
  test('Reject syntax trees outside SELECT', () => {
    for (const bad of [
      null,
      {},
      { error: true },
      { statements: [] },
      { statements: [{ node: { type: 'UPDATE_NODE' } }] },
      { statements: [{ node: { type: 'SELECT_NODE', from_table: { type: 'TABLE_FUNCTION' } } }] },
    ]) {
      expect(() => validateAST(bad)).toThrow()
    }
  })
})
describe('Formatting and local questions', () => {
  test('Preserve exact numeric precision', () => {
    expect(formatValue('123456789012345.123400', cols[2])).toBe('123,456,789,012,345.123400')
    expect(formatValue(null, cols[0])).toBe('NULL')
    expect(formatValue('0067', cols[0])).toBe('0067')
    expect(numeric('INTEGER[]')).toBe(false)
    expect(numeric('DECIMAL(22, 9)')).toBe(true)
  })
  test('Keep narrow tick intervals distinguishable', () => {
    for (const ticks of [
      [1000000, 1000001, 1000002],
      [0.007911, 0.007912, 0.007913],
      [-1.2, -1, 0, 1, 2],
    ]) {
      expect(new Set(tickLabels(ticks)).size).toBe(ticks.length)
    }
  })
  test('Distinguish CSV nulls and strings and neutralize formulas', () => {
    expect(csvCell('=SUM(1,2)')).toBe('"\'=SUM(1,2)"')
    expect(csvCell('')).toBe('""')
    expect(csvCell(null)).toBe('')
    expect(csvCell('-20.30')).toBe('"-20.30"')
    expect(csvCell('a"b')).toBe('"a""b"')
  })
  test('Generate working suggestions from the schema', () => {
    for (const q of suggestions(cols)) expect(propose(q, cols).sql, q).toContain('FROM data')
    expect(propose('Average fare by zone', cols).sql).toContain('AVG("fare")')
    expect(propose('How many trips per hour?', cols).sql).toContain('HOUR("pickup")')
  })
  test('Explain ambiguous questions without generating SQL', () => {
    for (const s of [
      'How many trips by neighborhood?',
      'Average of zone',
      'Average by zone',
      'Count by zone where fare > 5',
      'Sum and average of fare',
    ])
      expect(propose(s, cols).sql, s).toBeUndefined()
    expect(propose('Count by hour', [...cols, { name: 'fecha', type: 'DATE' }]).sql).toBeUndefined()
  })
})
describe('Project storage and fingerprints', () => {
  test('Reject duplicate and circular connections', () => {
    const links = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ] as Link[]
    expect(canLink(links, 'a', 'c')).toBe(true)
    expect(canLink(links, 'a', 'b')).toBe(false)
    expect(canLink(links, 'c', 'a')).toBe(false)
    expect(canLink(links, 'b', 'b')).toBe(false)
  })
  test('Validate all three starter canvases', () => {
    for (const k of ['taxis_nyc', 'sales', 'sensors'] as const)
      expect(projectDef.parse(exampleProject(k)).cards).toHaveLength(4)
  })
  test('Exclude permissions and results from exported JSON', async () => {
    const p = blank()
    p.source = {
      columns: cols,
      count: 8,
      name: 'sales.parquet',
      path: 'sales.parquet',
      size: 100,
      lastModified: 123,
      signature: 'a'.repeat(64),
      fileKey: 'id-privado',
    }
    const json = portableProject(Object.assign(p, { runs: ['oculto'] }))
    expect(json).not.toContain('id-privado')
    expect(json).not.toContain('oculto')
    const imported = await readProject(new File([json], 'sales.json'))
    expect(imported.id).not.toBe(p.id)
    expect(imported.source?.fileKey).toBeUndefined()
    expect(difference(p.source, imported.source!)).toEqual([])
    expect(difference(p.source, { ...imported.source!, count: 9, columns: cols.slice(1) })).toEqual([
      'rows',
      'schema',
    ])
  })
  test('Reject unknown versions, reserved IDs and unsafe numbers', async () => {
    const p = exampleProject('sales')
    await expect(readProject(new File([JSON.stringify({ ...p, version: 100 })], 'x.json'))).rejects.toThrow(
      /version/,
    )
    await expect(readProject(new File(['{'], 'x.json'))).rejects.toThrow(/JSON/)
    p.cards[0].id = '__proto__'
    expect(projectDef.safeParse(p).success).toBe(false)
  })
  test('Match a small file fingerprint against its SHA-256 digest', async () => {
    const file = new File([readFileSync('tests/fixtures/tipos.parquet')], 'tipos.parquet')
    const fast = await quickHash(file),
      hash = await fullHash(file, () => {}, new AbortController().signal)
    expect(fast).toEqual(hash)
    expect(hash).toBe('4fca94eda507384913c909d63fcc2b3bae973bc1dbcc1d0b2fa04f2bea4963e8')
  })
})

describe('Ambiguity and lineage', () => {
  test('Never silently turn an unknown column or implicit filter into a row count', () => {
    for (const q of [
      'Count missingColumn by zone',
      'How many trips in Chelsea?',
      'Average fare from last night by zone',
      'How many trips by hour of payment date',
      'Count by day of pickup in 2026',
      'How many orders without discounts by zone',
    ]) {
      expect(propose(q, cols).sql, q).toBeUndefined()
    }
    expect(propose('How many rows are there', [...cols, { name: 'rows', type: 'INTEGER' }]).sql).toContain(
      'COUNT(*)',
    )
    expect(propose('Count by hour', [{ name: 'fecha', type: 'DATE' }]).sql).toBeUndefined()
    expect(propose('Average fare for each zone', cols).sql).toContain('AVG("fare")')
    expect(propose('How many distinct values of zone are there', cols).sql).toContain(
      'COUNT(DISTINCT "zone")',
    )
    expect(propose('Count distinct zone', cols).sql).toContain('COUNT(DISTINCT "zone")')
    expect(propose('Count zone by zone', cols).sql).toContain('COUNT("zone")')
  })
  test('Reserve identifiers for inspection and null counting', () => {
    for (const id of ['__profile', '__stats', 'constructor', '__proto__']) {
      expect(queryDef.safeParse({ ...queryCard(), id }).success).toBe(false)
    }
  })
})

test('Reuse inspected data, timings and row counts in the first table', () => {
  const rows = Array.from({ length: 50 }, (_, i) => [String(i)])
  const { card, run } = firstTable({
    columns: [{ name: 'id', type: 'INTEGER' }],
    count: 77,
    rows,
    nulls: [0],
    pageMs: 8.5,
    elapsed: 13,
    engine: 'test',
    warnings: [],
  })
  expect(card.sql).toBe('SELECT *\nFROM data')
  expect(card.settings.sample.enabled).toBe(false)
  expect(run.nodeId).toBe(card.id)
  expect(run.final?.grid.rows).toBe(rows)
  expect(run.final?.grid.more).toBe(true)
  expect(run.final?.grid.columns[0].origin).toBe('id')
  expect(run.final?.outputCount).toBe(77)
  expect(run.final?.ms).toBe(8.5)
  expect(initialPageSize(300)).toBe(50)
  expect(initialPageSize(6000)).toBe(8)
  expect(initialPageSize(50000)).toBe(1)
})
