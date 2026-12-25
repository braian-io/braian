import { execFileSync } from 'node:child_process'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { openSignedIn } from './session'

const OTHER = {
  email: 'e2e-share-views@braian.local',
  password: demoCredentials().password,
}

function ensureOtherEditor() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required to create the second e2e user')
  const demo = demoCredentials()
  const email = demo.email.replace(/'/g, "''")
  const otherEmail = OTHER.email.replace(/'/g, "''")
  const insertSql = [
    'WITH demo AS (',
    `SELECT password_hash FROM users WHERE email = '${email}' LIMIT 1`,
    '),',
    'ins AS (',
    'INSERT INTO principals (id, kind, name)',
    "SELECT gen_random_uuid(), 'human', 'E2E Share Views'",
    `WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = '${otherEmail}')`,
    'RETURNING id',
    ')',
    'INSERT INTO users (id, principal_id, email, password_hash, role, display_name)',
    `SELECT gen_random_uuid(), ins.id, '${otherEmail}', demo.password_hash, 'editor', 'E2E Share Views'`,
    'FROM demo, ins',
    'ON CONFLICT (email) DO NOTHING',
  ].join(' ')
  const syncSql = [
    'UPDATE users u',
    "SET password_hash = demo.password_hash, role = 'editor', display_name = 'E2E Share Views'",
    `FROM (SELECT password_hash FROM users WHERE email = '${email}' LIMIT 1) demo`,
    `WHERE u.email = '${otherEmail}'`,
  ].join(' ')
  execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-c', insertSql, '-c', syncSql, url], { stdio: 'pipe' })
}

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('dock')).toBeVisible()
}

async function openOther(context: BrowserContext) {
  const loginResponse = await context.request.post('/v1/login', {
    data: { email: OTHER.email, password: OTHER.password },
  })
  expect(loginResponse.ok(), await loginResponse.text()).toBeTruthy()
  const listed = await context.request.get('/v1/workspaces')
  expect(listed.ok(), await listed.text()).toBeTruthy()
  const body = (await listed.json()) as { workspaces?: Array<{ id: string }> }
  if (!(body.workspaces ?? []).length) {
    const created = await context.request.post('/v1/workspaces', {
      data: {
        name: 'E2E Share Views',
        locked: false,
        layout: { type: 'tabs', views: [], active: 0 },
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
  }
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByTestId('user-menu')).toBeVisible()
  await expect(page.getByTestId('dock')).toBeVisible()
  return page
}

test('share a view, open it as another user, copy it, and stop sharing', async ({ page, browser }) => {
  test.setTimeout(120_000)
  ensureOtherEditor()
  await login(page)

  const productsTab = page.locator('.pane-tab', { hasText: 'Products' }).first()
  await productsTab.click({ button: 'right' })
  const menu = page.getByTestId('context-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Share view' }).click()
  await expect(menu).toHaveCount(0)

  await productsTab.click({ button: 'right' })
  await expect(page.getByTestId('context-menu').getByRole('menuitem', { name: 'Copy view link' })).toBeVisible()
  await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Copy view link' }).click()

  await productsTab.click()
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(palette).toBeVisible()
  await palette.getByTestId('palette-input').fill('Stop sharing')
  await expect(palette.getByRole('option', { name: /^Stop sharing/ }).first()).toBeVisible()
  await page.keyboard.press('Escape')

  const listed = await page.request.get('/v1/shared-views')
  expect(listed.ok(), await listed.text()).toBeTruthy()
  const body = (await listed.json()) as { views?: Array<{ id: string; title: string; share_token?: string | null }> }
  const shared = (body.views ?? []).find((view) => view.title === 'Products')
  expect(shared?.id).toBeTruthy()
  expect(shared?.share_token).toBeTruthy()

  const otherContext = await browser.newContext({
    baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
  })
  const other = await openOther(otherContext)
  await other.keyboard.press('Control+K')
  const otherPalette = other.getByTestId('command-palette')
  await expect(otherPalette).toBeVisible()
  await otherPalette.getByTestId('palette-input').fill('Products')
  const sharedRow = otherPalette
    .locator('[data-value^="view:"]')
    .filter({ hasText: 'Products' })
    .filter({ hasText: 'Demo Admin' })
    .first()
  await expect(sharedRow).toBeVisible()
  await sharedRow.click()
  const sharedTab = other.locator('.pane-tab', { hasText: 'Products' }).filter({ has: other.locator('.pane-tab-owner') }).first()
  await expect(sharedTab).toBeVisible()
  await expect(sharedTab.locator('.pane-tab-owner')).toHaveText('Demo Admin')

  await sharedTab.click({ button: 'right' })
  const otherMenu = other.getByTestId('context-menu')
  await expect(otherMenu.getByRole('menuitem', { name: 'Copy to my views' })).toBeVisible()
  await expect(otherMenu.getByRole('menuitem', { name: 'Share view' })).toHaveCount(0)
  await other.keyboard.press('Escape')
  await sharedTab.click()
  await other.keyboard.press('Control+K')
  await expect(other.getByTestId('command-palette')).toBeVisible()
  await other.getByTestId('palette-input').fill('Copy to my views')
  await expect(other.getByTestId('command-palette').getByRole('option', { name: /^Copy to my views/ }).first()).toBeVisible()
  await other.getByTestId('command-palette').getByRole('option', { name: /^Copy to my views/ }).first().click()
  await expect(other.getByTestId('dock')).toBeVisible()
  await expect(
    other.locator('.pane-tab', { hasText: 'Products' }).filter({ hasNot: other.locator('.pane-tab-owner') }).first(),
  ).toBeVisible()

  const forbidden = await other.request.post('/v1/views', {
    data: {
      id: shared!.id,
      workspace_id: (await (await other.request.get('/v1/workspaces')).json() as { workspaces: Array<{ id: string }> }).workspaces[0]?.id,
      type: 'object_table',
      title: 'Hijack',
      state: {},
    },
  })
  expect(forbidden.status()).toBe(403)

  await other.goto(`/share/view/${shared!.share_token}`)
  await expect(other.getByTestId('dock')).toBeVisible()

  await productsTab.click({ button: 'right' })
  await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Stop sharing' }).click()
  await expect(page.getByTestId('view-stop-share-dialog')).toBeVisible()
  await page.getByTestId('view-stop-share-confirm').click()
  await expect(page.getByTestId('view-stop-share-dialog')).toHaveCount(0)

  const hidden = await other.request.get(`/v1/views/${shared!.id}`)
  expect(hidden.status()).toBe(404)
  await otherContext.close()
})
