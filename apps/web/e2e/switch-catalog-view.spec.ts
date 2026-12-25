import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import {
  MASTER_CATALOG_ID,
  PRODUCTS_VIEW_ID,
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

async function focusProductsTable(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  await expect(page.locator('.pane.focused')).toBeVisible()
}

test.afterEach(async ({ page }) => {
  try {
    await setProductsViewCatalogOverride(page, null)
  } catch {
    // Login may have failed; nothing to restore.
  }
})

test('Ctrl+K Switch catalog sets the focused view catalog', async ({ page }) => {
  await login(page)
  await setProductsViewCatalogOverride(page, null)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await focusProductsTable(page)

  const label = page.locator('.pane.focused').getByTestId('view-source-label')
  const selector = page.getByTestId('catalog-selector')
  await expect(label).toHaveText('All Products · Food')
  await expect(selector).toContainText(/Product/i)
  await waitForCatalogs(page)

  const viewSave = waitForViewCatalogOverridePost(page, ITEM_CATALOG_ID)
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(page.getByTestId('palette-input')).toBeVisible()
  await page.getByTestId('palette-input').fill('Switch catalog')
  await expect(palette.getByRole('option', { name: /^Switch catalog/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(palette.getByRole('option', { name: /^Item\b/ })).toBeVisible()
  await palette.getByRole('option', { name: /^Item\b/ }).click()
  await viewSave

  await expect(label).toContainText('All Products · Food · Item')
  await expect(selector).toContainText(/Product/i)
  await page.screenshot({ path: 'test-results/117-switch-catalog-view.png' })

  const stored = await page.evaluate(async ({ workspaceId, viewId }) => {
    const res = await fetch(`/v1/workspaces/${workspaceId}`, { credentials: 'include' })
    if (!res.ok) return { ok: false, status: res.status }
    const ws = await res.json() as {
      catalog?: { catalogId?: string }
      views?: { id?: string; state?: { catalogOverride?: { catalogId?: string } } }[]
    }
    const view = (ws.views ?? []).find((row) => row.id === viewId)
    return {
      ok: true,
      workspaceCatalog: ws.catalog?.catalogId ?? null,
      override: view?.state?.catalogOverride?.catalogId ?? null,
    }
  }, { workspaceId: PRODUCTS_WORKSPACE_ID, viewId: PRODUCTS_VIEW_ID })

  expect(stored).toEqual({
    ok: true,
    workspaceCatalog: MASTER_CATALOG_ID,
    override: ITEM_CATALOG_ID,
  })
})

test('Switch catalog to Item keeps Product tree counts and searches without stale fields', async ({ page }) => {
  const failures: string[] = []
  page.on('response', (response) => {
    const status = response.status()
    if (status >= 400) failures.push(`${status} ${response.request().method()} ${response.url()}`)
  })

  await login(page)
  await setProductsViewCatalogOverride(page, null)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await focusProductsTable(page)
  await waitForCatalogs(page)

  const tree = page.getByTestId('structure-tree')
  await expect(tree).toBeVisible()
  const milk = tree.getByRole('treeitem', { name: /Milk/ })
  await expect(milk).toBeVisible()
  const milkBefore = (await milk.innerText()).replace(/\s+/g, ' ').trim()

  const brandCol = mainTable(page).locator('.head [data-testid="col-brand"]').first()
  if ((await brandCol.count()) === 0) {
    await page.keyboard.press('Control+K')
    await expect(page.getByTestId('command-palette')).toBeVisible()
    await page.getByTestId('palette-input').fill('Select fields')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('fields-mode')).toBeVisible()
    await page.getByTestId('fields-mode-input').fill('Brand')
    const brandRow = page.getByTestId('fields-row-brand')
    await expect(brandRow).toBeVisible()
    const brandCheck = page.getByTestId('fields-check-brand')
    if ((await brandCheck.getAttribute('aria-checked')) !== 'true') await brandRow.click()
    await page.keyboard.press('Escape')
  }
  await expect(brandCol).toBeVisible()
  await brandCol.locator('button.column-header-btn').click()
  await expect(brandCol).toHaveAttribute('aria-sort', 'ascending')
  await expect(mainTable(page).getByTestId('object-row').first()).toBeVisible()

  const itemSearch = page.waitForResponse((response) =>
    response.request().method() === 'GET'
    && response.url().includes('/v1/catalogs/item/search'),
  )
  const viewSave = waitForViewCatalogOverridePost(page, ITEM_CATALOG_ID)
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(page.getByTestId('palette-input')).toBeVisible()
  await page.getByTestId('palette-input').fill('Switch catalog')
  await expect(palette.getByRole('option', { name: /^Switch catalog/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(palette.getByRole('option', { name: /^Item\b/ })).toBeVisible()
  await palette.getByRole('option', { name: /^Item\b/ }).click()
  await viewSave

  const search = await itemSearch
  expect(search.status(), await search.text()).toBe(200)
  await expect(page.getByTestId('catalog-selector')).toContainText(/Product/i)
  await expect(mainTable(page).getByTestId('object-row').first()).toBeVisible()
  await expect(milk).toHaveText(new RegExp(milkBefore.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  expect(failures.filter((line) => /\/v1\/catalogs\/item\//.test(line)), failures.join('\n')).toEqual([])
})
