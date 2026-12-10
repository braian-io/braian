import { expect, test, type Page } from '@playwright/test'
import { copy } from '../src/i18n'
import { openSignedIn } from './session'
import { mainTable, waitDetailReady } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function openProductDetail(page: Page, number: string) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  const table = mainTable(page, 'Products')
  await table.getByTestId('quick-filter').first().fill(number)
  const row = table.getByTestId('object-row').filter({ hasText: number }).first()
  await expect(row).toBeVisible()
  await row.click()
  const detail = page.getByTestId('object-detail')
  await expect(detail).toBeVisible()
  await waitDetailReady(page, detail)
  return detail
}

async function readLinkVersion(page: Page, linkId: string) {
  const link = await page.request.get(`/v1/objects/${linkId}`)
  expect(link.ok(), await link.text()).toBeTruthy()
  return (await link.json()) as { version?: number }
}

test('link edit dialog adopts the stored value after a concurrent change', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-7)
  const productNumber = `R355-P-${stamp}`
  const articleNumber = `R355-A-${stamp}`
  await login(page)

  const article = await page.request.post('/v1/catalogs/item/objects', {
    data: {
      type: 'article',
      groups: { food: 'cheese' },
      values: { number: articleNumber, name: { en: articleNumber }, status: 'draft' },
    },
  })
  expect(article.ok(), await article.text()).toBeTruthy()
  const articleBody = (await article.json()) as { id: string }
  const product = await page.request.post('/v1/catalogs/product/objects', {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: productNumber, name: { en: productNumber }, status: 'draft' },
    },
  })
  expect(product.ok(), await product.text()).toBeTruthy()
  const productBody = (await product.json()) as { id: string }

  try {
    const detail = await openProductDetail(page, productNumber)
    await detail.getByTestId('add-link').first().click()
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    const search = picker.getByTestId('link-search')
    const option = picker.getByRole('option').filter({ hasText: articleNumber }).first()
    await expect(async () => {
      await search.fill(articleNumber)
      await expect(option).toBeVisible()
    }).toPass({ timeout: 15_000 })
    await option.click()

    const create = page.getByTestId('link-create-dialog')
    await expect(create).toBeVisible()
    await create.getByTestId('link-field-sort_order').fill('2')
    await create.getByTestId('link-create-confirm').click()
    await expect(create).toBeHidden()

    const linkRow = detail.getByTestId('link-row').filter({ hasText: articleNumber }).first()
    await expect(linkRow).toBeVisible()
    const sides = ((await (await page.request.get(`/v1/objects/${productBody.id}`)).json()) as {
      links?: Array<{ links?: Array<{ id?: string; peer_key?: string }> }>
    }).links ?? []
    const linkId = sides.flatMap((side) => side.links ?? []).find((item) => item.peer_key === articleNumber)?.id
    expect(linkId).toBeTruthy()

    await linkRow.getByTestId('link-edit-attributes').click()
    const edit = page.getByTestId('link-edit-dialog')
    await expect(edit).toBeVisible()
    const editSort = edit.getByTestId('link-field-sort_order')
    await editSort.fill('5')

    const before = await readLinkVersion(page, String(linkId))
    const concurrent = await page.request.patch(`/v1/catalogs/product/links/${linkId}`, {
      headers: { 'If-Match': String(before.version ?? 0) },
      data: { values: { sort_order: { value: '9' } } },
    })
    expect(concurrent.ok(), await concurrent.text()).toBeTruthy()

    await editSort.press('Enter')
    const error = edit.getByTestId('link-edit-error')
    await expect(error).toBeVisible()
    await expect(error).toContainText(copy.cellVersionConflict)
    await expect(editSort).toHaveValue('9')
    await expect(linkRow.getByTestId('link-inline-sort_order')).toHaveValue('9')

    const after = await readLinkVersion(page, String(linkId))
    expect(after.version ?? 0).toBeGreaterThan(before.version ?? 0)
  } finally {
    await page.request.delete(`/v1/objects/${articleBody.id}`).catch(() => undefined)
    await page.request.delete(`/v1/objects/${productBody.id}`).catch(() => undefined)
  }
})

test('renaming a structure group saves when the name field closes', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-6)
  const renamed = `Renamed ${stamp}`
  await login(page)
  await page.getByRole('button', { name: 'Data model' }).click()
  await expect(page.locator('.pane-tab').filter({ hasText: 'Structures' }).first()).toBeVisible({ timeout: 30_000 })
  await page.locator('.pane-tab').filter({ hasText: 'Structures' }).first().click()
  const tree = page.getByTestId('data-model').filter({ has: page.getByTestId('group-dairy') }).first()
  const dairy = tree.getByTestId('group-dairy')
  await expect(dairy).toBeVisible()
  await dairy.locator('.twist').click()
  const cheese = tree.getByTestId('group-cheese')
  await expect(cheese).toBeVisible()

  try {
    await tree.getByTestId('group-menu-food-cheese').click()
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    const field = cheese.getByTestId('structure-name')
    await expect(field).toBeFocused()
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH'
        && response.url().includes('/structures/food/groups/cheese')
        && response.ok(),
    )
    await field.fill(renamed)
    await field.press('Enter')
    expect((await saved).ok()).toBeTruthy()
    await expect(cheese.getByRole('button', { name: renamed })).toBeVisible()
    await expect(page.getByTestId('review-and-save')).toHaveCount(0)
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
  } finally {
    await page.request.patch('/v1/structures/food/groups/cheese', { data: { label: 'Cheese' } }).catch(() => undefined)
  }
})

test('renaming a structure saves when the name field closes', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-6)
  const renamed = `Structure ${stamp}`
  await login(page)
  await page.getByRole('button', { name: 'Data model' }).click()
  await expect(page.locator('.pane-tab').filter({ hasText: 'Structures' }).first()).toBeVisible({ timeout: 30_000 })
  await page.locator('.pane-tab').filter({ hasText: 'Structures' }).first().click()
  const tree = page.getByTestId('data-model').filter({ has: page.getByTestId('structure-food') }).first()
  const structure = tree.getByTestId('structure-food')
  await expect(structure).toBeVisible()

  try {
    await tree.getByTestId('structure-menu-food').click()
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    const field = structure.getByTestId('structure-name')
    await expect(field).toBeFocused()
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH'
        && response.url().includes('/structures/food')
        && !response.url().includes('/groups/')
        && response.ok(),
    )
    await field.fill(renamed)
    await field.press('Enter')
    expect((await saved).ok()).toBeTruthy()
    await expect(structure.getByRole('button', { name: renamed })).toBeVisible()
    await expect(page.getByTestId('review-and-save')).toHaveCount(0)
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)

    await page.reload()
    await page.getByRole('button', { name: 'Data model' }).click()
    await page.locator('.pane-tab').filter({ hasText: 'Structures' }).first().click()
    const treeAgain = page.getByTestId('data-model').filter({ has: page.getByTestId('structure-food') }).first()
    await expect(treeAgain.getByTestId('structure-food').getByRole('button', { name: renamed })).toBeVisible()
  } finally {
    await page.request.patch('/v1/structures/food', { data: { label: 'Food' } }).catch(() => undefined)
  }
})