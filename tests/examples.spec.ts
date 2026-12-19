import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Example } from '../src/model'

const source = readFileSync('docs/queries.sql', 'utf8')
const cases = source
  .split(/^-- (?=\d\d · )/m)
  .slice(1)
  .map((section) => {
    const [header, ...lines] = section.split('\n')
    const [num, file] = header.split(' · ')
    const sql = lines
      .filter((l) => !l.startsWith('--'))
      .join('\n')
      .trim()
    return { num, file: file as Example, sql }
  })
const first: Record<string, string[]> = {
  '01': ['Midtown', '69931', '16.03'],
  '02': ['17', '3677'],
  '04': ['Weekdays', '49656', '16.03'],
  '05': ['284760', '61044'],
  '06': ['Technology', '2040352.91', '1910406.06'],
  '09': ['East', '200000', '5372', '15330'],
}
for (const file of ['taxis_nyc', 'sales', 'sensors'] as const) {
  test('Run the SQL cookbook for ' + file, async ({ page }) => {
    expect(cases).toHaveLength(10)
    await page.goto('http://localhost:4568/tests/harness.html')
    await page.waitForFunction(() => !!window.tramaTest)
    await page.evaluate((key) => window.tramaTest.connect(key), file)
    for (const c of cases.filter((t) => t.file === file)) {
      const { result, preview } = await page.evaluate(
        async ({ num, sql }) =>
          window.tramaTest.query({
            sql,
            mode: 'both',
            settings: num === '03' ? { filters: [{ column: 'zone', op: '=', value: 'Chelsea' }] } : {},
          }),
        c,
      )
      const rows = result.grid.rows
      if (c.num === '08') {
        expect(result.skip).toBeTruthy()
        expect(preview).toBeUndefined()
        expect(rows).toHaveLength(5)
        expect(rows[0][2]).toBe('1')
      } else expect(preview?.sampleCount).toBe(10000)
      if (first[c.num]) expect(rows[0].slice(0, first[c.num].length), c.num).toEqual(first[c.num])
      if (c.num === '03') {
        expect(rows[17]).toEqual(['17', '3677'])
        expect(rows.reduce((sum, row) => sum + Number(row[1]), 0)).toBe(58488)
      }
      if (c.num === '04') expect(rows[1]).toEqual(['Weekend', '20275', '16.02'])
      if (c.num === '07') expect(rows[11]).toEqual(['12', '275583.33'])
      if (c.num === '09') expect(rows.reduce((n, r) => n + Number(r[2]), 0)).toBe(27133)
      if (c.num === '10') expect(rows[14]).toEqual(['14', '29.53'])
    }
  })
}

test('Service incident rates and times match the walkthrough', async ({ page }) => {
  const checks = readFileSync('docs/incident.sql', 'utf8')
    .replace(/^--.*$/gm, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  expect(checks).toHaveLength(3)
  await page.goto('http://localhost:4568/tests/harness.html')
  await page.waitForFunction(() => !!window.tramaTest)
  await page.locator('#file').setInputFiles('public/examples/requests.parquet')
  const profile = await page.evaluate(() => window.tramaTest.connect())
  expect(profile.count).toBe(34560)
  const first = [
    ['Billing', '8640', '187', '2.16'],
    ['14', '120', '33.33', '508.5'],
    ['2025-11-18 14:10:00+00', '2025-11-18 14:39:30+00', '30', '120'],
  ]
  for (const [i, sql] of checks.entries()) {
    const { result } = await page.evaluate((statement) => window.tramaTest.query({ sql: statement }), sql)
    expect(result.grid.rows[0]).toEqual(first[i])
    if (!i) expect(result.grid.rows.map((r) => r[1])).toEqual(['8640', '8640', '8640', '8640'])
    if (i === 1) expect(result.grid.rows).toHaveLength(24)
  }
})
