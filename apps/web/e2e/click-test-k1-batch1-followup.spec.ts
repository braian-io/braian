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
  const cheese = table.getByRole('button', { name: 'Cheese' }).first()
  test.skip(!(await cheese.isVisible()), 'Cheese label chip not in seed')
  const outside = table.getByTestId('object-row').first()
  await expect(outside).toBeVisible()
  const outsideId = ((await outside.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  const outsideKey = (await outside.locator('[data-column="number"], [data-column="key"]').first().innerText()).trim()
  expect(outsideId && outsideKey).toBeTruthy()
  await cheese.click()
  await expect(cheese).toHaveClass(/on/)
  await expect(table.locator(`#object-row-${outsideId}`)).toHaveCount(0)
  await page.goto(`/?ws=products&view=products&catalog=product&object=${outsideKey}`)
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  const row = table.locator(`#object-row-${outsideId}`)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await expect(row).toHaveClass(/active/)
  await expect(page.locator('.detail-id')).toHaveText(outsideKey, { timeout: 60_000 })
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