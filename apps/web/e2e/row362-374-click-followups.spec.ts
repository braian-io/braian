import { expect, test, type Page } from '@playwright/test'
import { copy } from '../src/i18n'
import { openSignedIn } from './session'
import { mainTable } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

test('link conflict note has no raw server suffix and the dialog closes', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-7)
  const productNumber = `R362-P-${stamp}`
  const articleNumber = `R362-A-${stamp}`
  await login(page)

  const article = await page.request.post('/v1/catalogs/item/objects', {
    data: {
      type: 'article',
      groups: { food: 'cheese' },
      values: { number: articleNumber, name: { en: articleNumber }, status: 'draft' },
    },
  })
  expect(article.ok()).toBeTruthy()
  const product = await page.request.post('/v1/catalogs/product/objects', {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: productNumber, name: { en: productNumber }, status: 'draft' },
    },
  })
  expect(product.ok()).toBeTruthy()
  const productBody = (await product.json()) as { id: string }
  const articleBody = (await article.json()) as { id: string }

  try {
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    const table = mainTable(page, 'Products')
    await table.getByTestId('quick-filter').first().fill(productNumber)
    await table.getByTestId('object-row').filter({ hasText: productNumber }).first().click()
    const detail = page.getByTestId('object-detail')
    await expect(detail).toBeVisible()

    await detail.getByTestId('add-link').first().click()
    const picker = page.getByTestId('link-picker')
    const search = picker.getByTestId('link-search')
    const option = picker.getByRole('option').filter({ hasText: articleNumber }).first()
    await search.fill(articleNumber)
    await expect(option).toBeVisible({ timeout: 15_000 })
    await option.click()
    await page.getByTestId('link-create-dialog').getByTestId('link-field-sort_order').fill('1')
    await page.getByTestId('link-create-confirm').click()

    const linkRow = detail.getByTestId('link-row').filter({ hasText: articleNumber }).first()
    await linkRow.getByTestId('link-edit-attributes').click()
    const edit = page.getByTestId('link-edit-dialog')
  const editSort = edit.getByTestId('link-field-sort_order')
    await editSort.fill('5')
    const sides = ((await (await page.request.get(`/v1/objects/${productBody.id}`)).json()) as {
      links?: Array<{ links?: Array<{ id?: string; peer_key?: string }> }>
    }).links ?? []
    const linkId = sides.flatMap((side) => side.links ?? []).find((item) => item.peer_key === articleNumber)?.id
    const before = await page.request.get(`/v1/objects/${linkId}`)
    const version = (await before.json()) as { version?: number }
    await page.request.patch(`/v1/catalogs/product/links/${linkId}`, {
      headers: { 'If-Match': String(version.version ?? 0) },
      data: { values: { sort_order: { value: '9' } } },
    })
    await editSort.press('Enter')
    const error = edit.getByTestId('link-edit-error')
    await expect(error).toHaveText(copy.cellVersionConflict)
    await edit.getByRole('button', { name: copy.cancel }).click()
    await expect(edit).toBeHidden()
  } finally {
    await page.request.delete(`/v1/objects/${articleBody.id}`).catch(() => undefined)
    await page.request.delete(`/v1/objects/${productBody.id}`).catch(() => undefined)
  }
})

test('Ctrl+K switch catalog updates the header catalog selector', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  await page.keyboard.press('Control+K')
  await page.getByTestId('palette-input').fill('Switch catalog')
  await page.keyboard.press('Enter')
  const palette = page.getByTestId('command-palette')
  await palette.getByRole('option', { name: /^Item\b/ }).click()
  await expect(page.getByTestId('catalog-selector')).toContainText(/Item/i, { timeout: 30_000 })
})