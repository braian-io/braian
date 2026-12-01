import { expect, test, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { mainTable, paneWithTab, waitDetailReady } from './ui'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('workspace')).toBeVisible()
}

test('product, item and supplier catalogs keep cross-catalog links', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)

  const catalogs = (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{
    key?: string
    type_key?: string | null
    name?: string
  }>
  const keys = catalogs.map((row) => row.key)
  expect(keys).toEqual(expect.arrayContaining(['product', 'item', 'supplier']))
  for (const gone of ['sap', 'supplier-nordic', 'supplier-alpine', 'master']) {
    expect(keys, gone).not.toContain(gone)
  }
  expect(catalogs.find((row) => row.key === 'product')?.type_key).toBe('product')
  expect(catalogs.find((row) => row.key === 'item')?.type_key).toBe('article')
  expect(catalogs.find((row) => row.key === 'item')?.name).toBe('Item')
  expect(catalogs.find((row) => row.key === 'supplier')?.type_key).toBe('supplier')

  const selector = page.getByTestId('catalog-selector')
  await selector.click()
  const menu = page.getByTestId('catalog-selector-menu')
  await expect(menu.getByRole('menuitem', { name: /^Product$/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /^Item$/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /^Supplier$/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /SAP/ })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  const products = mainTable(page, 'Products')
  await products.getByTestId('quick-filter').first().fill('PROD-OAT')
  const productRow = products.getByTestId('object-row').filter({ hasText: 'PROD-OAT' }).first()
  await expect(productRow).toBeVisible()
  await productRow.click()
  const productDetail = page.getByTestId('object-detail')
  await waitDetailReady(page, productDetail)
  await expect(productDetail.getByTestId('link-row').filter({ hasText: 'ART-OAT-1L' })).toBeVisible()
  const articles = paneWithTab(page, 'Articles').getByTestId('object-table').first()
  await expect(articles.getByTestId('object-row').filter({ hasText: 'ART-OAT-1L' })).toBeVisible()

  await page.locator('nav.tabs').getByRole('button', { name: /^Items/ }).click()
  const items = mainTable(page, 'Articles')
  await items.getByTestId('quick-filter').first().fill('ART-OAT-1L')
  const itemRow = items.getByTestId('object-row').filter({ hasText: 'ART-OAT-1L' }).first()
  await expect(itemRow).toBeVisible()
  await itemRow.click()
  const itemDetail = page.getByTestId('object-detail')
  await waitDetailReady(page, itemDetail)
  await expect(itemDetail.getByTestId('link-row').filter({ hasText: 'PROD-OAT' })).toBeVisible()
  await expect(itemDetail.getByTestId('link-row').filter({ hasText: 'SUP-NORTH' })).toBeVisible()
  const peerProducts = paneWithTab(page, 'Products').getByTestId('object-table').first()
  await expect(peerProducts.getByTestId('object-row').filter({ hasText: 'PROD-OAT' })).toBeVisible()
})
