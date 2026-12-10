import { expect, test, type Locator, type Page } from '@playwright/test'
import { openSignedIn } from './session'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function command(page: Page, query: string) {
  await page.keyboard.press('Control+K')
  const input = page.getByTestId('palette-input')
  await expect(input).toBeVisible()
  await input.fill(query)
  await page.keyboard.press('Enter')
}

async function openCatalogsTable(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: 'Catalogs' }).click()
  const table = page.getByTestId('catalogs-table-chrome')
  await expect(table).toBeVisible()
  return table
}

async function expectInCatalogPicker(page: Page, label: string) {
  const selector = page.getByTestId('catalog-selector')
  await selector.click()
  await expect(page.getByTestId('catalog-selector-menu').getByRole('menuitem', { name: label })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('catalog-selector-menu')).toHaveCount(0)
}

async function fillCell(page: Page, table: Locator, row: Locator, columnId: 'key' | 'name' | 'type', value: string) {
  await row.locator(`[data-column="${columnId}"]`).dblclick()
  const editor = table.getByTestId('standard-cell-editor')
  await expect(editor).toBeVisible()
  await editor.fill(value)
  await page.keyboard.press('Enter')
  await expect(editor).toHaveCount(0)
}

async function editCell(page: Page, table: Locator, row: Locator, columnId: 'key' | 'name' | 'type', value: string) {
  const saved = page.waitForResponse((response) =>
    response.url().includes('/model/commit') && response.request().method() === 'POST')
  await fillCell(page, table, row, columnId, value)
  expect((await saved).ok()).toBeTruthy()
  await expect(table.getByTestId('review-and-save')).toHaveCount(0)
  await expect(page.getByTestId('review-dialog')).toHaveCount(0)
}

async function deleteCatalog(page: Page, key: string) {
  await page.request.post('/v1/catalogs/product/model/draft/steps', {
    data: { steps: [{ op: 'delete_catalog', key }] },
  })
  await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
}

test('catalogs table creates, renames and deletes a source catalog', async ({ page }) => {
  test.setTimeout(180_000)
  const suffix = Date.now().toString(36)
  const key = `e2ecat${suffix}`
  const createdName = `E2E ${suffix}`
  const renamed = `E2E catalog ${suffix}`

  await login(page)
  const table = await openCatalogsTable(page)

  try {
    await table.getByTestId('table-add-row').click()
    const draftRow = table.locator('[data-row-id^="catalog-new-"]').last()
    await expect(draftRow).toBeVisible()
    await fillCell(page, table, draftRow, 'key', key)
    await editCell(page, table, draftRow, 'type', 'product')
    let row = table.locator(`[data-testid="catalog-row"][data-key="${key}"]`)
    await expect(row).toBeVisible()
    await row.click()
    await command(page, 'Rename catalog')
    await editCell(page, table, row, 'name', createdName)

    await expect.poll(async () => {
      const catalogs = (await (await page.request.get('/v1/catalogs')).json()) as Array<{ key?: string }>
      return catalogs.some((entry) => entry.key === key)
    }).toBe(true)
    await expectInCatalogPicker(page, createdName)

    row = table.locator(`[data-testid="catalog-row"][data-key="${key}"]`)
    await row.click()
    await command(page, 'Rename catalog')
    await editCell(page, table, row, 'name', renamed)
    await expect(row).toContainText(renamed)
    await expectInCatalogPicker(page, renamed)

    await row.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete catalog' }).click()
    const reviewDialog = page.getByTestId('review-dialog')
    await expect(reviewDialog).toBeVisible({ timeout: 60_000 })
    await reviewDialog.getByTestId('confirm-review').click()
    await expect(reviewDialog).toHaveCount(0, { timeout: 60_000 })
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0, { timeout: 60_000 })
    await expect.poll(async () => {
      const catalogs = (await (await page.request.get('/v1/catalogs')).json()) as Array<{ key?: string }>
      return !catalogs.some((entry) => entry.key === key)
    }, { timeout: 60_000 }).toBe(true)
    await page.getByTestId('catalog-selector').click()
    await expect(page.getByTestId('catalog-selector-menu').getByRole('menuitem', { name: renamed })).toHaveCount(0)
    await page.keyboard.press('Escape')
  } finally {
    await deleteCatalog(page, key).catch(() => undefined)
  }
})

test('new catalog row shows no validation until a cell is edited', async ({ page }) => {
  await login(page)
  const table = await openCatalogsTable(page)
  await table.getByTestId('table-add-row').click()
  const draftRow = table.locator('[data-row-id^="catalog-new-"]').last()
  await expect(draftRow).toBeVisible()
  await expect(draftRow.locator('[data-column="name"]').getByTestId('cell-save-state')).toHaveCount(0)
  await expect(draftRow.locator('[data-column="key"]').getByTestId('cell-save-state')).toHaveCount(0)
  await expect(draftRow.locator('[data-column="type"]').getByTestId('cell-save-state')).toHaveCount(0)
})

test('catalogs table blocks a new catalog without a type', async ({ page }) => {
  const suffix = Date.now().toString(36)
  const key = `e2enotype${suffix}`
  const name = `E2E no type ${suffix}`

  await login(page)
  const table = await openCatalogsTable(page)

  await table.getByTestId('table-add-row').click()
  const draftRow = table.locator('[data-row-id^="catalog-new-"]').last()
  await expect(draftRow).toBeVisible()
  await fillCell(page, table, draftRow, 'key', key)
  await fillCell(page, table, draftRow, 'name', name)

  const keyCell = draftRow.locator('[data-column="key"]')
  const nameCell = draftRow.locator('[data-column="name"]')
  await expect(keyCell.getByTestId('cell-save-state')).toHaveCount(0)
  await expect(nameCell.getByTestId('cell-save-state')).toHaveCount(0)
  await expect(keyCell).not.toContainText('Saving…')
  await expect(nameCell).not.toContainText('Saving…')

  const typeCell = draftRow.locator('[data-column="type"]')
  await expect(typeCell.getByTestId('cell-save-state')).toHaveAttribute('data-state', 'error')
  const typeError = typeCell.getByTestId('cell-save-state').getByRole('alert')
  await expect(typeError).toHaveText('Choose an object type for this catalog.')
  await expect(typeError).toHaveAttribute('title', 'Choose an object type for this catalog.')
  await expect(typeCell.getByTestId('cell-save-retry')).toBeVisible()
  const errorBox = await typeError.boundingBox()
  const retryBox = await typeCell.getByTestId('cell-save-retry').boundingBox()
  expect(errorBox).toBeTruthy()
  expect(retryBox).toBeTruthy()
  if (errorBox && retryBox) {
    expect(errorBox.x + errorBox.width).toBeLessThanOrEqual(retryBox.x + 2)
  }

  const catalogs = (await (await page.request.get('/v1/catalogs')).json()) as Array<{ key?: string }>
  expect(catalogs.some((entry) => entry.key === key)).toBe(false)
})

test('catalog created in the table works for definitions, search and objects', async ({ page }) => {
  test.setTimeout(180_000)
  const suffix = Date.now().toString(36)
  const key = `test_a_${suffix}`
  const name = `E2E underscore ${suffix}`

  await login(page)
  const table = await openCatalogsTable(page)

  try {
    await table.getByTestId('table-add-row').click()
    const draftRow = table.locator('[data-row-id^="catalog-new-"]').last()
    await fillCell(page, table, draftRow, 'key', key)
    await editCell(page, table, draftRow, 'type', 'product')
    let row = table.locator(`[data-testid="catalog-row"][data-key="${key}"]`)
    await expect(row).toBeVisible({ timeout: 60_000 })
    await row.click()
    await command(page, 'Rename catalog')
    await editCell(page, table, row, 'name', name)

    const objectNumber = `R372OBJ-${suffix}`
    const defs = await page.request.get(`/v1/catalogs/${key}/definitions`)
    expect(defs.ok(), await defs.text()).toBeTruthy()
    const created = await page.request.post(`/v1/catalogs/${key}/objects`, {
      data: {
        type: 'product',
        groups: { food: 'bread' },
        values: { number: objectNumber, name: { en: name }, status: 'draft' },
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    await expect.poll(async () => {
      const searchAfter = await page.request.get(`/v1/catalogs/${key}/search?q=${encodeURIComponent(objectNumber)}`)
      return searchAfter.ok()
    }, { timeout: 60_000 }).toBe(true)

    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    const selector = page.getByTestId('catalog-selector')
    await selector.click()
    await page.getByTestId('catalog-selector-menu').getByRole('menuitem', { name }).click()
    const products = page.getByTestId('object-table').first()
    await products.getByTestId('quick-filter').first().fill(objectNumber)
    await expect.poll(async () =>
      products.getByTestId('object-row').filter({ hasText: objectNumber }).count(),
    ).toBeGreaterThan(0)
  } finally {
    await deleteCatalog(page, key).catch(() => undefined)
  }
})