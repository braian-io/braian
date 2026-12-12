import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, showProducts } from './ui'

async function loginProducts(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
  await showProducts(page)
}

async function chooseSwedish(page: Page) {
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Change language')
  await page.getByTestId('command-palette').locator('.hit', { hasText: 'Change language ›' }).first().click()
  await page.getByTestId('command-palette').locator('.hit', { hasText: 'Svenska' }).first().click()
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
}

test('Swedish labels for workspace tabs and History pane', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await chooseSwedish(page)
  await expect(page.locator('nav.tabs button.tab.active')).toContainText('Produkter')
  await mainTable(page, 'Produkter').getByTestId('object-row').first().click()
  await page.locator('.pane-tab').filter({ hasText: 'Historik' }).first().click()
  await expect(page.getByTestId('time-travel')).toContainText('Tidsresa')
})

test('literal percent search does not return the full catalog', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await expect.poll(async () => mainTable(page).getByTestId('object-row').count(), { timeout: 60_000 }).toBeGreaterThan(10)
  const before = await mainTable(page).getByTestId('object-row').count()
  const filter = mainTable(page).getByTestId('quick-filter').first()
  await filter.fill('%')
  await expect.poll(() => mainTable(page).getByTestId('object-row').count(), { timeout: 60_000 }).toBe(0)
  await expect(mainTable(page).getByTestId('object-table-empty')).toContainText('%')
})

test('Data model new-type dialog is pristine until submit', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await page.getByRole('button', { name: 'Data model' }).click()
  await page.locator('.pane-tab').filter({ hasText: 'Object types' }).first().click()
  await expect(page.getByTestId('object-types-table')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('object-types-table').getByTestId('table-add-row').click()
  await expect(page.getByTestId('create-dialog')).toBeVisible()
  await expect(page.getByTestId('new-name-error')).toHaveCount(0)
  await page.getByTestId('create-object').click()
  await expect(page.getByTestId('new-name-error')).toBeVisible()
  await page.getByTestId('create-cancel').click()
})

test('History time travel defaults to latest and Back to live exits', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await mainTable(page).getByTestId('object-row').first().click()
  await page.locator('[data-view-type="object_detail"]').first().click()
  const number = page.locator('[data-testid=object-detail] .field', { hasText: 'Number' }).locator('input')
  const original = await number.inputValue()
  await number.fill(`${original}-k10`)
  await number.blur()
  await expect(page.getByTestId('activity-log')).toContainText('Saved', { timeout: 30_000 })
  await page.locator('.pane-tab').filter({ hasText: 'History' }).first().click()
  await expect(page.getByTestId('history')).toBeVisible()
  await expect(page.getByTestId('history').locator('article').first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => page.getByTestId('history').locator('article').count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(1)
  await page.getByTestId('time-travel').click()
  await expect(page.getByTestId('back-to-live')).toBeVisible()
  const slider = page.getByTestId('as-of').getByRole('slider')
  await expect(slider).toBeVisible()
  await expect.poll(async () => slider.getAttribute('aria-valuemax'), { timeout: 30_000 }).toBeTruthy()
  const max = await slider.getAttribute('aria-valuemax')
  const value = await slider.getAttribute('aria-valuenow')
  expect(value).toBe(max)
  await page.getByTestId('back-to-live').click()
  await expect(page.getByTestId('as-of')).toHaveCount(0)
})

test('Trash lists domain objects only', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await page.getByTestId('user-menu').click()
  await page.getByTestId('user-menu-trash').click()
  const table = page.getByTestId('trash-table-chrome')
  await expect(table).toBeVisible({ timeout: 60_000 })
  await expect(table.locator('[data-column="type"]')).not.toContainText('workspace')
  await expect(table.locator('[data-column="type"]')).not.toContainText('Workspace')
})

test('Escape clears multi-select when focus left the grid', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const table = mainTable(page)
  await table.getByTestId('object-row').first().click()
  await page.keyboard.press('Control+a')
  const markedRows = table.locator('.row.picked, .row.selected')
  await expect(markedRows).not.toHaveCount(0)
  await page.locator('.pane-tab').filter({ hasText: 'History' }).first().click()
  await page.keyboard.press('Escape')
  await expect(markedRows).toHaveCount(0)
})