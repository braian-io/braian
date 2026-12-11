import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { copy } from '../src/i18n'
import { mainTable } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('nav.tabs button.tab.active')).toContainText('Products', { timeout: 60_000 })
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
}

test('URL query beats last Trash session for Products + object', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  await page.getByTestId('user-menu').click()
  await page.getByTestId('user-menu-trash').click()
  await expect(page.getByTestId('trash-table-chrome')).toBeVisible({ timeout: 60_000 })
  const bad: string[] = []
  const onResponse = (response: { url: () => string; status: () => number }) => {
    const url = response.url()
    if (response.status() === 422 && (url.includes('/v1/definitions') || url.includes('/v1/model/draft'))) {
      if (!url.includes('/v1/catalogs/')) bad.push(`${response.status()} ${url}`)
    }
  }
  page.on('response', onResponse)
  // SYN-000020 is a product at the default seed shape (6 suppliers, 60 products).
  const productKey = 'SYN-000020'
  await page.goto(`/?ws=products&view=products&catalog=product&object=${productKey}`)
  page.off('response', onResponse)
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('nav.tabs button.tab.active')).toContainText('Products')
  await expect(page.locator('.detail-id')).toHaveText(productKey, { timeout: 60_000 })
  expect(bad).toEqual([])
})

test('Detail field autosave survives switching to History and back', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const row = mainTable(page).getByTestId('object-row').filter({ hasText: /PROD-CHEDDAR|Mature cheddar/ }).first()
  await expect(row).toBeVisible({ timeout: 60_000 })
  const objectId = ((await row.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  await row.click()
  await page.locator('[data-view-type="object_detail"]').first().click()
  const detail = page.getByTestId('object-detail')
  await expect(detail).toBeVisible()
  const nameField = detail.locator('.field').filter({ has: page.locator('label', { hasText: /^Name$/ }) }).first().locator('.control input').first()
  const original = await nameField.inputValue()
  const edited = `${original} tab-flush`
  const before = await page.request.get(`/v1/objects/${objectId}`).then((res) => res.json() as Promise<{ version?: number; values?: Record<string, unknown> }>)
  try {
    await nameField.fill(edited)
    await page.getByRole('button', { name: 'History' }).click()
    await expect(page.getByTestId('history')).toBeVisible()
    await page.locator('[data-view-type="object_detail"]').first().click()
    await expect(nameField).toHaveValue(edited)
    await expect.poll(async () => {
      const body = await page.request.get(`/v1/objects/${objectId}`).then((res) => res.json() as Promise<{ values?: Record<string, unknown> }>)
      const name = body.values?.name
      return name && typeof name === 'object' ? String((name as Record<string, unknown>).en ?? '') : ''
    }, { timeout: 30_000 }).toBe(edited)
  } finally {
    await page.request.patch(`/v1/objects/${objectId}`, {
      headers: { 'If-Match': String(before.version ?? 0) },
      data: { values: { name: before.values?.name } },
    })
  }
})

test('Catalogs detail pane and Escape discards a new catalog row', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: 'Catalogs' }).click()
  const table = page.getByTestId('catalogs-table-chrome')
  await expect(table).toBeVisible()
  await table.getByTestId('table-add-row').click()
  const draftRow = table.locator('[data-row-id^="catalog-new-"]').last()
  await expect(draftRow).toBeVisible()
  await draftRow.click()
  await expect(page.getByTestId('catalog-detail')).toBeVisible()
  await draftRow.locator('[data-column="key"]').dblclick()
  const editor = table.getByTestId('standard-cell-editor')
  await editor.fill('discard-me')
  await page.keyboard.press('Escape')
  await expect(draftRow).toHaveCount(0)
  await expect(page.getByTestId('catalog-detail')).toContainText(copy.catalogDetailPick)
})

test('Review jobs view offers a new import upload entry', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: 'Review' }).click()
  await page.locator('.pane-tab', { hasText: 'Jobs' }).first().click()
  await expect(page.getByTestId('jobs')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('import-start')).toBeVisible()
  await page.getByTestId('import-start').click()
  await expect(page.getByTestId('import-dropzone')).toBeVisible({ timeout: 30_000 })
})

test('Data model navigation does not call uncataloged definitions or draft', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const bad: string[] = []
  page.on('response', (response) => {
    const url = response.url()
    if (response.status() !== 422) return
    if (url.match(/\/v1\/(definitions|model\/draft)(\?|$)/)) bad.push(url)
  })
  await page.locator('nav.tabs').getByRole('button', { name: /Data model/i }).click()
  await expect(page.getByTestId('data-model').first()).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => bad.length, { timeout: 15_000 }).toBe(0)
})

test('Items workspace opens the articles table, not a stale agent pane', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const bad: string[] = []
  page.on('response', (response) => {
    const url = response.url()
    if (response.status() === 422 && url.includes('attribute-paths') && url.includes('/types/product/')) {
      bad.push(url)
    }
  })
  await page.locator('nav.tabs').getByRole('button', { name: /^Items/ }).click()
  await expect(mainTable(page, 'Articles')).toBeVisible({ timeout: 60_000 })
  const params = new URL(page.url()).searchParams
  expect(params.get('view') ?? '').not.toBe('agent')
  expect(bad).toEqual([])
})