import { expect, test, type Page } from '@playwright/test'
import { copy } from '../src/i18n'
import { sv as svCopy } from '../src/messages/sv'
import { openSignedIn } from './session'
import { mainTable, paneWithTab } from './ui'

async function loginProducts(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
}

async function chooseSwedish(page: Page) {
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Change language')
  await page.getByTestId('command-palette').locator('.hit', { hasText: 'Change language ›' }).first().click()
  await page.getByTestId('command-palette').locator('.hit', { hasText: 'Svenska' }).first().click()
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
}

test('row click keeps horizontal scroll so Number and Name stay visible', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const grid = paneWithTab(page, 'Products').locator('.grid').first()
  // The table can be visible before the grid has a size. Setting scrollLeft then
  // clamps to 0 and stays there after the columns lay out.
  await expect.poll(async () => grid.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeGreaterThan(200)
  await grid.evaluate((node) => {
    node.scrollLeft = 360
  })
  await expect.poll(async () => grid.evaluate((node) => node.scrollLeft)).toBeGreaterThan(200)
  const row = mainTable(page).getByTestId('object-row').nth(2)
  await row.click()
  await expect(row).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => grid.evaluate((node) => node.scrollLeft)).toBeGreaterThan(200)
  const number = paneWithTab(page, 'Products').getByTestId('col-number')
  const name = paneWithTab(page, 'Products').getByTestId('col-name')
  await expect(number).toBeVisible()
  await expect(name).toBeVisible()
})

test('History without a selected object shows a clean empty state', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const table = mainTable(page)
  await table.getByTestId('object-row').first().click()
  await page.keyboard.press('Escape')
  await expect(table.locator('.row.selected, .row.picked')).toHaveCount(0)
  await page.locator('.pane-tab').filter({ hasText: 'History' }).first().click()
  await expect(page.getByTestId('history-empty')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('history-error')).toHaveCount(0)
  await expect(page.getByTestId('history')).not.toContainText(copy.historyError)
})

test('Data model dialog clears validation while typing', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await page.getByRole('button', { name: 'Data model' }).click()
  await page.locator('.pane-tab').filter({ hasText: 'Object types' }).first().click()
  await page.getByTestId('object-types-table').getByTestId('table-add-row').click()
  const dialog = page.getByTestId('create-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('create-object').click()
  await expect(dialog.getByTestId('new-name-error')).toBeVisible()
  await expect(dialog.getByTestId('validation-error')).toBeVisible()
  await dialog.getByTestId('new-name').fill('Batch2 type')
  await expect(dialog.getByTestId('new-name-error')).toHaveCount(0)
  await expect(dialog.getByTestId('validation-error')).toHaveCount(0)
})

test('Swedish shell labels for Data model, Catalogs, Review and job status', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await chooseSwedish(page)
  await expect(page.getByRole('button', { name: svCopy.dataModel })).toBeVisible()
  await page.getByRole('button', { name: svCopy.dataModel }).click()
  await page.getByRole('button', { name: svCopy.catalogs }).click()
  await page.locator('nav.tabs').getByRole('button', { name: svCopy.reviewWorkspace }).click()
  await expect(page.locator('nav.tabs button.tab.active')).toContainText(svCopy.reviewWorkspace)
  await page.locator('.pane-tab').filter({ hasText: svCopy.jobs }).first().click()
  await expect(page.getByTestId('jobs')).toBeVisible({ timeout: 60_000 })
  const firstRun = page.getByTestId('job-run').first()
  await expect(firstRun.getByTestId('job-run-title')).not.toHaveText('')
})