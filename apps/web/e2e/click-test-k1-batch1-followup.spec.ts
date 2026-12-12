import { expect, test, type Page } from '@playwright/test'
import { copy } from '../src/i18n'
import { openSignedIn } from './session'
import { mainTable } from './ui'

async function loginProducts(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
}

test('initial Products load has no uncataloged definitions', async ({ page }) => {
  test.setTimeout(120_000)
  const bad: string[] = []
  page.on('response', (response) => {
    const url = response.url()
    if (response.status() !== 422) return
    if (url.match(/\/v1\/definitions(\?|$)/) && !url.includes('/v1/catalogs/')) bad.push(url)
  })
  await loginProducts(page)
  await expect(page.locator('nav.tabs button.tab.active')).toContainText('Products')
  await expect.poll(() => bad.length, { timeout: 15_000 }).toBe(0)
})

test('direct object link clears a conflicting group filter', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const table = mainTable(page)
  const productKey = 'PROD-OAT'
  await table.getByTestId('quick-filter').fill(productKey)
  const outside = table.getByTestId('object-row').filter({ hasText: productKey }).first()
  await expect(outside).toBeVisible({ timeout: 60_000 })
  const outsideId = ((await outside.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  await table.getByTestId('quick-filter').fill('')
  const cheese = table.getByTestId('standard-table-filters').getByRole('button', { name: 'Cheese', exact: true })
  await expect(cheese).toBeVisible()
  await cheese.click()
  await expect(cheese).toHaveClass(/\bon\b/)
  await expect(table.locator(`#object-row-${outsideId}`)).toHaveCount(0, { timeout: 60_000 })
  await page.goto(`/?ws=products&view=products&catalog=product&object=${productKey}`)
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  const row = table.locator(`#object-row-${outsideId}`)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await expect(row).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.detail-id')).toHaveText(productKey, { timeout: 60_000 })
})

test('Catalogs workspace drops stale object from the URL and shows catalog detail', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const row = mainTable(page).getByTestId('object-row').first()
  await row.click()
  await page.locator('nav.tabs').getByRole('button', { name: copy.catalogs }).click()
  await expect(page.getByTestId('catalogs-view')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('catalogs-table-chrome')).toBeVisible()
  const table = page.getByTestId('catalogs-table-chrome')
  await table.locator('[data-row-id]').first().click()
  await expect(page.getByTestId('catalog-detail')).toBeVisible()
  await expect(page.getByTestId('catalog-detail')).not.toContainText(copy.empty)
  expect(new URL(page.url()).searchParams.get('object')).toBeNull()
})