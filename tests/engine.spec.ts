import { test, expect, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import type { Options } from './harness'
import type { Example } from '../src/model'
const host = 'http://localhost:4568'
async function harness(page: Page) {
  await page.goto(host + '/tests/harness.html')
  await page.waitForFunction(() => !!window.tramaTest)
}
async function file(page: Page, name: string) {
  await page.locator('#file').setInputFiles(name.includes('/') ? name : 'tests/fixtures/' + name + '.parquet')
  return page.evaluate(() => window.tramaTest.connect())
}
async function example(page: Page, key: Example) {
  return page.evaluate((k) => window.tramaTest.connect(k), key)
}
async function q(page: Page, sql: string, options: Partial<Options> = {}) {
  return page.evaluate((opt) => window.tramaTest.query(opt), { ...options, sql } as Options)
}
async function rows(page: Page, sql: string, options: Partial<Options> = {}) {
  return (await q(page, sql, options)).result.grid.rows
}
test.beforeEach(async ({ page }) => harness(page))
test('Preserve exact types, quoted identifiers and nulls', async ({ page }) => {
  const p = await file(page, 'tipos')
  expect(p.count).toBe(8)
  expect(p.rows[0]).toEqual([
    '9007199254740993',
    'A',
    '123456789012345.123400',
    '1',
    '2025-03-08 16:30:55.123456+00',
    '2024-02-29',
    'false',
    'NULL',
  ])
  expect(p.rows[1][7]).toBe('')
  expect(p.rows[2][7]).toBeNull()
  expect(p.nulls).toEqual([0, 1, 2, 1, 4, 4, 2, 1])
  const stats = await page.evaluate(() => window.tramaTest.stats())
  expect(stats.type === 'stats' && stats.nulls).toEqual(p.nulls)
  const hash = await page.evaluate(() => window.tramaTest.fingerprint())
  expect(hash.full).toBe(hash.quick)
  expect(await rows(page, `SELECT MAX("área ""€/ud"""), SUM(uds) FROM data; -- fin`)).toEqual([
    ['123456789012345.123400', '34'],
  ])
  expect(
    await rows(page, 'SELECT uds FROM data', {
      settings: { filters: [{ column: 'grupo', op: '=', value: "l'Horta" }] },
    }),
  ).toEqual([['7']])
  expect(
    await rows(page, 'SELECT "id venta" FROM data', {
      settings: { filters: [{ column: 'grupo', op: 'is null', value: '' }] },
    }),
  ).toEqual([['8']])
  expect(
    await rows(page, 'SELECT count(*) FROM data', {
      settings: { filters: [{ column: 'activo', op: '=', value: 'true' }] },
    }),
  ).toEqual([['2']])
  expect(await rows(page, "SELECT 'a;á' AS literal FROM data LIMIT 1;")).toEqual([['a;á']])
})
test('Distinguish a valid empty file from an invalid Parquet file', async ({ page }) => {
  const p = await file(page, 'vacio')
  expect(p.count).toBe(0)
  expect(p.rows).toEqual([])
  expect(p.columns).toHaveLength(8)
  expect(await rows(page, 'SELECT * FROM data')).toEqual([])
  const v = await q(page, 'SELECT count(*) FROM data', { mode: 'both' })
  expect(v.result.grid.rows).toEqual([['0']])
  expect(v.preview?.sampleCount).toBe(0)
  await expect(file(page, 'roto')).rejects.toThrow(/Could not read|corrupt/i)
  const recovered = await file(page, 'tipos')
  expect(recovered.count).toBe(8)
})
test('Inspect lists, structs, binary values and non-finite measures', async ({ page }) => {
  const p = await file(page, 'complejo')
  expect(p.warnings.join(' ')).toContain('Complex')
  expect(p.rows[0][1]).toContain('Ana')
  expect(p.rows[0][2]).toBe('[1, 2]')
  expect(p.rows[2][2]).toBeNull()
  expect(p.rows[0][3]).toContain('AB')
  const { result } = await q(page, 'SELECT id, temperatura FROM data', {
    viz: { kind: 'line', x: 'id', y: 'temperatura' },
  })
  expect(result.plot?.status).toBe('config')
  expect((await rows(page, 'SELECT info.nombre AS nombre FROM data WHERE id=1'))[0]).toEqual(['Ana'])
})
test('Browse a wide schema without selecting every column', async ({ page }) => {
  const p = await file(page, 'ancho')
  expect(p.columns).toHaveLength(300)
  expect(p.rows[0]).toHaveLength(300)
  expect(await rows(page, 'SELECT MAX("variable 299") FROM data')).toEqual([['11']])
  const o = await page.evaluate(() => window.tramaTest.stats())
  expect(o.type === 'stats' && o.nulls.every((n) => n === 0)).toBeTruthy()
})
test('Pagination preserves aggregates', async ({ page }) => {
  await example(page, 'taxis_nyc')
  const sql = 'SELECT zone, COUNT(*) AS trips FROM data GROUP BY 1 ORDER BY 2 DESC'
  const small = await q(page, sql, { settings: { pageSize: 1 } })
  const second = await q(page, sql, { settings: { pageSize: 1 }, page: 1 })
  const all = await q(page, sql, { settings: { pageSize: 500 } })
  expect(small.result.grid.rows[0]).toEqual(['Midtown', '69931'])
  expect(small.result.grid.more).toBe(true)
  expect(second.result.grid.rows[0]).toEqual(all.result.grid.rows[1])
  expect(all.result.grid.rows.reduce((n, p) => n + Number(p[1]), 0)).toBe(284760)
  const limited = await rows(page, 'SELECT COUNT(*) FROM data', {
    settings: { inputLimit: 777, pageSize: 1 },
  })
  expect(limited).toEqual([['777']])
  const hour = await rows(
    page,
    'SELECT HOUR(pickup) AS hour, count(*) AS n FROM data GROUP BY 1 ORDER BY 2 DESC LIMIT 1',
    { settings: { filters: [{ column: 'zone', op: '=', value: 'Midtown' }] } },
  )
  expect(hour).toEqual([['18', '5676']])
})
test('Reproduce reservoir and Bernoulli samples', async ({ page }) => {
  await example(page, 'taxis_nyc')
  for (const unit of ['rows', 'percent'] as const) {
    const run = (seed: number) =>
      q(page, 'SELECT min(zone),max(zone),COUNT(*),SUM(trip_id) FROM data', {
        mode: 'both',
        settings: {
          filters: [{ column: 'zone', op: '=', value: 'Chelsea' }],
          inputLimit: 5000,
          sample: { enabled: true, seed, size: unit === 'rows' ? 320 : 15, unit },
        },
      })
    const a = await run(37),
      b = await run(37),
      d = await run(74)
    expect(a.preview!.grid).toEqual(b.preview!.grid)
    expect(a.preview!.grid.rows).not.toEqual(d.preview!.grid.rows)
    expect(a.result.grid).toEqual(d.result.grid)
    expect(a.result.grid.rows[0].slice(0, 3)).toEqual(['Chelsea', 'Chelsea', '5000'])
    expect(a.preview!.sampleCount).toBe(Number(a.preview!.grid.rows[0][2]))
    if (unit === 'rows') expect(a.preview!.sampleCount).toBe(320)
    else expect(a.preview!.sampleCount).toBeGreaterThan(0)
    expect(a.preview!.sampleCount).toBeLessThan(5000)
  }
})
test('Handle schema changes and skip samples for complex queries', async ({ page }) => {
  await example(page, 'sales')
  const sql =
    'WITH a AS (SELECT "category", SUM(amount) AS valor FROM data GROUP BY 1) SELECT * FROM a ORDER BY valor DESC'
  const sum = await q(page, sql, { mode: 'both' })
  expect(sum.preview).toBeUndefined()
  expect(sum.result.skip).toBeTruthy()
  expect(sum.result.grid.rows[0]).toEqual(['Technology', '2040352.91'])
  const windowed = await q(page, 'SELECT date, ROW_NUMBER() OVER (ORDER BY date) FROM data LIMIT 2', {
    mode: 'both',
  })
  expect(windowed.preview).toBeUndefined()
  expect(windowed.result.grid.rows).toHaveLength(2)
  expect(await rows(page, 'SELECT COUNT(*) FROM (SELECT * FROM data WHERE units>0) AS a')).toEqual([
    ['28912'],
  ])
})
test('Restrict SQL to the source view and recover from errors', async ({ page }) => {
  const remote: string[] = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(host + '/')) remote.push(r.url())
  })
  await file(page, 'tipos')
  const invalid = [
    'DELETE FROM data',
    'DROP VIEW data',
    'INSTALL parquet',
    'PRAGMA version',
    'SELECT * FROM data; SELECT * FROM data',
    "SELECT * FROM read_parquet('ajeno.parquet')",
    "SELECT * FROM read_csv('otro.csv')",
    "SELECT * FROM 'otro.parquet'",
    "SELECT * FROM data WHERE EXISTS (SELECT * FROM read_csv('otro.csv'))",
    'SELECT * FROM information_schema.tables',
    'SELECT * FROM data, duckdb_settings()',
    "SELECT current_setting('threads') FROM data",
    "COPY data TO 'exportacion.csv'",
    'SELECT * FROM data USING SAMPLE 5%',
    'SELECT * FROM otros',
    'SELECT * FROM data WHERE',
    'SELECT columna_inexistente FROM data',
    'WITH x AS (SELECT * FROM otros) SELECT * FROM x',
    'SELECT COUNT(*) FROM data; -- comentario\nSET threads=3',
    "SELECT * FROM data WHERE uds = 'abc'",
  ]
  for (const sql of invalid) await expect(q(page, sql), sql).rejects.toThrow()
  expect(await rows(page, "SELECT 'drop table data; -- texto' FROM data limit 1")).toEqual([
    ['drop table data; -- texto'],
  ])
  expect(await rows(page, 'SELECT count(*) FROM data')).toEqual([['8']])
  expect(remote).toEqual([])
})
test('Build charts from full results with explicit limits and aggregation', async ({ page }) => {
  await example(page, 'sensors')
  const sql = 'SELECT recorded_at,temperature FROM data'
  const v = { kind: 'line' as const, x: 'recorded_at', y: 'temperature' }
  const no = await q(page, sql, { settings: { pageSize: 1 }, viz: v })
  expect(no.result.plot?.status).toBe('limit')
  const reduced = await q(page, 'SELECT row_number() over () AS n, temperature FROM data', {
    settings: { pageSize: 1 },
    viz: { ...v, x: 'n', limit: 12 },
  })
  expect(reduced.result.plot?.points).toHaveLength(12)
  expect(reduced.result.plot?.limited).toBe(true)
  const grouped = await q(page, 'SELECT sector, temperature FROM data', {
    settings: { pageSize: 1 },
    viz: { ...v, x: 'sector', agg: 'avg', order: 'value' },
  })
  expect(grouped.result.plot?.points).toHaveLength(5)
  expect(grouped.result.plot?.points[0][0]).toBe('East')
  expect(grouped.result.grid.rows).toHaveLength(1)
})
test('Handle chart nulls, negative values, duplicate labels and empty results', async ({ page }) => {
  await file(page, 'negativos')
  const viz = { kind: 'bar' as const, x: 'x', y: 'y' }
  const simple = await q(page, 'SELECT * FROM data', { viz })
  expect(simple.result.plot?.status).toBe('ok')
  expect(simple.result.plot?.omitted).toBe(1)
  const duplicate = await q(page, 'SELECT * FROM data', { viz: { ...viz, x: 'etiqueta' } })
  expect(duplicate.result.plot?.status).toBe('config')
  expect((await q(page, 'SELECT * FROM data WHERE 1=0', { viz })).result.plot?.status).toBe('empty')
})
test('Cancel queued work, replace the current run and recover', async ({ page }) => {
  await example(page, 'taxis_nyc')
  const result = await page.evaluate(async () => {
    const api = window.tramaTest
    const heavy = 'SELECT sum(a.trip_id * b.passengers) FROM data a CROSS JOIN data b'
    const a = api.query({ sql: heavy, key: 'n' }).then(
      () => false,
      (e) => e.name,
    )
    const b = api.query({ sql: 'SELECT COUNT(*) FROM data', key: 'm' }).then(
      () => false,
      (e) => e.name,
    )
    api.cancel('m')
    await new Promise((r) => setTimeout(r, 60))
    const c = api.query({ sql: 'SELECT COUNT(*) FROM data', key: 'n' })
    return [await a, await b, (await c).result.grid.rows]
  })
  expect(result).toEqual(['AbortError', 'AbortError', [['284760']]])
})
test('Recover after hitting time and memory limits', async ({ page }) => {
  await example(page, 'sensors')
  await expect(
    q(page, 'SELECT SUM(a.temperature*b.humidity) FROM data a CROSS JOIN data b', {
      settings: { seconds: 1 },
    }),
  ).rejects.toThrow(/Time limit/)
  // One new worker for the sort after the timeout, another after exhausting memory.
  let workers = 0
  page.on('worker', () => workers++)
  await expect(
    q(page, 'SELECT DISTINCT recorded_at, sensor, humidity, temperature FROM data ORDER BY 1,2,3', {
      settings: { memory: 32 },
    }),
  ).rejects.toThrow(/Out of memory/)
  expect(workers).toBe(1)
  expect(await rows(page, 'SELECT COUNT(*) FROM data')).toEqual([['1000000']])
  expect(workers).toBe(2)
  await expect(q(page, 'SELECT "out of memory" FROM data')).rejects.toThrow(/resolve a column/)
  expect(await rows(page, 'SELECT COUNT(*) FROM data')).toEqual([['1000000']])
  expect(workers).toBe(2)
})
test('Optional ten-million-row benchmark', async ({ page }) => {
  const path = 'benchmarks/carga-10000000.parquet'
  test.skip(!existsSync(path), 'Generate with scripts/fixtures.py --large 10000000')
  const p = await file(page, path)
  expect(p.count).toBe(10_000_000)
  const s = await rows(page, 'SELECT COUNT(*),SUM(valor),COUNT(*)-COUNT(nivel) FROM data')
  expect(s).toEqual([['10000000', '5509995567', '526316']])
})

test('Report duplicate names and preserve their values', async ({ page }) => {
  const p = await file(page, 'duplicado')
  expect(new Set(p.columns.map((c) => c.name.toLowerCase())).size).toBe(3)
  expect(p.rows[0]).toEqual(['1', '4', '7'])
  expect(p.warnings.join(' ')).toMatch(/DuckDB shows/)
  const cols = p.columns.map((c) => '"' + c.name + '"').join(', ')
  expect(await rows(page, 'SELECT ' + cols + ' FROM data')).toEqual(p.rows)
})
test('Distinguish direct column aliases from expressions', async ({ page }) => {
  await example(page, 'taxis_nyc')
  const simple = await q(
    page,
    'SELECT zone AS barrio, UPPER(zone) AS zone, COUNT(*) AS total FROM data GROUP BY 1,2',
    { mode: 'both' },
  )
  expect(simple.result.grid.columns.map((c) => c.origin)).toEqual(['zone', undefined, undefined])
  expect(simple.preview!.grid.columns).toEqual(simple.result.grid.columns)
  const star = await q(page, 'SELECT * FROM data LIMIT 1')
  expect(star.result.grid.columns.every((c) => c.origin === c.name)).toBe(true)
  const changed = await q(page, 'SELECT * REPLACE (UPPER(zone) AS zone) FROM data LIMIT 1')
  expect(changed.result.grid.columns.find((c) => c.name === 'zone')!.origin).toBeUndefined()
})
test('Sample a projection with seed zero and a filter outside the output', async ({ page }) => {
  await example(page, 'taxis_nyc')
  const options = {
    mode: 'both' as const,
    settings: {
      sample: { enabled: true, unit: 'rows' as const, size: 211, seed: 0 },
      filters: [{ column: 'zone', op: '=' as const, value: 'Midtown' }],
    },
  }
  const a = await q(page, 'SELECT COUNT(*) AS n, SUM(trip_id) AS suma FROM data', options)
  const b = await q(page, 'SELECT COUNT(*) AS n, SUM(trip_id) AS suma FROM data', options)
  expect(a.preview!.grid.rows).toEqual(b.preview!.grid.rows)
  expect(a.preview!.grid.rows[0][0]).toBe('211')
  expect(a.result.grid.rows[0][0]).toBe('69931')
  const c = await q(page, 'SELECT COUNT(*) FROM data', options)
  expect(c.preview!.sampleCount).toBe(211)
  expect(c.preview!.grid.rows[0]).toEqual(['211'])
  expect(c.result.grid.rows[0]).toEqual(['69931'])
})

test('Preserve positional references with and without named columns', async ({ page }) => {
  await file(page, 'tipos')
  for (const sql of [
    'SELECT #1 AS original FROM data ORDER BY 1',
    'SELECT #1 AS original, uds FROM data ORDER BY 1',
    'SELECT SUM(#1), MAX(#2), COUNT(*) FROM data',
  ]) {
    const { result, preview } = await q(page, sql, { mode: 'both' })
    expect(preview?.sampleCount).toBe(8)
    expect(preview?.grid).toEqual(result.grid)
  }
  const smaller = await q(page, 'SELECT MAX(#1) AS id, SUM(uds) FROM data', {
    mode: 'both',
    settings: { sample: { enabled: true, seed: 42, size: 3, unit: 'rows' } },
  })
  expect(smaller.preview?.sampleCount).toBe(3)
  expect(smaller.result.grid.rows).toEqual([['9907199254740997', '34']])
})

test('Bound long text pages while preserving rows, nulls, Unicode and SQL values', async ({ page }) => {
  await page.locator('#file').setInputFiles('tests/fixtures/texto-largo.parquet')
  const p = await page.evaluate(async () => {
    const profile = await window.tramaTest.connect()
    const { result } = await window.tramaTest.query({ sql: 'SELECT * FROM data' })
    return {
      length: profile.rows.length,
      warnings: profile.warnings,
      nulls: profile.nulls,
      display: result.grid.rows[0][1]?.slice(-14),
      fullGrid: result.grid.rows.length,
      partial: result.grid.partial,
    }
  })
  expect(p.length).toBe(50)
  expect(p.warnings.join(' ')).toContain('truncates')
  expect(p.nulls).toEqual([0, 1, 1, 1, 1, 1, 1, 1])
  expect(p.display).toContain('… [truncated]')
  expect(p.partial).toBe(true)
  expect(p.fullGrid).toBe(50)
  const one = await q(page, 'SELECT "mensaje 0" FROM data LIMIT 1')
  expect(one.result.grid.rows[0][0]).toMatch(/🦆… \[truncated\]$/u)
  const exact = await q(page, 'SELECT left("mensaje 0",32768) FROM data LIMIT 1')
  expect(exact.result.grid.partial).toBe(false)
  expect(exact.result.grid.rows[0][0]).toMatch(/🦆$/u)
  const sql =
    'SELECT MAX(length("mensaje 0")), MAX(right("mensaje 6", 5)), COUNT(*), COUNT("mensaje 0") FROM data'
  expect(await rows(page, sql)).toEqual([['32772', '🦆 fin', '50', '49']])
})

test('Keep distinct non-ASCII column names when branching', async ({ page }) => {
  const p = await file(page, 'nombres')
  expect(p.columns.map((c) => c.name)).toEqual(['AÑO', 'año'])
  const { result, preview } = await q(
    page,
    'SELECT "aÑo" AS curso, "AñO" AS ejercicio FROM data ORDER BY 1,2',
    { mode: 'both' },
  )
  expect(result.grid.columns.map((c) => c.origin)).toEqual(['AÑO', 'año'])
  expect(result.grid.rows).toEqual([
    ['curso 1', '2011'],
    ['curso 1', '2012'],
    ['curso 2', '2012'],
  ])
  expect(preview?.grid).toEqual(result.grid)
  const filtered = await q(page, 'SELECT COUNT(*) FROM data', {
    settings: { filters: [{ column: result.grid.columns[0].origin!, op: '=', value: 'curso 1' }] },
  })
  expect(filtered.result.grid.rows).toEqual([['2']])
})
