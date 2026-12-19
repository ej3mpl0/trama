import { test, expect } from '@playwright/test'
import type { Project } from '../src/model'

test('Restore a file permission and detect atomic changes after JSON export', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'This file permission flow requires Chromium.')
  // Both handles belong to the temporary test profile, never to the host filesystem.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      value: async () => [await (await navigator.storage.getDirectory()).getFileHandle('local.parquet')],
    })
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: async () =>
        (await navigator.storage.getDirectory()).getFileHandle('saved.trama.json', { create: true }),
    })
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const ready = page.locator('.data-card[data-state="complete"]')
  const put = async (name: string) => {
    await page.evaluate(async (src) => {
      const root = await navigator.storage.getDirectory()
      const h = await root.getFileHandle('local.parquet', { create: true })
      const writable = await h.createWritable()
      const content = await (await fetch('/examples/' + src + '.parquet')).blob()
      await writable.write(content)
      await writable.close()
    }, name)
  }
  const exported = () =>
    page.evaluate(async (): Promise<Project> => {
      const root = await navigator.storage.getDirectory()
      const handle = await root.getFileHandle('saved.trama.json')
      const text = await (await handle.getFile()).text()
      return JSON.parse(text)
    })
  await page.goto('/')
  await expect(ready).toHaveCount(3, { timeout: 30000 })
  await put('sales')
  await button('Open Parquet').click()
  await expect(page.locator('.preview-modal')).toContainText('local.parquet')
  await page.keyboard.press('Escape')
  await expect(ready).toHaveCount(1)
  await button('Export project JSON').click()
  await expect(page.locator('.toast')).toContainText('Project saved')
  const d = await exported()
  expect(d.source?.name).toBe('local.parquet')
  expect(d.source?.count).toBe(28912)
  expect(d.source?.fileKey).toBeUndefined()
  expect(Object.keys(d)).not.toContain('runs')
  await expect(page.locator('.save-status')).toHaveText('Saved')
  await page.reload()
  await expect(ready).toHaveCount(1, { timeout: 24000 })
  await expect(page.locator('.file-meta')).toContainText('local.parquet')
  await put('sensors')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.warning-banner')).toContainText('file changed')
  await expect(page.locator('.data-card')).toHaveAttribute('data-state', 'stale')
  await expect(page.locator('.grid-cell')).toHaveCount(0)
  await button('Reconnect').last().click()
  await expect(page.locator('.modal')).toContainText('The source has changed')
  await expect(page.locator('.modal')).toContainText('schema')
  await button('Use and refresh').click()
  await expect(ready).toHaveCount(1)
  await expect(page.locator('.file-meta')).toContainText('1,000,000')
  await button('Export project JSON').click()
  await expect(page.locator('.toast')).toContainText('Project saved')
  const replacement = await exported()
  expect(replacement.id).toBe(d.id)
  expect(replacement.source?.count).toBe(1000000)
  expect(replacement.source?.signature).not.toEqual(d.source?.signature)
  expect(replacement.source?.fileKey).toBeUndefined()
  await page.evaluate(async () => {
    await (await navigator.storage.getDirectory()).removeEntry('local.parquet')
    window.dispatchEvent(new Event('focus'))
  })
  await expect(page.locator('.warning-banner')).toContainText('no longer available')
  await expect(page.locator('.data-card')).toHaveAttribute('data-state', 'stale')
  expect(errors).toEqual([])
})
