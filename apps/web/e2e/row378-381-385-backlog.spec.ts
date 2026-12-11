import { expect, test, type Page } from '@playwright/test'
import { slugify } from '../src/url-public'
import { demoCredentials } from './demo'
import { openSignedIn } from './session'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function chooseSwedish(page: Page) {
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Change language')
  await page.getByTestId('command-palette').locator('.hit', { hasText: 'Change language ›' }).first().click()
  await page.getByTestId('command-palette').locator('.hit', { hasText: 'Svenska' }).first().click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv')
}

test('share link opens a workspace for a signed-in user', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const stamp = Date.now().toString(36)
  const shareToken = `row378-share-${stamp}`
  const workspaceName = `Row378 share ${stamp}`
  const workspaceId = crypto.randomUUID()
  const created = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
      name: workspaceName,
      locked: false,
      share_token: shareToken,
      layout: { type: 'tabs', views: [], active: 0 },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()

  await page.goto(`/share/${shareToken}`)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('nav.tabs button.tab.active', { hasText: workspaceName })).toBeVisible()
})

test('share link prompts for sign-in then opens the workspace', async ({ page }) => {
  test.setTimeout(120_000)
  const stamp = Date.now().toString(36)
  const shareToken = `row378-login-${stamp}`
  const workspaceName = `Row378 login ${stamp}`
  const workspaceId = crypto.randomUUID()
  const created = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
      name: workspaceName,
      locked: false,
      share_token: shareToken,
      layout: { type: 'tabs', views: [], active: 0 },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()

  await page.context().clearCookies()
  await page.goto(`/share/${shareToken}`)
  await expect(page.getByTestId('share-sign-in')).toBeVisible()
  const demo = demoCredentials()
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: /sign in|logga in/i }).click()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 120_000 })
  const wsSlug = slugify(workspaceName)
  await expect(page).toHaveURL(new RegExp(`[?&]ws=${wsSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
})

test('invalid share link shows a localized error', async ({ page }) => {
  await login(page)
  await page.goto('/share/not-a-real-share-token-378')
  await expect(page.getByTestId('share-error')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('share-error')).not.toContainText('404')
})

test('workspace menu hides copy share when there is no share token', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const stamp = Date.now().toString(36)
  const workspaceName = `Row378 no share ${stamp}`
  const workspaceId = crypto.randomUUID()
  const created = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
      name: workspaceName,
      locked: false,
      layout: { type: 'tabs', views: [], active: 0 },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  await page.reload({ waitUntil: 'domcontentloaded' })
  const tab = page.locator('nav.tabs button.tab', { hasText: workspaceName })
  await expect(tab).toBeVisible({ timeout: 60_000 })
  await tab.click({ button: 'right' })
  await expect(page.getByTestId('workspace-lock')).toBeVisible()
  await expect(page.getByTestId('workspace-share')).toHaveCount(0)
})

test('catalog underscore key saves through the API', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const suffix = Date.now().toString(36)
  const key = `row381_${suffix}`
  const response = await page.request.post('/v1/catalogs', {
    data: { key, name: `Row381 ${suffix}`, type_key: 'item', editable: true },
  })
  expect(response.status(), await response.text()).toBe(202)
})

test('import preview shows Swedish import errors in sv UI', async ({ page }) => {
  await login(page)
  await chooseSwedish(page)
  await page.goto('/?importPreview=diff')
  await expect(page.getByTestId('import-preview')).toBeVisible()
  const failed = page.getByTestId('import-row-failed')
  await expect(failed).toBeVisible()
  await expect(failed).toContainText('Den objekttypen finns inte.')
})