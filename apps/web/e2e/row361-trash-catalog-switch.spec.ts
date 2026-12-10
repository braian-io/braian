import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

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
  await expect(selector).toContainText(name)
}

test('Trash refetches when the workspace catalog changes', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-7)
  const productNumber = `R361-P-${stamp}`
  await login(page)

  const created = await page.request.post('/v1/catalogs/product/objects', {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: productNumber, name: { en: productNumber }, status: 'draft' },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { id } = (await created.json()) as { id: string }
  const deleted = await page.request.delete(`/v1/objects/${id}`)
  expect(deleted.ok(), await deleted.text()).toBeTruthy()

  try {
    await page.getByTestId('user-menu').click()
    await page.getByTestId('user-menu-trash').click()
    const trash = page.getByTestId('trash-table-chrome')
    await expect(trash).toBeVisible()
    await trash.getByTestId('quick-filter').fill(productNumber)
    await expect(trash.locator('[data-testid="trash-row"]').filter({ hasText: productNumber })).toHaveCount(1, { timeout: 60_000 })

    await pickCatalog(page, /^Item$/)
    await expect(trash.locator('[data-testid="trash-row"]').filter({ hasText: productNumber })).toHaveCount(0, { timeout: 60_000 })
  } finally {
    await page.request.post(`/v1/trash/object/${id}/purge`).catch(() => undefined)
  }
})