import { expect, test, type Page } from '@playwright/test'
import { SEED_JUICE_PRODUCT_KEY, SEED_JUICE_PRODUCT_NAME } from './seed-product-names'
import { openSignedIn } from './session'
import { mainTable, paneWithTab } from './ui'

async function loginProducts(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
}

/** Opens Trash on the Products object-table tab strip (same pane as Products). */
async function openTrashTabOnProducts(page: Page) {
  await page.getByTestId('user-menu').click()
  await page.getByTestId('user-menu-trash').click()
  await expect(page.getByTestId('trash-table-chrome')).toBeVisible({ timeout: 60_000 })
}

test('object deep link clears Food tree Cheese filter and selects the row', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const productsPane = paneWithTab(page, 'Products')
  const table = mainTable(page)
  await table.getByTestId('quick-filter').fill(SEED_JUICE_PRODUCT_NAME)
  const outside = table.getByTestId('object-row').filter({ hasText: SEED_JUICE_PRODUCT_NAME }).first()
  await expect(outside).toBeVisible({ timeout: 60_000 })
  const outsideId = ((await outside.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  expect(outsideId.length).toBeGreaterThan(0)
  const outsideKey = SEED_JUICE_PRODUCT_KEY
  await table.getByTestId('quick-filter').fill('')
  const tree = page.getByTestId('structure-tree')
  await tree.getByRole('treeitem', { name: 'Cheese' }).click()
  await expect(productsPane.getByTestId('view-source-label')).toContainText('Food › Cheese', { timeout: 30_000 })
  await expect(table.locator(`#object-row-${outsideId}`)).toHaveCount(0, { timeout: 60_000 })
  await openTrashTabOnProducts(page)
  await productsPane.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' }).click()
  await expect(page.getByTestId('trash-table-chrome')).toHaveCount(0)
  await page.goto(`/?ws=products&view=products&catalog=product&object=${outsideKey}`)
  await productsPane.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' }).click()
  await expect(table).toBeVisible({ timeout: 60_000 })
  await expect(productsPane.getByTestId('view-source-label')).not.toContainText('Cheese', { timeout: 60_000 })
  await expect(table.locator(`#object-row-${outsideId}`)).toBeVisible({ timeout: 60_000 })
  await expect(table.locator(`#object-row-${outsideId}`)).toHaveAttribute('aria-selected', 'true')
})

test('Products pane Trash tab does not overlap Change source', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const productsPane = paneWithTab(page, 'Products')
  await page.getByTestId('structure-tree').getByRole('treeitem', { name: 'Cheese' }).click()
  await expect(productsPane.getByTestId('view-source-label')).toContainText('Food › Cheese', { timeout: 30_000 })
  await openTrashTabOnProducts(page)
  const trashTab = productsPane.locator('.pane-tab', { hasText: 'Trash' })
  await expect(trashTab).toBeVisible({ timeout: 60_000 })
  await productsPane.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' }).click()
  const source = productsPane.getByTestId('view-source-label')
  await expect(source).toContainText('Food › Cheese', { timeout: 30_000 })
  const tabBox = await trashTab.boundingBox()
  const sourceBox = await source.boundingBox()
  expect(tabBox).not.toBeNull()
  expect(sourceBox).not.toBeNull()
  if (tabBox && sourceBox) {
    expect(tabBox.x + tabBox.width).toBeLessThanOrEqual(sourceBox.x + 1)
    const sourceStart = await source.evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const rect = range.getBoundingClientRect()
      return rect.left
    })
    expect(sourceStart).toBeGreaterThanOrEqual(sourceBox.x - 1)
  }
})