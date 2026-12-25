import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import {
  MASTER_CATALOG_ID,
  PRODUCTS_WORKSPACE_ID,
  ITEM_CATALOG_ID,
  setProductsViewCatalogOverride,
  waitForViewCatalogOverridePost,
} from './catalog-products-fixture'
import { mainTable } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

/** Open the header picker only after /v1/catalogs has returned source rows. */
async function waitForCatalogs(page: Page) {
  await expect
    .poll(async () => {
      const response = await page.evaluate(async () => {
        const res = await fetch('/v1/catalogs', { credentials: 'include' })
        if (!res.ok) return [] as { key?: string }[]
        return (await res.json()) as { key?: string }[]
      })
      return Array.isArray(response) && response.some((row) => row.key === 'item')
    }, { timeout: 30_000 })
    .toBe(true)
}

async function pickCatalog(page: Page, name: RegExp) {
  await waitForCatalogs(page)
  const selector = page.getByTestId('catalog-selector')
  await selector.click()
  const menu = page.getByTestId('catalog-selector-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name }).click()
}

async function ensureProductsViewNoOverride(page: Page) {
  await setProductsViewCatalogOverride(page, null)
}

/** Reset Products workspace catalog via API (no UI). File is named z-catalogs so
 * Playwright's alphabetical order keeps it last with workers=1 shared DB. */
async function restoreProductsMaster(page: Page) {
  await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('braian.session.catalog.')) sessionStorage.removeItem(key)
    }
  })
  const result = await page.evaluate(
    async ({ workspaceId, catalogId }) => {
      const res = await fetch(`/v1/workspaces/${workspaceId}`, { credentials: 'include' })
      if (!res.ok) return { ok: false, step: 'get', status: res.status }
      const ws = await res.json() as {
        name?: string
        locked?: boolean
        share_token?: string | null
        layout?: unknown
        catalog?: { catalogId?: string }
      }
      const post = await fetch('/v1/workspaces', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: workspaceId,
          name: ws.name ?? 'Products',
          locked: ws.locked ?? false,
          share_token: ws.share_token ?? undefined,
          layout: ws.layout ?? {},
          catalog: { catalogId },
        }),
      })
      if (!post.ok) {
        return { ok: false, step: 'post', status: post.status, body: await post.text() }
      }
      const verify = await fetch(`/v1/workspaces/${workspaceId}`, { credentials: 'include' })
      if (!verify.ok) return { ok: false, step: 'verify-get', status: verify.status }
      const after = await verify.json() as { catalog?: { catalogId?: string } }
      const got = after.catalog?.catalogId
      return { ok: got === catalogId, step: 'verify', got }
    },
    { workspaceId: PRODUCTS_WORKSPACE_ID, catalogId: MASTER_CATALOG_ID },
  )
  if (!result.ok) {
    throw new Error(`restoreProductsMaster failed: ${JSON.stringify(result)}`)
  }
}

test.afterEach(async ({ page }) => {
  try {
    await restoreProductsMaster(page)
    await ensureProductsViewNoOverride(page)
  } catch {
    // Login may have failed; nothing to restore.
  }
})

test('header catalog selector switches the workspace catalog', async ({ page }) => {
  await login(page)
  await ensureProductsViewNoOverride(page)
  await page.locator('nav.tabs').getByRole('button', { name: /Products/ }).click()
  await expect(page.getByTestId('catalog-chip')).toHaveCount(0)
  const selector = page.getByTestId('catalog-selector')
  await expect(selector).toBeVisible()
  await expect(selector).toContainText(/Product/i)
  await waitForCatalogs(page)
  await page.screenshot({ path: 'test-results/117-header-before.png' })
  await pickCatalog(page, /^Item$/)
  await expect(selector).toContainText(/Item/i)
  await page.screenshot({ path: 'test-results/117-header-after.png' })
  await expect(page.getByTestId('catalog-chip')).toHaveCount(0)
  const stored = await page.evaluate(async (workspaceId) => {
    const res = await fetch(`/v1/workspaces/${workspaceId}`, { credentials: 'include' })
    if (!res.ok) return null
    const ws = await res.json() as { catalog?: { catalogId?: string } }
    return ws.catalog?.catalogId ?? null
  }, PRODUCTS_WORKSPACE_ID)
  expect(stored).toBe(MASTER_CATALOG_ID)
})

test('header catalog picker closes on Escape and returns focus', async ({ page }) => {
  await login(page)
  await waitForCatalogs(page)
  const selector = page.getByTestId('catalog-selector')
  await selector.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('catalog-selector-menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('catalog-selector-menu')).toHaveCount(0)
  await expect(selector).toBeFocused()
})

test('Ctrl+K Switch catalog opens straight into the catalog list', async ({ page }) => {
  await login(page)
  await ensureProductsViewNoOverride(page)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await page.locator('nav.tabs').getByRole('button', { name: /Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  const label = page.locator('.pane.focused').getByTestId('view-source-label')
  await expect(label).toHaveText('All Products · Food')
  await waitForCatalogs(page)
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(page.getByTestId('palette-input')).toBeVisible()
  await page.getByTestId('palette-input').fill('Switch catalog')
  await expect(palette.getByRole('option', { name: /^Switch catalog/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('.crumb')).toContainText(/Switch catalog/i)
  await expect(palette.getByRole('option', { name: /^Item\b/ })).toBeVisible()
  await page.screenshot({ path: 'test-results/117-palette-switch-catalog.png' })
  await expect(palette.getByRole('option', { name: /On selected object/i })).toHaveCount(0)
  const viewSave = waitForViewCatalogOverridePost(page, ITEM_CATALOG_ID)
  await palette.getByRole('option', { name: /^Item\b/ }).click()
  await viewSave
  await expect(label).toContainText('All Products · Food · Item')
  await expect(page.getByTestId('catalog-selector')).toContainText(/Product/i)
})

test('pane-source differs label; override survives a global switch', async ({ page }) => {
  await login(page)
  await setProductsViewCatalogOverride(page, ITEM_CATALOG_ID)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await waitForCatalogs(page)
  await page.locator('nav.tabs').getByRole('button', { name: /Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  const label = page.locator('.pane.focused').getByTestId('view-source-label')
  await expect(label).toContainText('All Products · Food · Item')
  await expect(page.getByTestId('catalog-selector')).toContainText(/Product/i)

  await pickCatalog(page, /^Item$/)
  await expect(page.getByTestId('catalog-selector')).toContainText(/^Item/)
  await expect(label).toHaveText('All Products · Food')

  await pickCatalog(page, /^Product$/)
  await expect(page.getByTestId('catalog-selector')).toContainText(/Product/i)
  await expect(label).toContainText('All Products · Food · Item')
  await page.screenshot({ path: 'test-results/117-pane-source-differs.png' })
  await expect(page.getByTestId('catalog-chip')).toHaveCount(0)

  const stored = await page.evaluate(async () => {
    const res = await fetch('/v1/workspaces/018f2000-0000-7000-8000-000000000003', { credentials: 'include' })
    if (!res.ok) return { ok: false, status: res.status }
    const ws = await res.json() as {
      catalog?: { catalogId?: string }
      views?: { id?: string; state?: { catalogOverride?: { catalogId?: string } } }[]
    }
    const view = (ws.views ?? []).find((row) => row.id === '018f2000-0000-7000-8000-000000000302')
    return {
      ok: true,
      workspaceCatalog: ws.catalog?.catalogId ?? null,
      override: view?.state?.catalogOverride?.catalogId ?? null,
    }
  })
  expect(stored).toEqual({
    ok: true,
    workspaceCatalog: '018f1000-0000-7000-8000-000000000001',
    override: '018f1000-0000-7000-8000-00000000c011',
  })
})

test('catalogs workspace lists Product, Item and Supplier', async ({ page }) => {
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: 'Catalogs' }).click()
  const catalogsTable = page.getByTestId('catalogs-table-chrome')
  await expect(catalogsTable).toBeVisible()
  await expect(catalogsTable.locator('[data-testid="catalog-row"][data-key="product"]')).toContainText('Product')
  await expect(catalogsTable.locator('[data-testid="catalog-row"][data-key="item"]')).toContainText('Item')
  await expect(catalogsTable.locator('[data-testid="catalog-row"][data-key="supplier"]')).toContainText('Supplier')
  await expect(catalogsTable.locator('[data-key="sap"]')).toHaveCount(0)
  await expect(catalogsTable.locator('[data-key="supplier-nordic"]')).toHaveCount(0)
  await expect(catalogsTable.locator('[data-key="supplier-alpine"]')).toHaveCount(0)
})
