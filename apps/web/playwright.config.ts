import { defineConfig } from '@playwright/test'
import { storageStatePath } from './e2e/auth-path'

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // scripts/e2e.mjs owns parallelism: one database, API and Vite per process,
  // and CI spreads spec files across shards. Raising workers here would share
  // that process's database across browsers.
  workers: 1,
  use: {
    baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
    // globalSetup logs in once per process. The database is dropped between
    // spec files, so the cookie is recreated after each reseed.
    storageState: storageStatePath(),
    viewport: { width: 1440, height: 900 },
    locale: 'sv-SE',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
