// Exercise the actual disconnected HTML file in a fresh Firefox profile.
import { firefox, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const file = resolve(process.argv[2] ?? 'dist/offline/Trama.html')
const browser = await firefox.launch({ headless: true })
try {
  const context = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    locale: 'en-US',
    reducedMotion: 'reduce',
    offline: true,
  })
  const page = await context.newPage()
  const requests = [],
    errors = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 500)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 500))
  })
  page.setDefaultTimeout(18000)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const complete = page.locator('.data-card[data-state="complete"]')
  await page.goto(pathToFileURL(file).href)
  await expect(complete).toHaveCount(3, { timeout: 40000 })
  await expect(page.locator('.kind-table')).toContainText('69,931')
  await button('Preview').click()
  await button('File', page.locator('.preview-modal')).click()
  await button('Compute full hash').click()
  await expect(page.locator('.preview-modal dd code')).toHaveCount(2, { timeout: 15000 })
  await page.keyboard.press('Escape')
  await page.locator('.kind-bar .plot rect').nth(1).click()
  await expect(page.getByLabel('Value 1', { exact: true })).toHaveValue('Chelsea')
  await button('Query', page.locator('.editor-tabs')).click()
  await page.getByLabel('Card title').fill('Offline validation')
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('SELECT COUNT(*) AS trips FROM data')
  await button('Check SQL').click()
  await expect(page.locator('.check-report')).toContainText('Valid SQL')
  await button('View', page.locator('.editor-tabs')).click()
  await button('Table', page.locator('.editor')).click()
  await button('Run', page.locator('.editor-foot')).click()
  await expect(complete).toHaveCount(4, { timeout: 18000 })
  const branch = page.getByRole('article', { name: 'Offline validation' })
  await expect(branch).toContainText('58,488')
  await branch.locator('.state-badge').click()
  await page.locator('.pop .menu-item').filter({ hasText: 'Sample' }).click()
  await expect(branch.locator('.grid-cell').last()).toHaveText('10,000')
  await expect(branch).toContainText('seed 42')
  const [download] = await Promise.all([page.waitForEvent('download'), button('Export project JSON').click()])
  const path = await download.path()
  const doc = JSON.parse(await readFile(path, 'utf8'))
  expect(doc.cards).toHaveLength(5)
  expect(doc.links).toHaveLength(4)
  expect(doc.source.fileKey).toBeUndefined()
  expect(doc.source.sha256).toMatch(/^[a-f0-9]{64}$/)
  expect(doc.source.columns).toHaveLength(9)
  const picker = page.waitForEvent('filechooser')
  await button('Open Parquet').click()
  await (await picker).setFiles(resolve('tests/fixtures/tipos.parquet'))
  await expect(page.locator('.preview-modal')).toContainText('123456789012345.123400', { timeout: 20000 })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Project menu$/ }).click()
  const open = page.waitForEvent('filechooser')
  await button('Open project JSON').click()
  await (
    await open
  ).setFiles({
    name: 'prueba.trama.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await expect(complete).toHaveCount(4, { timeout: 20000 })
  await expect(branch).toContainText('58,488')
  await button('Reader').click()
  await page.locator('.kind-bar .plot rect').nth(1).click()
  await button('Hour of pickup').click()
  await expect(page.locator('.cm-content')).toContainText('COUNT(*)')
  await button('Run', page.locator('.editor-foot')).click()
  await expect(complete).toHaveCount(5)
  await button('Compare branches', page.getByRole('article', { name: 'Chelsea by hour' })).click()
  await expect(page.locator('.contrast-modal .cross-label')).toContainText('1,574 more in Midtown')
  await button('Back', page.locator('.contrast-modal')).click()
  await button('Canvas').click()
  await button('Examples').click()
  await page.locator('.example.sensors .example-title').click()
  await expect(page.locator('.file-meta')).toContainText('sensors.parquet', { timeout: 25000 })
  await expect(complete).toHaveCount(3, { timeout: 20000 })
  await expect(page.locator('.kind-table')).toContainText('15,330')
  await button('Examples').click()
  await page.locator('.example.requests .example-title').click()
  const inspector = page.locator('.preview-modal')
  await expect(inspector).toContainText('34,560 rows', { timeout: 25000 })
  await inspector.getByRole('button', { name: 'Filter by http_status · 503', exact: true }).first().click()
  await button('Another column', page.locator('.editor')).click()
  await button('service', page.locator('.pop')).click()
  await button('Run', page.locator('.editor-foot')).click()
  await expect(complete).toHaveCount(2)
  await expect(page.locator('.kind-bar .bar-figure').first()).toHaveText('187')
  expect(errors).toEqual([])
  expect(requests).toEqual([])
  console.log(
    'Firefox ' +
      browser.version() +
      ' · Offline app passed the import, SQL, sampling, branching, restore, reading and comparison checks with zero HTTP requests.',
  )
} finally {
  await browser.close()
}
