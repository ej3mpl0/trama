import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const runner = process.env.TRAMA_BROWSER ?? 'chromium'
const chromium =
  process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const dev = 'http://localhost:4568',
  base = process.env.TRAMA_URL ?? 'http://127.0.0.1:4570'
const servers = [
  {
    command: 'npm run dev -- --strictPort --port 4568',
    url: dev,
    reuseExistingServer: true,
    timeout: 100000,
  },
]
if (!process.env.TRAMA_URL)
  servers.push({
    command: 'npm run serve -- --port=4570',
    url: base,
    reuseExistingServer: true,
    timeout: 60000,
  })
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: 70000,
  expect: { timeout: 12000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: base,
    browserName: runner as 'chromium' | 'firefox' | 'webkit',
    launchOptions: runner === 'chromium' ? { executablePath: chromium } : undefined,
    actionTimeout: 8500,
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    contextOptions: { reducedMotion: 'reduce' },
  },
  webServer: servers,
})
