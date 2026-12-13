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

  await page.goto(`/?ws=products&view=products&catalog=product&object=${SEED_JUICE_PRODUCT_KEY}`)
  await productsPane.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' }).click()
  await expect(table).toBeVisible({ timeout: 60_000 })
  await expect(productsPane.getByTestId('view-source-label')).not.toContainText('Cheese', { timeout: 60_000 })
  const row = table.getByTestId('object-row').filter({ hasText: SEED_JUICE_PRODUCT_NAME }).first()
  await expect(row).toBeVisible({ timeout: 60_000 })

  const nav = page.locator('nav.tabs')
  for (const name of WORKSPACE_TABS) {
    const tab = name === 'Data model'
      ? nav.getByRole('button', { name: /Data model/i })
      : nav.getByRole('button', { name: new RegExp(`^${name}`) })
    await tab.click()
    await expect(tab).toHaveClass(/active/, { timeout: 60_000 })
  }

  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('layout-heal-loading')).toHaveCount(0, { timeout: 120_000 })
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  const focus = await page.getByTestId('dock').getAttribute('data-focus')
  expect(focus).toBeTruthy()
  const maximize = page.locator(`[data-pane="${focus}"]`).getByTestId('pane-maximize')
  await maximize.click()
  await expect(page.getByTestId('dock')).toHaveAttribute('data-zoom', focus ?? '')
  await expect(page.locator('section.pane')).toHaveCount(1)
  await page.getByTestId('pane-maximize').click()
  await expect(page.getByTestId('dock')).toHaveAttribute('data-zoom', '')

  await expect.poll(() => stalePosts.length, { timeout: 5_000 }).toBe(0)
})