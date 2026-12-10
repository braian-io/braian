import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, waitDetailReady } from './ui'

function urlParam(page: Page, name: string) {
  return new URL(page.url()).searchParams.get(name)
}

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

test('leaving Trash updates the URL view to Products', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)

  await page.getByTestId('user-menu').click()
  await page.getByTestId('user-menu-trash').click()
  await expect(page.getByTestId('trash-table-chrome')).toBeVisible()
  await expect.poll(() => urlParam(page, 'view')).toBe('trash')

  await page.locator('.pane-tab', { hasText: /^Products$/ }).first().click()
  await expect(page.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => urlParam(page, 'view')).toBe('products')
  await expect.poll(() => urlParam(page, 'view')).not.toBe('trash')
})

test('opening a linked peer switches the workspace catalog in the header and URL', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-6)
  const productNumber = `R361-L-${stamp}`
  const articleNumber = `R361-A-${stamp}`
  await login(page)

  const product = await page.request.post('/v1/catalogs/product/objects', {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: productNumber, name: { en: productNumber }, status: 'draft' },
    },
  })
  expect(product.ok(), await product.text()).toBeTruthy()
  const productId = ((await product.json()) as { id: string }).id

  const article = await page.request.post('/v1/catalogs/item/objects', {
    data: {
      type: 'article',
      groups: { food: 'bread' },
      values: { number: articleNumber, name: { en: articleNumber }, status: 'draft' },
    },
  })
  expect(article.ok(), await article.text()).toBeTruthy()
  const articleId = ((await article.json()) as { id: string }).id

  try {
    await pickCatalog(page, /^Product$/)
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    await expect.poll(() => urlParam(page, 'catalog')).toBe('product')
    const table = mainTable(page)
    await table.getByTestId('quick-filter').fill(productNumber)
    const row = table.getByTestId('object-row').filter({ hasText: productNumber }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    await row.click()
    await waitDetailReady(page)

    const detail = page.getByTestId('object-detail')
    await expect(detail.getByTestId('link-section').filter({ hasText: 'Articles' })).toBeVisible()
    await detail.getByTestId('add-link').first().click()
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    await picker.getByTestId('link-search').fill(articleNumber)
    await picker.getByRole('option').filter({ hasText: articleNumber }).first().click()
    const created = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && /\/links$/.test(new URL(response.url()).pathname),
    )
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByTestId('link-create-confirm').click()
    expect((await created).ok()).toBeTruthy()
    await expect(detail.getByTestId('link-row').filter({ hasText: articleNumber })).toBeVisible()

    await detail.getByTestId('link-open-peer').filter({ hasText: articleNumber }).click()
    await expect(detail.locator('.detail-id')).toHaveText(articleNumber, { timeout: 30_000 })
    await expect.poll(() => urlParam(page, 'catalog')).toBe('item')
    await expect(page.getByTestId('catalog-selector')).toContainText(/^Item$/)
  } finally {
    await page.request.delete(`/v1/objects/${productId}`).catch(() => undefined)
    await page.request.delete(`/v1/objects/${articleId}`).catch(() => undefined)
  }
})