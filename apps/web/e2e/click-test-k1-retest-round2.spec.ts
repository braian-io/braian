import { expect, test, type Page } from '@playwright/test'
import { copy } from '../src/i18n'
import { sv as svCopy } from '../src/messages/sv'
import { openSignedIn } from './session'
import { mainTable, setTheme } from './ui'

async function loginProducts(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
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

test('Review hides bulk actions when proposal targets a missing object', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  const missingId = '00000000-0000-4000-8000-000000009999'
  await page.route(`**/v1/objects/${missingId}`, async (route) => {
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'not_found', detail: missingId }),
    })
  })
  const proposal = {
    id: 'proposal-missing-target-retest',
    title: 'Missing target proposal',
    status: 'open',
    source: 'agent',
    row_count: 1,
    actor_name: 'Test user',
    created_at: new Date().toISOString(),
    rows: [{
      id: 'row-1',
      object_id: missingId,
      object_key: 'GONE-1',
      type_key: 'product',
      status: 'pending',
      patch: { name: { en: 'After' } },
    }],
  }
  await page.route('**/v1/proposals**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    if (url.pathname.endsWith('/proposal-missing-target-retest')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(proposal) })
      return
    }
    if (url.pathname.endsWith('/v1/proposals')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ proposals: [proposal], total: 1 }),
      })
      return
    }
    await route.continue()
  })
  await page.locator('nav.tabs').getByRole('button', { name: copy.reviewWorkspace }).click()
  await expect(page.getByTestId('proposal-list')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('proposal-row-proposal-missing-target-retest').click()
  await expect(page.getByTestId('proposal')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('proposal-target-deleted')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('save-all')).toHaveCount(0)
  await expect(page.getByTestId('discard-all')).toHaveCount(0)
  await expect(page.getByTestId('accept-field')).toHaveCount(0)
})

test('object deep link clears Cheese group so the row is selected in the table', async ({ page }) => {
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
  await expect(table.locator(`#object-row-${outsideId}`)).toBeVisible({ timeout: 60_000 })
  await expect(table.locator(`#object-row-${outsideId}`)).toHaveAttribute('aria-selected', 'true')
})

test('Catalogs workspace shows a readable catalogs table width', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await page.locator('nav.tabs').getByRole('button', { name: copy.catalogs }).click()
  await expect(page.getByTestId('catalogs-view')).toBeVisible({ timeout: 60_000 })
  const chrome = page.getByTestId('catalogs-table-chrome')
  await expect(chrome).toBeVisible()
  const width = await chrome.evaluate((node) => node.getBoundingClientRect().width)
  expect(width).toBeGreaterThan(160)
})

test('dark mode Ctrl+A gives non-active selected rows a distinct background', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await setTheme(page, 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const table = mainTable(page)
  const rows = table.getByTestId('object-row')
  const grid = table.locator('.grid').first()
  const unselectedBg = await rows.nth(2).evaluate((el) => getComputedStyle(el).backgroundColor)
  await rows.first().click()
  await grid.focus()
  await page.keyboard.press('Control+a')
  await expect(table.getByTestId('select-all-matching')).toBeVisible()
  const idleSelectedBg = await rows.nth(2).evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(idleSelectedBg).not.toBe(unselectedBg)
})

test('Swedish Review and Jobs show localized bulk write, import and pending', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await chooseSwedish(page)
  await page.locator('nav.tabs').getByRole('button', { name: svCopy.reviewWorkspace }).click()
  await expect(page.getByTestId('proposal-list')).toBeVisible({ timeout: 60_000 })
  await page.locator('.pane-tab[data-view-type="job_history"]').click()
  await expect(page.getByTestId('jobs')).toBeVisible({ timeout: 60_000 })
  const bulk = page.getByRole('button', { name: svCopy.bulkWrite })
  const importBtn = page.getByRole('button', { name: svCopy.importJob })
  if (await bulk.count() > 0) await expect(bulk.first()).toBeVisible()
  if (await importBtn.count() > 0) await expect(importBtn.first()).toBeVisible()
  const chip = page.getByTestId('job-run').first().locator('.meta-chip').first()
  if (await chip.count() > 0) {
    await expect(chip).not.toHaveText(/^pending$/i)
  }
})

test('Selections list keeps rows left-aligned after New selection', async ({ page }) => {
  test.setTimeout(180_000)
  await loginProducts(page)
  await page.locator('.pane-tab', { hasText: 'Selections' }).first().click()
  const list = page.getByTestId('assortment-list')
  await expect(list).toBeVisible({ timeout: 60_000 })
  const firstRow = list.getByTestId('assortment-row').first()
  if (await firstRow.count() > 0) {
    const box = await firstRow.boundingBox()
    const button = firstRow.locator('button').first()
    const textBox = await button.boundingBox()
    if (box && textBox) {
      expect(textBox.x - box.x).toBeLessThan(48)
    }
  }
  await list.getByTestId('new-selection-button').click()
  await expect(page.getByTestId('selection-detail')).toBeVisible()
  await expect(list.getByTestId('assortment-open')).toHaveCount(0)
})