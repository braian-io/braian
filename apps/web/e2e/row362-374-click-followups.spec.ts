import { expect, test, type Page } from '@playwright/test'
import { copy } from '../src/i18n'
import { openSignedIn } from './session'
import { setProductsViewCatalogOverride } from './catalog-products-fixture'
import { mainTable } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

test.afterEach(async ({ page }) => {
  try {
    await setProductsViewCatalogOverride(page, null)
  } catch {
    // Login may have failed; nothing to restore.
  }
})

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

test('Ctrl+K switch catalog updates the focused view without changing the header', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  await page.keyboard.press('Control+K')
  await page.getByTestId('palette-input').fill('Switch catalog')
  await page.keyboard.press('Enter')
  const palette = page.getByTestId('command-palette')
  await palette.getByRole('option', { name: /^Item\b/ }).click()
  await expect(page.locator('.pane.focused').getByTestId('view-source-label')).toContainText('Item', { timeout: 30_000 })
  await expect(page.getByTestId('catalog-selector')).toContainText(/Product/i)
})

test('clearing link sort_order persists after reload', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-7)
  const productNumber = `R362-SO-${stamp}`
  const articleNumber = `R362-SA-${stamp}`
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
    await picker.getByTestId('link-search').fill(articleNumber)
    await picker.getByRole('option').filter({ hasText: articleNumber }).first().click()
    await page.getByTestId('link-create-dialog').getByTestId('link-field-sort_order').fill('7')
    await page.getByTestId('link-create-confirm').click()

    const linkRow = detail.getByTestId('link-row').filter({ hasText: articleNumber }).first()
    await expect(linkRow.getByTestId('link-inline-sort_order')).toHaveValue('7')

    await linkRow.getByTestId('link-edit-attributes').click()
    const edit = page.getByTestId('link-edit-dialog')
    const editSort = edit.getByTestId('link-field-sort_order')
    await editSort.fill('')
    await edit.getByRole('button', { name: 'Close' }).click()
    await expect(edit).toBeHidden()
    await expect(linkRow.getByTestId('link-inline-sort_order')).toHaveValue('')

    await page.reload()
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    await table.getByTestId('quick-filter').first().fill(productNumber)
    await table.getByTestId('object-row').filter({ hasText: productNumber }).first().click()
    await expect(detail).toBeVisible()
    const reloaded = detail.getByTestId('link-row').filter({ hasText: articleNumber }).first()
    await expect(reloaded.getByTestId('link-inline-sort_order')).toHaveValue('')

    const sides = ((await (await page.request.get(`/v1/objects/${productBody.id}`)).json()) as {
      links?: Array<{ links?: Array<{ id?: string; peer_key?: string; sort_order?: string | null }> }>
    }).links ?? []
    const link = sides.flatMap((side) => side.links ?? []).find((item) => item.peer_key === articleNumber)
    expect(link?.sort_order ?? null).toBeNull()
  } finally {
    await page.request.delete(`/v1/objects/${articleBody.id}`).catch(() => undefined)
    await page.request.delete(`/v1/objects/${productBody.id}`).catch(() => undefined)
  }
})

async function setBrowserOnline(page: Page, online: boolean) {
  await page.evaluate((next) => {
    window.dispatchEvent(new Event(next ? 'online' : 'offline'))
  }, online)
}

test('object table hides raw fetch errors offline and reloads when back online', async ({ page, context }) => {
  test.setTimeout(180_000)
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  const table = mainTable(page)
  await expect(table.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })

  await page.route('**/v1/catalogs/**/search**', async (route) => {
    if (route.request().method() === 'GET') await route.abort('failed')
    else await route.continue()
  })
  const filter = table.getByTestId('quick-filter').first()
  await filter.fill(`offline-probe-${Date.now()}`)

  const error = table.getByTestId('object-table-error')
  await expect(error).toBeVisible({ timeout: 30_000 })
  await expect(error).toContainText(copy.objectsError)
  await expect(error).toContainText('Failed to fetch')

  await context.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  await setBrowserOnline(page, false)
  await expect(error).toContainText(copy.objectsError)
  await expect(error).not.toContainText('Failed to fetch')

  await page.unroute('**/v1/catalogs/**/search**')
  await context.setOffline(false)
  await page.waitForFunction(() => navigator.onLine)
  await setBrowserOnline(page, true)
  await filter.fill('')
  await expect(table.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
  await expect(error).toHaveCount(0)
})

async function mintAgentToken(page: Page, name: string) {
  const response = await page.request.post('/v1/tokens', { data: { name, kind: 'agent' } })
  expect(response.ok(), await response.text()).toBeTruthy()
  const body = (await response.json()) as { token?: string }
  expect(body.token).toBeTruthy()
  return body.token!
}

test('agent name proposal stays approvable after a human edits another field', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const stamp = Date.now().toString().slice(-7)
  const key = `R373-A-${stamp}`
  const created = await page.request.post('/v1/catalogs/product/objects', {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: key, name: { en: 'Before' }, status: 'draft' },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { id, version } = (await created.json()) as { id: string; version: number }
  const agentToken = await mintAgentToken(page, `row373-${stamp}`)
  const proposed = await page.request.patch(`/v1/objects/${id}`, {
    headers: { authorization: `Bearer ${agentToken}`, 'If-Match': String(version) },
    data: { values: { name: { en: 'After agent' } } },
  })
  expect(proposed.status(), await proposed.text()).toBe(202)
  const { proposal_id: proposalId } = (await proposed.json()) as { proposal_id?: string }
  expect(proposalId).toBeTruthy()

  const patched = await page.request.patch(`/v1/objects/${id}`, {
    headers: { 'If-Match': String(version) },
    data: { values: { status: 'ok' } },
  })
  expect(patched.ok(), await patched.text()).toBeTruthy()

  const pending = await page.request.get(`/v1/proposals/${proposalId}`)
  expect(pending.ok()).toBeTruthy()
  const body = (await pending.json()) as { stale?: boolean }
  expect(body.stale).toBe(false)

  const accepted = await page.request.post(`/v1/proposals/${proposalId}/accept`, { data: {} })
  expect(accepted.ok(), await accepted.text()).toBeTruthy()

  const object = await page.request.get(`/v1/objects/${id}`)
  expect(object.ok()).toBeTruthy()
  const values = (await object.json()) as { values?: { status?: string; name?: { en?: string } } }
  expect(values.values?.status).toBe('ok')
  expect(values.values?.name?.en).toBe('After agent')

  await page.request.delete(`/v1/objects/${id}`).catch(() => undefined)
})