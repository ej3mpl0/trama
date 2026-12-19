import { test, expect, type Page, type Locator, type Route } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { hitsUrl, MiB } from '../src/lib/ranges'
const btn = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const field = (p: Page) => p.getByLabel('Parquet URL', { exact: true })
const remote = 'https://files.trama.invalid/data/taxis.parquet'
const origin = 'https://files.trama.invalid'
const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Range, ETag' }
async function start(p: Page) {
  await p.goto('/')
  await expect(p.locator('.data-card[data-state=complete]')).toHaveCount(3, { timeout: 35000 })
}
async function paste(p: Page, link: string) {
  // Firefox discards clipboardData passed to synthetic ClipboardEvents.
  await p.evaluate((value) => {
    const control = document.createElement('textarea')
    control.id = 'copy-link-fixture'
    control.value = value
    document.body.append(control)
    control.focus()
    control.select()
  }, link)
  await p.keyboard.press('Control+c')
  await p.locator('#copy-link-fixture').evaluate((el) => el.remove())
  await p.keyboard.press('Control+v')
}
async function exportDoc(p: Page) {
  const [d] = await Promise.all([p.waitForEvent('download'), btn(p, 'Export project JSON').click()])
  return readFile(await d.path(), 'utf8')
}
async function ask(p: Page, sql: string) {
  await btn(p, 'New query').click()
  const input = p.locator('.cm-content')
  await input.click()
  await p.keyboard.press('Control+a')
  await p.keyboard.insertText(sql)
  await btn(p.locator('.editor-foot'), 'Run').click()
  await expect(p.locator('.editor')).toHaveCount(0)
  return p.locator('.data-card').last()
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }))
})
test('Paste Markdown, correct an invalid URL and load a local link without losing work', async ({ page }) => {
  await start(page)
  const input = page.locator('.search input').first()
  await input.evaluate((el, url) => {
    const data = new DataTransfer()
    data.setData('text/plain', url)
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: data }))
  }, remote)
  await expect(field(page)).toHaveCount(0)
  const address = new URL('/examples/taxis_nyc.parquet', page.url()).href
  await paste(page, '[Taxis](' + address + ')')
  await expect(field(page)).toHaveValue(address)
  await field(page).fill('file:///ejemplo.parquet')
  await btn(page, 'Open URL').click()
  await expect(page.getByRole('alert')).toContainText('HTTPS')
  await field(page).fill(new URL('/index.html', page.url()).href)
  await field(page).press('Enter')
  await expect(page.getByRole('alert')).toContainText('valid Parquet')
  await page.keyboard.press('Escape')
  await expect(page.locator('.data-card[data-state=complete]')).toHaveCount(3)
  await btn(page, 'Open from URL').click()
  await field(page).fill(address)
  await field(page).press('Enter')
  await expect(page.locator('.preview-modal')).toContainText('284,760 rows', { timeout: 26000 })
  await expect(page.locator('.remote-reading')).toContainText('File in memory')
  await btn(page, 'Go to table').click()
  await expect(page.getByRole('article', { name: 'Data preview' })).toContainText('284,760')
})
test('Signed URLs stay out of project files and do not reopen automatically', async ({ page, context }) => {
  let reads = 0
  const body = await readFile('public/examples/sales.parquet')
  const url = origin + '/secreto/sales.parquet?firma=privada&expira=123'
  await context.route(origin + '/**', async (route) => {
    reads++
    expect(route.request().headers().cookie).toBeUndefined()
    expect(route.request().headers().referer).toBeUndefined()
    await route.fulfill({ status: 200, body, headers: cors })
  })
  await page.goto('/#parquet=' + encodeURIComponent(url))
  await expect(field(page)).toHaveValue(url, { timeout: 25000 })
  expect(reads).toBe(0)
  expect(page.url()).not.toContain('firma')
  await field(page).press('Enter')
  await expect(page.locator('.preview-modal')).toContainText('28,912 rows', { timeout: 25000 })
  await expect(page.locator('.preview-modal')).not.toContainText('Copy Trama link')
  await btn(page, 'Go to table').click()
  const json = await exportDoc(page)
  expect(json).not.toMatch(/firma|privada|secreto|expira/)
  expect(JSON.parse(json).source.remote).toMatchObject({ host: 'files.trama.invalid', mode: 'memory' })
  await page.reload()
  await expect(btn(page, 'Reconnect').first()).toBeVisible()
  expect(reads).toBe(1)
  await btn(page, 'Reconnect').first().click()
  await expect(field(page)).toHaveValue('')
})
test('Retry an HTTP failure and cancel without losing the current project', async ({ page, context }) => {
  await start(page)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await context.route(origin + '/**', async (route) => {
    if (route.request().url().includes('slow')) await gate
    await route.fulfill({ status: 403, headers: cors }).catch(() => {})
  })
  await btn(page, 'Open from URL').click()
  await field(page).fill(remote)
  await btn(page, 'Open URL').click()
  await expect(page.getByRole('alert')).toContainText('expired')
  await field(page).fill(remote + '?slow')
  await field(page).press('Enter')
  await btn(page.locator('.opening'), 'Cancel').click()
  release()
  await expect(page.locator('.data-card[data-state=complete]')).toHaveCount(3)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await btn(page, 'Preview').click()
  await expect(page.locator('.preview-modal')).toContainText('taxis_nyc.parquet')
})

// Insert a sparse gap before a real Parquet footer. Data and column offsets
// remain unchanged. This exercises >32-bit addresses with no huge test files.
async function fixture() {
  const parquet = await readFile('public/examples/taxis_nyc.parquet')
  const size = 14779976446
  const metadata = parquet.readUInt32LE(parquet.length - 8) + 8
  const body = parquet.subarray(0, -metadata)
  const tail = parquet.subarray(-metadata)
  const spans: [number, number][] = []
  let tag = '"taxis"'
  async function serve(route: Route) {
    const req = route.request()
    const headers = { ...cors, 'content-type': 'application/vnd.apache.parquet', etag: tag }
    if (req.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          ...cors,
          'access-control-allow-headers': 'Range',
          'access-control-allow-methods': 'GET,HEAD',
        },
      })
    const [, lo, hi] = /^bytes=(\d+)-(\d+)$/.exec(req.headers().range ?? '')!
    const start = Number(lo),
      end = Number(hi)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeLessThan(size)
    expect(end - start).toBeLessThan(4 * MiB)
    spans.push([start, end])
    const result = Buffer.alloc(end - start + 1)
    if (start < body.length) body.copy(result, 0, start, Math.min(end + 1, body.length))
    if (end >= size - metadata)
      tail.copy(result, Math.max(size - metadata - start, 0), Math.max(start - (size - metadata), 0))
    await route.fulfill({
      status: 206,
      headers: { ...headers, 'content-range': 'bytes ' + start + '-' + end + '/' + size },
      body: result,
    })
  }
  return {
    serve,
    spans,
    change: () => {
      tag = '"replaced"'
    },
  }
}
test('Read a remote file above 4 GiB within the transfer budget', async ({ page, context }) => {
  const { serve, spans } = await fixture()
  await context.route(origin + '/**', serve)
  await start(page)
  await paste(page, remote)
  await field(page).press('Enter')
  const modal = page.locator('.preview-modal')
  await expect(modal).toContainText('284,760 rows · 9 columns · 14.78 GB', { timeout: 26000 })
  await expect(modal).toContainText('8 of 9 columns')
  await btn(page, 'Schema and nulls').click()
  await expect(modal).toContainText('Unread')
  await expect(modal).toContainText('payment')
  await btn(page, 'Go to table').click()
  expect(spans.some(([, end]) => end === 14779976445)).toBe(true)
  expect(spans.reduce((sum, [a, b]) => sum + b - a + 1, 0)).toBeLessThan(MiB)
  const original = spans.length
  const count = await ask(page, 'SELECT count(*) AS rows FROM data')
  await expect(count).toHaveAttribute('data-state', 'complete')
  await expect(count).toContainText('284,760')
  expect(spans.length).toBe(original)
  const active = await ask(page, 'SELECT payment FROM data LIMIT 5')
  await expect(active).toHaveAttribute('data-state', 'complete')
  expect(spans.length).toBeGreaterThan(original)
  const next = spans.length
  const again = await ask(page, 'SELECT payment FROM data LIMIT 3')
  await expect(again).toHaveAttribute('data-state', 'complete')
  expect(spans.length).toBe(next)
  const json = JSON.parse(await exportDoc(page))
  expect(json.source.size).toBe(14779976446)
  expect(json.cards[0].sql).not.toContain('payment')
  expect(json.cards[0].settings.sample.enabled).toBe(false)
  expect(json.cards[1].settings.network).toBe(256)
  expect(json.source.remote.mode).toBe('ranges')
})
test('Stop reading when the remote version changes', async ({ page, context }) => {
  const { serve, change } = await fixture()
  await context.route(origin + '/**', serve)
  await start(page)
  await paste(page, remote)
  await field(page).press('Enter')
  await btn(page, 'Go to table').click({ timeout: 26000 })
  change()
  const result = await ask(page, 'SELECT payment FROM data LIMIT 1')
  await expect(result).toHaveAttribute('data-state', 'error')
  await expect(result).toContainText('has changed')
})
test('Reject alternate upstreams and arbitrary large ranges', async ({ request }) => {
  const base = '/api/clickhouse?file=hits_compatible/hits.parquet'
  for (const [suffix, code] of [
    ['', 416],
    ['&r=0-9400000', 416],
    ['&r=8-5', 416],
    ['&url=https://example.com', 400],
    ['&r=1-4&url=https://example.com', 400],
  ] as const) {
    const response = await request.get(base + suffix)
    expect(response.status()).toBe(code)
  }
  expect((await request.post(base)).status()).toBe(405)
  expect(
    (await request.get(base, { headers: { Range: 'bytes=0-5', 'Sec-Fetch-Site': 'cross-site' } })).status(),
  ).toBe(403)
  expect(
    (await request.get('/api/clickhouse?file=archive.txt', { headers: { Range: 'bytes=0-5' } })).status(),
  ).toBe(404)
})
test('Query the live ClickHouse Hits dataset', async ({ page }) => {
  test.skip(process.env.TRAMA_HITS !== '1', 'Optional live integration test.')
  test.setTimeout(180000)
  let bytes = 0,
    calls = 0
  page.on('request', (req) => {
    if (req.url().includes('/api/clickhouse?file=')) {
      calls++
      const ranges = new URL(req.url()).searchParams.get('batch') ?? req.headers().range.slice(6)
      for (const interval of ranges.split(',')) {
        const [a, b] = interval.split('-').map(Number)
        bytes += b - a + 1
      }
    }
  })
  await start(page)
  await paste(page, hitsUrl)
  await field(page).press('Enter')
  await expect(page.locator('.preview-modal')).toContainText('99,997,497 rows · 105 columns', {
    timeout: 60000,
  })
  expect(bytes).toBeLessThan(6 * MiB)
  await btn(page, 'Example SQL').click()
  await btn(page.locator('.editor-foot'), 'Run').click()
  const result = page.getByRole('article', { name: 'Traffic by device' })
  await expect(result).toHaveAttribute('data-state', 'complete', { timeout: 100000 })
  await expect(result).toContainText('89,825,073')
  await expect(result).toContainText('10,172,424')
  expect(calls).toBeLessThan(40)
  expect(bytes).toBeLessThan(12 * MiB)
})
