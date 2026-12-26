import { expect, type Page } from '@playwright/test'
import { storageStatePath } from './auth-path'
import { demoCredentials } from './demo'

export function e2eStorageState(): string {
  return storageStatePath()
}

/**
 * POST /v1/login used to delete this user's saved column layouts on every UI
 * sign-in when BRAIAN_E2E=1. Specs share one session per file now, so each
 * login() still clears those rows before the app paints. Gated so a direct
 * Playwright run against demo data does not wipe layouts.
 */
async function resetSavedColumnPrefs(page: Page) {
  if (process.env.BRAIAN_E2E_SHARED_SESSION !== '1') return
  const listed = await page.request.get('/v1/workspaces')
  if (!listed.ok()) throw new Error(`workspaces: HTTP ${listed.status()}`)
  const body = (await listed.json()) as { workspaces?: Array<{ id: string }> }
  await Promise.all(
    (body.workspaces ?? []).map(async (workspace) => {
      const response = await page.request.get(`/v1/workspaces/${workspace.id}`)
      if (!response.ok()) return
      const detail = (await response.json()) as { views?: Array<{ id: string }> }
      await Promise.all(
        (detail.views ?? []).map(async (view) => {
          const deleted = await page.request.delete(
            `/v1/views/${view.id}/column-prefs?environment=default`,
          )
          if (!deleted.ok() && deleted.status() !== 404) {
            throw new Error(`column prefs delete ${view.id}: HTTP ${deleted.status()}`)
          }
        }),
      )
    }),
  )
}

async function submitLoginForm(page: Page) {
  const email = page.getByTestId('email')
  await expect(email).toBeVisible()
  const demo = demoCredentials()
  await email.fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Sign in and wait until the workspace shell is painted. */
export async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

/**
 * Open the app. With the shared session cookie this navigates, then issues
 * one pointer click so focus matches a real Sign in.
 * Pass `{ form: true }` to submit the login form (sign-out and the smoke spec).
 */
export async function openSignedIn(page: Page, options?: { form?: boolean }) {
  if (options?.form) {
    await page.context().clearCookies()
    await page.goto('/')
    await submitLoginForm(page)
    return
  }
  const cookies = await page.context().cookies()
  const signedIn = cookies.some((cookie) => cookie.name === 'braian_session' && cookie.value)
  if (signedIn) await resetSavedColumnPrefs(page)
  await page.goto('/')
  // Login and the signed-in shell are mutually exclusive. Several shell
  // landmarks are visible together, so the wait targets one of them.
  const email = page.getByTestId('email')
  const shell = page.getByTestId('user-menu')
  await expect(email.or(shell)).toBeVisible()
  if (await email.isVisible()) {
    await submitLoginForm(page)
    return
  }
  // Chrome treats focus() as :focus-visible when the shell mounts without a
  // pointer gesture. The Sign in click is that gesture. Click a real button
  // we insert, then remove it so Tab still starts at the first workspace tab.
  await page.evaluate(() => {
    const button = document.createElement('button')
    button.type = 'button'
    button.id = 'e2e-pointer-reset'
    button.textContent = 'e2e'
    button.style.cssText = 'position:fixed;left:0;top:0;width:8px;height:8px;z-index:2147483647;padding:0;border:0'
    document.body.prepend(button)
  })
  await page.locator('#e2e-pointer-reset').click()
  await page.evaluate(() => {
    document.getElementById('e2e-pointer-reset')?.remove()
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
  })
}
