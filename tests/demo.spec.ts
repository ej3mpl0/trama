import { expect, test } from '@playwright/test'

test('Play the demo, seek into the comparison and read the English captions', async ({ page }) => {
  await page.goto('/demo.html')
  const film = page.locator('video')
  await page.getByRole('button', { name: 'Play demo' }).click()
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.1)
  await film.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 27.5
    v.textTracks[0].mode = 'showing'
  })
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2)
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.seeking)).toBe(false)
  await expect
    .poll(() => film.evaluate((v: HTMLVideoElement) => (v.textTracks[0].activeCues?.[0] as VTTCue)?.text))
    .toContain('Chelsea peaks')
  const metadata = await film.evaluate((v: HTMLVideoElement) => [
    v.videoWidth,
    v.videoHeight,
    Math.round(v.duration),
  ])
  expect(metadata).toEqual([1440, 1080, 36])
  await expect(page.locator('.fallback')).toBeHidden()
  await page.getByText('Read the transcript', { exact: true }).click()
  await expect(page.locator('details')).toContainText('5,676')
})

test('Keep the player and downloads usable on small screens with WebM alone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 })
  await page.route('**/media/trama.mp4', (route) => route.abort())
  await page.goto('/demo.html')
  await page.getByRole('button', { name: 'Play demo' }).click()
  const film = page.locator('video')
  await expect.poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.1)
  expect(await film.evaluate((v: HTMLVideoElement) => v.currentSrc)).toContain('trama.webm')
  await expect(page.locator('.fallback')).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  for (const label of ['Download MP4', 'WebM', 'Captions'])
    await expect(page.getByRole('link', { name: label })).toBeVisible()
})

test('Serve each video as seekable byte ranges with the right media type', async ({ request }) => {
  for (const ext of ['mp4', 'webm']) {
    const response = await request.get('/media/trama.' + ext, { headers: { range: 'bytes=1000-1109' } })
    expect(response.status()).toBe(206)
    expect(response.headers()['content-range']).toMatch(/^bytes 1000-1109\/[0-9]+$/)
    expect(response.headers()['content-type']).toContain('video/' + ext)
    expect((await response.body()).byteLength).toBe(110)
  }
})
