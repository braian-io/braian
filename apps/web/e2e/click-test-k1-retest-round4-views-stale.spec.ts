import { expect, test, type Page, type Response } from '@playwright/test'
import { SEED_JUICE_PRODUCT_KEY, SEED_JUICE_PRODUCT_NAME } from './seed-product-names'
import { openSignedIn } from './session'
import { mainTable, paneWithTab } from './ui'

const WORKSPACE_TABS = ['Items', 'Data model', 'Catalogs', 'Review', 'Products'] as const

function trackStaleViewPosts(page: Page) {
  const stale: Response[] = []
  page.on('response', (response) => {
    if (response.request().method() !== 'POST') return
    if (!response.url().includes('/v1/views')) return
    if (response.status() === 409) stale.push(response)
  })
  return stale
}

async function loginProducts(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
}

async function openTrashTabOnProducts(page: Page) {
  await page.getByTestId('user-menu').click()
  await page.getByTestId('user-menu-trash').click()
  await expect(page.getByTestId('trash-table-chrome')).toBeVisible({ timeout: 60_000 })
}

test('demo navigation emits zero stale_view on POST /v1/views', async ({ page }) => {
  test.setTimeout(240_000)
  const stalePosts = trackStaleViewPosts(page)
  await loginProducts(page)

  const productsPane = paneWithTab(page, 'Products')
  const table = mainTable(page)

  await page.getByTestId('structure-tree').getByRole('treeitem', { name: 'Cheese' }).click()
  await expect(productsPane.getByTestId('view-source-label')).toContainText('Food › Cheese', { timeout: 30_000 })

  await openTrashTabOnProducts(page)
  await productsPane.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' }).click()
  await expect(page.getByTestId('trash-table-chrome')).toHaveCount(0)

  await table.getByTestId('quick-filter').fill(SEED_JUICE_PRODUCT_NAME)
  const row = table.getByTestId('object-row').filter({ hasText: SEED_JUICE_PRODUCT_NAME }).first()
  await expect(row).toBeVisible({ timeout: 60_000 })
  const rowId = ((await row.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  await table.getByTestId('quick-filter').fill('')
  await page.goto(`/?ws=products&view=products&catalog=product&object=${SEED_JUICE_PRODUCT_KEY}`)
  await productsPane.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' }).click()
  await expect(table.locator(`#object-row-${rowId}`)).toBeVisible({ timeout: 60_000 })

  const nav = page.locator('nav.tabs')
  for (const name of WORKSPACE_TABS) {
    await nav.getByRole('button', { name: new RegExp(`^${name.replace(' ', '\\s+')}`) }).click()
    await expect(nav.getByRole('button', { name: new RegExp(`^${name.replace(' ', '\\s+')}`) })).toHaveClass(/active/, { timeout: 60_000 })
  }

  await expect(page.locator('.pane-tab', { hasText: 'Products' })).toBeVisible({ timeout: 60_000 })
  const productsPaneAfter = paneWithTab(page, 'Products')
  const maximize = productsPaneAfter.getByTestId('pane-maximize')
  await maximize.click()
  await expect(page.locator('.dock.zoomed')).toBeVisible({ timeout: 30_000 })
  await maximize.click()
  await expect(page.locator('.dock.zoomed')).toHaveCount(0, { timeout: 30_000 })

  await expect.poll(() => stalePosts.length, { timeout: 5_000 }).toBe(0)
})