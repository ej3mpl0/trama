// Rebuild the read-only first-paint results from the exact Parquet, SQL and
// runtime in this checkout. No user projects are read or written.
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
const b = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
try {
  const page = await b.newPage()
  await page.goto('http://localhost:4568/tests/harness.html')
  await page.waitForFunction(() => !!window.tramaTest)
  const seeds = {}
  for (const k of ['taxis_nyc', 'sales', 'sensors']) {
    seeds[k] = await page.evaluate((name) => window.tramaTest.snapshot(name), k)
    console.log(
      k,
      seeds[k].file.signature,
      seeds[k].cards.map((c) => c.grid.rows.length),
    )
  }
  await writeFile('src/lib/snapshots.json', JSON.stringify(seeds, null, 2) + '\n')
} finally {
  await b.close()
}
