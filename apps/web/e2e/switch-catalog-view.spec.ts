import { expect, test } from '@playwright/test'
import { login } from './session'
import {
  MASTER_CATALOG_ID,
  PRODUCTS_VIEW_ID,
  PRODUCTS_WORKSPACE_ID,
  ITEM_CATALOG_ID,
  setProductsViewCatalogOverride,
} from './catalog-products-fixture'
import { focusProductsTable, waitForCatalogs } from './ui'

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

  const workspaceSave = page.waitForResponse(
    (response) => {
      if (response.request().method() !== 'POST' || !response.url().includes('/v1/workspaces') || !response.ok()) {
        return false
      }
      const body = response.request().postDataJSON() as { catalog?: { catalogId?: string } } | null
      return body?.catalog?.catalogId === ITEM_CATALOG_ID
    },
    { timeout: 30_000 },
  )
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(page.getByTestId('palette-input')).toBeVisible()
  await page.getByTestId('palette-input').fill('Switch catalog')
  await expect(palette.getByRole('option', { name: /^Switch catalog/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(palette.getByRole('option', { name: /^Item\b/ })).toBeVisible()
  await palette.getByRole('option', { name: /^Item\b/ }).click()
  await workspaceSave

  await expect(label).toHaveText('All Products · Food')
  await expect(selector).toContainText(/Item/i)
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
    workspaceCatalog: ITEM_CATALOG_ID,
    override: null,
  })
})