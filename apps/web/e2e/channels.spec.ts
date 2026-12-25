import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, waitDetailReady } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function command(page: Page, query: string) {
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  const input = palette.getByTestId('palette-input')
  await expect(input).toBeVisible()
  await input.fill(query)
  await expect(palette.getByRole('option', { name: new RegExp(`^${query}`) }).first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(palette).toHaveCount(0)
}

async function createProduct(page: Page, key: string, name: Record<string, string>, description?: Record<string, string>) {
  const response = await page.request.post('/v1/catalogs/product/objects', {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: key, name, status: 'draft', ...(description ? { description } : {}) },
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()) as { id: string }
}

async function openChannels(page: Page) {
  await command(page, 'List channels')
  await expect(page.getByTestId('channels-view')).toBeVisible()
}

async function deleteObject(page: Page, id: string) {
  const latest = await page.request.get(`/v1/objects/${id}`)
  if (!latest.ok()) return
  const body = (await latest.json()) as { version?: number }
  await page.request.delete(`/v1/objects/${id}`, {
    headers: { 'If-Match': String(body.version ?? 0) },
  })
}

test('channels table, autosave editor, evaluate, detail, and Ctrl+K', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString(36)
  const assortmentName = `E2E channel assortment ${stamp}`
  const channelName = `E2E channel ${stamp}`
  const readyKey = `CH-OK-${stamp}`
  const incompleteKey = `CH-INC-${stamp}`
  const staleKey = `CH-STALE-${stamp}`
  const removedKey = `CH-RMV-${stamp}`

  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()

  const defsResponse = await page.request.get('/v1/catalogs/product/definitions')
  expect(defsResponse.ok(), await defsResponse.text()).toBeTruthy()
  const defs = await defsResponse.json() as {
    languages?: string[]
    attributes?: Array<{ key?: string; labels?: { en?: string }; language_dependent?: boolean }>
  }
  const nameAttr = (defs.attributes ?? []).find((item) => item.key === 'name')
  const descriptionAttr = (defs.attributes ?? []).find((item) => item.key === 'description')
  const nameLabel = String(nameAttr?.labels?.en ?? 'Name')
  const descriptionLabel = String(descriptionAttr?.labels?.en ?? 'Description')

  const assortmentRes = await page.request.post('/v1/assortments', {
    data: { name: assortmentName, type: 'product', kind: 'manual', query: {} },
  })
  expect(assortmentRes.ok(), await assortmentRes.text()).toBeTruthy()
  const assortmentId = ((await assortmentRes.json()) as { id: string }).id

  const ready = await createProduct(page, readyKey, { en: readyKey }, { en: `${readyKey} ready` })
  const incomplete = await createProduct(page, incompleteKey, { en: incompleteKey })
  const stale = await createProduct(page, staleKey, { en: staleKey }, { en: `${staleKey} ready` })
  const removed = await createProduct(page, removedKey, { en: removedKey }, { en: `${removedKey} ready` })

  const added = await page.request.post(`/v1/assortments/${assortmentId}/members`, {
    data: { object_ids: [ready.id, incomplete.id, stale.id, removed.id] },
  })
  expect(added.ok(), await added.text()).toBeTruthy()

  try {
    await openChannels(page)
    await expect(page.getByTestId('channels-view').getByRole('button', { name: /^Save$/ })).toHaveCount(0)
    await expect(page.getByTestId('channels-view').getByRole('button', { name: /Discard/ })).toHaveCount(0)

    await command(page, 'Create channel')
    const editor = page.getByTestId('channel-editor')
    await expect(editor).toBeVisible()
    await editor.getByTestId('channel-name').fill(channelName)
    await editor.getByTestId('channel-fields').getByRole('checkbox', { name: nameLabel, exact: true }).check()
    await editor.getByTestId('channel-fields').getByRole('checkbox', { name: descriptionLabel, exact: true }).check()
    await editor.getByTestId('channel-required').getByRole('checkbox', { name: nameLabel, exact: true }).check()
    await editor.getByTestId('channel-required').getByRole('checkbox', { name: descriptionLabel, exact: true }).check()
    await editor.getByTestId('channel-assortment').click()
    await page.getByRole('option', { name: assortmentName }).click()

    await expect(page.getByTestId('channel-row').filter({ hasText: channelName })).toBeVisible()
    await expect(page.getByTestId('channels-view').getByRole('button', { name: /^Save$/ })).toHaveCount(0)
    await expect(page.getByTestId('channel-editor').getByRole('button', { name: /Discard/ })).toHaveCount(0)

    await editor.getByTestId('channel-name').fill(`${channelName} edited`)
    await editor.getByTestId('channel-name').blur()
    await expect(page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` })).toBeVisible()

    const evaluated = page.waitForResponse((response) =>
      response.url().includes('/evaluate') && response.request().method() === 'POST' && response.ok())
    await editor.getByTestId('evaluate-channel').click()
    await evaluated

    const status = page.getByTestId('channel-status')
    const readyRow = status.getByTestId('channel-status-row').filter({ hasText: readyKey })
    await expect(readyRow).toBeVisible()
    await expect(readyRow).toHaveAttribute('data-status', 'published')
    await expect(readyRow.getByTestId('channel-incomplete')).toHaveCount(0)

    const incompleteRow = status.getByTestId('channel-status-row').filter({ hasText: incompleteKey })
    await expect(incompleteRow).toHaveAttribute('data-status', 'incomplete')
    await expect(incompleteRow.getByTestId('channel-incomplete')).toBeVisible()
    await expect(incompleteRow.getByTestId('channel-missing')).toContainText('description')
    await expect(incompleteRow.getByTestId('channel-missing')).toContainText('en')
    await expect(incompleteRow).toHaveAttribute('data-stale', 'false')

    const staleObject = await page.request.get(`/v1/objects/${stale.id}`)
    const staleBody = await staleObject.json() as { version?: number }
    const patched = await page.request.patch(`/v1/objects/${stale.id}`, {
      headers: { 'If-Match': String(staleBody.version ?? 0) },
      data: { values: { description: { en: null } } },
    })
    expect(patched.ok(), await patched.text()).toBeTruthy()
    const reevaluated = page.waitForResponse((response) =>
      response.url().includes('/evaluate') && response.request().method() === 'POST' && response.ok())
    await editor.getByTestId('evaluate-channel').click()
    await reevaluated
    const staleRow = status.getByTestId('channel-status-row').filter({ hasText: staleKey })
    await expect(staleRow).toHaveAttribute('data-status', 'incomplete')
    await expect(staleRow).toHaveAttribute('data-stale', 'true')
    await expect(staleRow.getByTestId('channel-stale')).toBeVisible()
    await expect(staleRow.getByTestId('channel-missing')).toContainText('description')

    const removedMembers = await page.request.delete(`/v1/assortments/${assortmentId}/members`, {
      data: { object_ids: [removed.id] },
    })
    expect(removedMembers.ok(), await removedMembers.text()).toBeTruthy()
    const afterRemove = page.waitForResponse((response) =>
      response.url().includes('/evaluate') && response.request().method() === 'POST' && response.ok())
    await editor.getByTestId('evaluate-channel').click()
    await afterRemove
    const removedRow = status.getByTestId('channel-status-row').filter({ hasText: removedKey })
    await expect(removedRow).toHaveAttribute('data-status', 'removed')
    await expect(removedRow.getByTestId('channel-removed')).toBeVisible()

    await expect(page.getByTestId('channel-feed')).toBeVisible()
    await expect(page.getByTestId('channel-feed-item').filter({ hasText: readyKey })).toBeVisible()

    const row = page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` })
    await row.click({ button: 'right' })
    await expect(page.getByTestId('context-menu')).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Open channel' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Evaluate channel' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Delete channel' })).toBeVisible()
    await page.keyboard.press('Escape')

    await row.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')

    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    const table = mainTable(page)
    const search = page.waitForResponse((response) =>
      response.url().includes('/v1/catalogs/product/search') && response.url().includes(incompleteKey) && response.ok())
    await table.getByTestId('quick-filter').fill(incompleteKey)
    await search
    const objectRow = table.getByTestId('object-row').filter({ hasText: incompleteKey }).first()
    await expect(objectRow).toBeVisible({ timeout: 60_000 })
    await objectRow.click()
    await page.locator('[data-view-type="object_detail"]').first().click()
    const detail = page.getByTestId('object-detail')
    await waitDetailReady(page, detail)
    await expect(detail.getByTestId('object-channels')).toBeVisible()
    await expect(detail.getByTestId('object-channel-row').filter({ hasText: `${channelName} edited` })).toBeVisible()
    await expect(detail.getByTestId('object-channel-incomplete')).toBeVisible()
    await expect(detail.getByTestId('object-channel-missing')).toContainText('description')
    await detail.getByTestId('object-channel-open').click()
    await expect(page.getByTestId('channels-view')).toBeVisible()
    await expect(page.getByTestId('channel-editor')).toBeVisible()

    await command(page, 'Evaluate channel')
    await expect(page.getByTestId('channel-editor')).toBeVisible()

    await openChannels(page)
    await page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete channel' }).click()
    await expect(page.getByTestId('channel-delete-dialog')).toBeVisible()
    await page.getByTestId('confirm-delete-channel').click()
    await expect(page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` })).toHaveCount(0)
  } finally {
    await page.request.delete(`/v1/assortments/${assortmentId}`)
    for (const id of [ready.id, incomplete.id, stale.id, removed.id]) {
      await deleteObject(page, id)
    }
  }
})
