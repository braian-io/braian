import { request } from '@playwright/test'
import { demoCredentials } from './demo'
import { storageStatePath } from './auth-path'

/**
 * One API login per Playwright process.
 * scripts/e2e.mjs drops the database before each spec file, which deletes
 * session rows, so a cookie from the previous file cannot be reused.
 * Inside one file the cookie is applied to every browser context via storageState.
 */
export default async function globalSetup() {
  const baseURL = process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000'
  const demo = demoCredentials()
  const context = await request.newContext({ baseURL })
  try {
    const response = await context.post('/v1/login', {
      data: { email: demo.email, password: demo.password },
    })
    if (!response.ok()) {
      const body = await response.text()
      throw new Error(`API login failed: HTTP ${response.status()} ${body.slice(0, 300)}`)
    }
    await context.storageState({ path: storageStatePath() })
  } finally {
    await context.dispose()
  }
}
