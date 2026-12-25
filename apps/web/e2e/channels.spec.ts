import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, waitDetailReady } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function restoreChannelsPane(page: Page) {
  const restore = page.getByRole('button', { name: 'Restore' })
  if (await restore.count()) await restore.first().click()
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

async function showChannelsTable(page: Page) {
  const back = page.getByTestId('channel-back')
  if (await back.isVisible()) await back.click()
  await expect(page.getByTestId('channels-table')).toBeVisible()
}

async function maximizeChannelsPane(page: Page) {
  const pane = page.locator('section.pane').filter({ has: page.getByTestId('channels-view') })
  const maximize = pane.getByTestId('pane-maximize')
  await expect(maximize).toBeVisible()
  if ((await maximize.getAttribute('aria-label')) === 'Maximize') await maximize.click()
}

async function sizeChannelsPane(page: Page, width: number) {
  const pane = page.locator('section.pane').filter({ has: page.getByTestId('channels-view') })
  await expect(pane).toBeVisible()
  const paneBox = await pane.boundingBox()
  expect(paneBox, 'expected channels pane box').toBeTruthy()
  const dividers = page.getByTestId('split-divider')
  const count = await dividers.count()
  let handle = dividers.first()
  let best = Number.POSITIVE_INFINITY
  for (let index = 0; index < count; index += 1) {
    const divider = dividers.nth(index)
    const box = await divider.boundingBox()
    if (!box) continue
    const gap = Math.abs(box.x - (paneBox!.x + paneBox!.width))
    if (gap < best) {
      best = gap
      handle = divider
    }
  }
  const handleBox = await handle.boundingBox()
  expect(handleBox, 'expected channels pane divider').toBeTruthy()
  const delta = width - paneBox!.width
  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(handleBox!.x + handleBox!.width / 2 + delta, handleBox!.y + handleBox!.height / 2)
  await page.mouse.up()
  await expect.poll(async () => (await pane.boundingBox())?.width ?? 0).toBeGreaterThan(width - 24)
  await expect.poll(async () => (await pane.boundingBox())?.width ?? 0).toBeLessThan(width + 24)
}

async function openChannelNamed(page: Page, name: string) {
  await showChannelsTable(page)
  const row = page.getByTestId('channel-row').filter({ hasText: name })
  await expect(row).toBeVisible()
  await row.click()
  await expect(page.getByTestId('channel-editor')).toBeVisible()
  return page.getByTestId('channel-editor')
}

async function expectHeadersReadable(page: Page, table: ReturnType<Page['getByTestId']>) {
  const headers = ['Name', 'Assortment', 'Mode', 'Published', 'Incomplete', 'Removed']
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = []
  for (const header of headers) {
    const cell = table.getByRole('columnheader', { name: header, exact: true })
    await expect(cell).toHaveText(header)
    await expectUnclipped(page, cell, 'channels-view')
    const box = await cell.boundingBox()
    expect(box, `expected ${header} header box`).toBeTruthy()
    boxes.push(box!)
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]!
      const b = boxes[j]!
      const overlap = a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1
      expect(overlap, `${headers[i]} overlaps ${headers[j]}`).toBeFalsy()
    }
  }
}

async function expectUnclipped(page: Page, locator: ReturnType<Page['getByTestId']>, paneTestId: string) {
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  expect(box, 'expected a layout box').toBeTruthy()
  const pane = await page.getByTestId(paneTestId).boundingBox()
  expect(pane, 'expected the channels pane box').toBeTruthy()
  expect(box!.x).toBeGreaterThanOrEqual(pane!.x - 1)
  expect(box!.x + box!.width).toBeLessThanOrEqual(pane!.x + pane!.width + 1)
  const clipped = await locator.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return `empty box ${rect.width}x${rect.height}`
    let node: HTMLElement | null = el.parentElement
    while (node) {
      const style = getComputedStyle(node)
      if (style.overflowX === 'hidden' || style.overflowY === 'hidden' || style.overflow === 'hidden') {
        const parent = node.getBoundingClientRect()
        const slicedX = rect.left < parent.left - 1 || rect.right > parent.right + 1
        const slicedY = rect.top < parent.top - 1 || rect.bottom > parent.bottom + 1
        if (slicedX || slicedY) {
          return `${node.className} overflow=${style.overflow}/${style.overflowX}/${style.overflowY} el=${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.right)},${Math.round(rect.bottom)} parent=${Math.round(parent.left)},${Math.round(parent.top)},${Math.round(parent.right)},${Math.round(parent.bottom)}`
        }
      }
      node = node.parentElement
    }
    return ''
  })
  expect(clipped, clipped || 'clipped').toBe('')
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
    await maximizeChannelsPane(page)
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
    await expect(page.getByTestId('evaluate-channel')).toBeVisible()

    await showChannelsTable(page)
    await expect(page.getByTestId('channel-row').filter({ hasText: channelName })).toBeVisible()
    await expect(page.getByTestId('channels-view').getByRole('button', { name: /^Save$/ })).toHaveCount(0)
    const editorAfterSave = await openChannelNamed(page, channelName)
    await expect(editorAfterSave.getByRole('button', { name: /Discard/ })).toHaveCount(0)

    await editorAfterSave.getByTestId('channel-name').fill(`${channelName} edited`)
    await editorAfterSave.getByTestId('channel-name').blur()
    await showChannelsTable(page)
    await expect(page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` })).toBeVisible()
    const editorEdited = await openChannelNamed(page, `${channelName} edited`)

    const evaluated = page.waitForResponse((response) =>
      response.url().includes('/evaluate') && response.request().method() === 'POST' && response.ok())
    await editorEdited.getByTestId('evaluate-channel').click()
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
    await editorEdited.getByTestId('evaluate-channel').click()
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
    await editorEdited.getByTestId('evaluate-channel').click()
    await afterRemove
    const removedRow = status.getByTestId('channel-status-row').filter({ hasText: removedKey })
    await expect(removedRow).toHaveAttribute('data-status', 'removed')
    await expect(removedRow.getByTestId('channel-removed')).toBeVisible()

    await expect(page.getByTestId('channel-feed')).toBeVisible()
    await expect(page.getByTestId('channel-feed-item').filter({ hasText: readyKey })).toBeVisible()

    await showChannelsTable(page)
    const row = page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` })
    await row.click({ button: 'right' })
    await expect(page.getByTestId('context-menu')).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Open channel' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Evaluate channel' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Delete channel' })).toBeVisible()
    await page.keyboard.press('Escape')

    await row.scrollIntoViewIfNeeded()
    await row.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')

    await restoreChannelsPane(page)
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
    await showChannelsTable(page)
    await page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete channel' }).click()
    await expect(page.getByTestId('channel-delete-dialog')).toBeVisible()
    await page.getByTestId('confirm-delete-channel').click()
    await expect(page.getByTestId('channel-row').filter({ hasText: `${channelName} edited` })).toHaveCount(0)
    await restoreChannelsPane(page)
  } finally {
    await page.request.delete(`/v1/assortments/${assortmentId}`)
    for (const id of [ready.id, incomplete.id, stale.id, removed.id]) {
      await deleteObject(page, id)
    }
  }
})

test('channels smoke: full-width table, no draft 404s, empty status, laptop layouts', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString(36)
  const assortmentName = `E2E smoke assortment ${stamp}`
  const channelName = `E2E smoke channel ${stamp}`

  await login(page)
  await restoreChannelsPane(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()

  const assortmentRes = await page.request.post('/v1/assortments', {
    data: { name: assortmentName, type: 'product', kind: 'manual', query: {} },
  })
  expect(assortmentRes.ok(), await assortmentRes.text()).toBeTruthy()
  const assortmentId = ((await assortmentRes.json()) as { id: string }).id

  const notFound: string[] = []
  const consoleErrors: string[] = []
  const onResponse = (response: { url: () => string; status: () => number }) => {
    if (response.status() === 404) notFound.push(`${response.status()} ${response.url()}`)
  }
  const onConsole = (message: { type: () => string; text: () => string }) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  }

  try {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport)
      await openChannels(page)
      await showChannelsTable(page)
      await restoreChannelsPane(page)
      const table = page.getByTestId('channels-table')
      await expect(table).toBeVisible()
      await expect(page.getByTestId('channel-editor')).toHaveCount(0)
      await expectHeadersReadable(page, table)
      await expect(page.getByText('Select a channel to edit it.')).toHaveCount(0)
      await expect(page.getByText('No channels in this catalog.')).toBeVisible()
      await page.screenshot({
        path: `/tmp/channels-table-unmaximized-${viewport.width}x${viewport.height}.png`,
        fullPage: false,
      })
      await maximizeChannelsPane(page)
      await expect(table).toBeVisible()
      await expectHeadersReadable(page, table)
      await page.screenshot({
        path: `/tmp/channels-table-${viewport.width}x${viewport.height}.png`,
        fullPage: false,
      })
    }

    await page.setViewportSize({ width: 1280, height: 800 })
    await restoreChannelsPane(page)
    await command(page, 'Create channel')
    const editor = page.getByTestId('channel-editor')
    await expect(editor).toBeVisible()
    await expect(page.getByTestId('channels-table')).toHaveCount(0)
    await expect(page.getByTestId('channel-back')).toBeVisible()
    await editor.getByTestId('channel-name').scrollIntoViewIfNeeded()
    await expectUnclipped(page, editor.getByTestId('channel-name'), 'channels-view')
    await expectUnclipped(page, page.getByTestId('channel-back'), 'channels-view')
    await page.screenshot({ path: '/tmp/channels-editor-unmaximized-1280x800.png', fullPage: false })
    await showChannelsTable(page)
    await maximizeChannelsPane(page)
    await command(page, 'Create channel')
    await expect(editor).toBeVisible()
    await editor.getByTestId('channel-name').scrollIntoViewIfNeeded()
    await expectUnclipped(page, editor.getByTestId('channel-name'), 'channels-view')
    await page.screenshot({ path: '/tmp/channels-editor-top-1280x800.png', fullPage: false })
    await editor.getByTestId('channel-mode').scrollIntoViewIfNeeded()
    await expectUnclipped(page, editor.getByTestId('channel-mode'), 'channels-view')

    const modeField = editor.locator('.model-field').filter({ has: page.getByTestId('channel-mode') })
    const modeChrome = await modeField.evaluate((el) => {
      const style = getComputedStyle(el)
      return { background: style.backgroundColor, shadow: style.boxShadow, radius: style.borderRadius }
    })
    expect(modeChrome.shadow === 'none' || modeChrome.shadow === '').toBeTruthy()
    expect(modeChrome.background === 'rgba(0, 0, 0, 0)' || modeChrome.background === 'transparent').toBeTruthy()

    const fieldChecks = editor.getByTestId('channel-fields').locator('label')
    await fieldChecks.last().scrollIntoViewIfNeeded()
    await expect(fieldChecks.last()).toBeVisible()
    await expectUnclipped(page, fieldChecks.last(), 'channels-view')
    const requiredChecks = editor.getByTestId('channel-required').locator('label')
    await requiredChecks.last().scrollIntoViewIfNeeded()
    await expectUnclipped(page, requiredChecks.last(), 'channels-view')

    page.on('response', onResponse)
    page.on('console', onConsole)
    await editor.getByTestId('channel-name').click()
    await editor.getByTestId('channel-name').pressSequentially(channelName)
    await expect(editor.getByTestId('channel-key')).toBeVisible()
    await expectUnclipped(page, editor.getByTestId('channel-key'), 'channels-view')
    await editor.getByTestId('channel-assortment').click()
    await page.getByRole('option', { name: assortmentName }).click()
    await expect(page.getByTestId('evaluate-channel')).toBeVisible()
    page.off('response', onResponse)
    page.off('console', onConsole)
    expect(notFound, notFound.join('\n')).toEqual([])
    expect(consoleErrors, consoleErrors.join('\n')).toEqual([])

    const evaluated = page.waitForResponse((response) =>
      response.url().includes('/evaluate') && response.request().method() === 'POST' && response.ok())
    await editor.getByTestId('evaluate-channel').click()
    await evaluated
    await expect(page.getByTestId('channel-status')).toBeVisible()
    await expect(page.getByTestId('channel-status-empty')).toHaveText('No objects evaluated yet.')
    await expect(page.getByTestId('channel-feed')).toBeVisible()
    await expect(page.getByTestId('channel-feed')).toContainText('No published objects in the feed.')

    await page.screenshot({ path: '/tmp/channels-editor-1280x800.png', fullPage: false })
    await page.setViewportSize({ width: 1440, height: 900 })
    await editor.getByTestId('channel-name').scrollIntoViewIfNeeded()
    await expectUnclipped(page, editor.getByTestId('channel-name'), 'channels-view')
    await expectUnclipped(page, page.getByTestId('channel-back'), 'channels-view')
    await page.screenshot({ path: '/tmp/channels-editor-top-1440x900.png', fullPage: false })
    await editor.getByTestId('channel-mode').scrollIntoViewIfNeeded()
    await expectUnclipped(page, editor.getByTestId('channel-mode'), 'channels-view')
    await fieldChecks.last().scrollIntoViewIfNeeded()
    await expectUnclipped(page, fieldChecks.last(), 'channels-view')
    await page.screenshot({ path: '/tmp/channels-editor-1440x900.png', fullPage: false })

    await showChannelsTable(page)
    await page.getByTestId('channel-row').filter({ hasText: channelName }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete channel' }).click()
    await page.getByTestId('confirm-delete-channel').click()
    await expect(page.getByTestId('channel-row').filter({ hasText: channelName })).toHaveCount(0)
    await restoreChannelsPane(page)
  } finally {
    page.off('response', onResponse)
    page.off('console', onConsole)
    await page.request.delete(`/v1/assortments/${assortmentId}`)
  }
})

async function expectNoFailedTraffic(page: Page, run: () => Promise<void>) {
  const failed: string[] = []
  const consoleErrors: string[] = []
  const onResponse = (response: { url: () => string; status: () => number }) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`)
  }
  const onConsole = (message: { type: () => string; text: () => string }) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  }
  page.on('response', onResponse)
  page.on('console', onConsole)
  try {
    await run()
  } finally {
    page.off('response', onResponse)
    page.off('console', onConsole)
  }
  expect(failed, failed.join('\n')).toEqual([])
  expect(consoleErrors, consoleErrors.join('\n')).toEqual([])
}

test('deleting a channel does not fetch status for the removed id', async ({ page }) => {
  test.setTimeout(120_000)
  const stamp = Date.now().toString(36)
  const assortmentName = `E2E delete assortment ${stamp}`
  const channelName = `E2E delete channel ${stamp}`

  await login(page)
  await restoreChannelsPane(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()

  const assortmentRes = await page.request.post('/v1/assortments', {
    data: { name: assortmentName, type: 'product', kind: 'manual', query: {} },
  })
  expect(assortmentRes.ok(), await assortmentRes.text()).toBeTruthy()
  const assortmentId = ((await assortmentRes.json()) as { id: string }).id

  try {
    await openChannels(page)
    await maximizeChannelsPane(page)
    await command(page, 'Create channel')
    const editor = page.getByTestId('channel-editor')
    await expect(editor).toBeVisible()
    await editor.getByTestId('channel-name').fill(channelName)
    await editor.getByTestId('channel-assortment').click()
    await page.getByRole('option', { name: assortmentName }).click()
    await expect(page.getByTestId('evaluate-channel')).toBeVisible()
    await expect(page.getByTestId('channel-status')).toBeVisible()

    await expectNoFailedTraffic(page, async () => {
      await command(page, 'Delete channel')
      await expect(page.getByTestId('channel-delete-dialog')).toBeVisible()
      const deleted = page.waitForResponse((response) =>
        response.request().method() === 'DELETE' && response.url().includes('/channels/') && response.status() === 204)
      const listed = page.waitForResponse((response) =>
        response.request().method() === 'GET' && /\/channels(?:\?|$)/.test(new URL(response.url()).pathname) && response.ok())
      await page.getByTestId('confirm-delete-channel').click()
      await deleted
      await listed
      await expect(page.getByTestId('channels-table')).toBeVisible()
      await expect(page.getByTestId('channel-row').filter({ hasText: channelName })).toHaveCount(0)
    })
  } finally {
    await page.request.delete(`/v1/assortments/${assortmentId}`)
    await restoreChannelsPane(page)
  }
})

test('evaluating a group assortment with no fields publishes its objects', async ({ page }) => {
  test.setTimeout(120_000)
  const stamp = Date.now().toString(36)
  const channelName = `E2E cheese channel ${stamp}`

  await login(page)
  await restoreChannelsPane(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()

  const assortmentsRes = await page.request.get('/v1/assortments?type=product')
  expect(assortmentsRes.ok(), await assortmentsRes.text()).toBeTruthy()
  const assortments = (await assortmentsRes.json()) as { assortments?: Array<{ id?: string; name?: string }> }
  const cheese = (assortments.assortments ?? []).find((row) => row.name === 'Cheese')
  expect(cheese?.id, 'seeded Cheese assortment').toBeTruthy()

  await openChannels(page)
  await maximizeChannelsPane(page)
  await command(page, 'Create channel')
  const editor = page.getByTestId('channel-editor')
  await expect(editor).toBeVisible()
  await editor.getByTestId('channel-name').fill(channelName)
  await editor.getByTestId('channel-assortment').click()
  await page.getByRole('option', { name: 'Cheese', exact: true }).click()
  await expect(page.getByTestId('evaluate-channel')).toBeVisible()

  const evaluated = page.waitForResponse((response) =>
    response.url().includes('/evaluate') && response.request().method() === 'POST' && response.ok())
  await editor.getByTestId('evaluate-channel').click()
  const evaluateResponse = await evaluated
  const evaluateBody = await evaluateResponse.json() as { published?: number; objects?: unknown[] }
  expect(evaluateBody.published ?? 0).toBeGreaterThan(0)
  expect((evaluateBody.objects ?? []).length).toBeGreaterThan(0)

  await expect(page.getByTestId('channel-status-empty')).toHaveCount(0)
  await expect(page.getByTestId('channel-status-row').first()).toBeVisible()
  await expect(page.getByTestId('channel-feed-item').first()).toBeVisible()

  await showChannelsTable(page)
  const row = page.getByTestId('channel-row').filter({ hasText: channelName })
  await expect(row).toBeVisible()
  await expect(row.getByRole('gridcell').nth(3)).not.toHaveText('0')
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete channel' }).click()
  await page.getByTestId('confirm-delete-channel').click()
  await expect(page.getByTestId('channel-row').filter({ hasText: channelName })).toHaveCount(0)
  await restoreChannelsPane(page)
})

async function cellBoxes(row: ReturnType<Page['getByTestId']>) {
  const cells = row.locator('[role="columnheader"], [role="gridcell"]')
  await expect(cells).toHaveCount(6)
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = []
  for (let index = 0; index < 6; index += 1) {
    const box = await cells.nth(index).boundingBox()
    expect(box, `expected cell ${index} box`).toBeTruthy()
    boxes.push(box!)
  }
  return boxes
}

function expectWrappedPairs(boxes: Array<{ x: number; y: number; width: number; height: number }>, label: string) {
  expect(boxes[0]!.y, `${label} Name/Assortment share a row`).toBeCloseTo(boxes[1]!.y, 0)
  expect(boxes[2]!.y, `${label} Mode/Published share a row`).toBeCloseTo(boxes[3]!.y, 0)
  expect(boxes[4]!.y, `${label} Incomplete/Removed share a row`).toBeCloseTo(boxes[5]!.y, 0)
  expect(boxes[2]!.y, `${label} second pair sits below the first`).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height - 1)
  expect(boxes[4]!.y, `${label} third pair sits below the second`).toBeGreaterThan(boxes[2]!.y + boxes[2]!.height - 1)
  expect(boxes[0]!.x, `${label} left column aligns`).toBeCloseTo(boxes[2]!.x, 0)
  expect(boxes[2]!.x, `${label} left column aligns`).toBeCloseTo(boxes[4]!.x, 0)
  expect(boxes[1]!.x, `${label} right column aligns`).toBeCloseTo(boxes[3]!.x, 0)
  expect(boxes[3]!.x, `${label} right column aligns`).toBeCloseTo(boxes[5]!.x, 0)
}

test('narrow channels table keeps saved rows aligned with wrapped headers', async ({ page }) => {
  test.setTimeout(120_000)
  const stamp = Date.now().toString(36)
  const assortmentName = `E2E narrow assortment ${stamp}`
  const channelName = `E2E narrow channel ${stamp}`

  await login(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await restoreChannelsPane(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()

  const assortmentRes = await page.request.post('/v1/assortments', {
    data: { name: assortmentName, type: 'product', kind: 'manual', query: {} },
  })
  expect(assortmentRes.ok(), await assortmentRes.text()).toBeTruthy()
  const assortmentId = ((await assortmentRes.json()) as { id: string }).id

  try {
    await openChannels(page)
    await restoreChannelsPane(page)
    await sizeChannelsPane(page, 447)
    await command(page, 'Create channel')
    const editor = page.getByTestId('channel-editor')
    await expect(editor).toBeVisible()
    await editor.getByTestId('channel-name').fill(channelName)
    await editor.getByTestId('channel-assortment').click()
    await page.getByRole('option', { name: assortmentName }).click()
    await expect(page.getByTestId('evaluate-channel')).toBeVisible()
    await showChannelsTable(page)

    const view = page.getByTestId('channels-view')
    await expect(view).toBeVisible()
    const viewBox = await view.boundingBox()
    expect(viewBox, 'expected channels view box').toBeTruthy()
    expect(viewBox!.width, `narrow pane width ${viewBox!.width}`).toBeLessThanOrEqual(640)
    expect(viewBox!.width, `narrow pane width ${viewBox!.width}`).toBeGreaterThan(400)

    const table = page.getByTestId('channels-table')
    const header = table.locator('.standard-grid-head')
    const row = page.getByTestId('channel-row').filter({ hasText: channelName })
    await expect(row).toBeVisible()
    await expectHeadersReadable(page, table)

    const headerBoxes = await cellBoxes(header)
    const rowBoxes = await cellBoxes(row)
    expectWrappedPairs(headerBoxes, 'header')
    expectWrappedPairs(rowBoxes, 'row')
    for (let index = 0; index < 6; index += 1) {
      expect(rowBoxes[index]!.x, `column ${index} header/body x`).toBeCloseTo(headerBoxes[index]!.x, 0)
      expect(rowBoxes[index]!.width, `column ${index} header/body width`).toBeCloseTo(headerBoxes[index]!.width, 0)
      await expectUnclipped(page, row.locator('[role="gridcell"]').nth(index), 'channels-view')
    }
    for (let i = 0; i < rowBoxes.length; i += 1) {
      for (let j = i + 1; j < rowBoxes.length; j += 1) {
        const a = rowBoxes[i]!
        const b = rowBoxes[j]!
        const overlap = a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1
        expect(overlap, `row cells ${i} and ${j} overlap`).toBeFalsy()
      }
    }
  } finally {
    await page.request.delete(`/v1/assortments/${assortmentId}`)
    await restoreChannelsPane(page)
  }
})
