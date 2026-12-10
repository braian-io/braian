import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { copy } from '../src/i18n'
import { agentSessionView, mainTable, openAgentDraftInTable, waitDetailReady } from './ui'

const PRODUCT_TYPE = 'product'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function openProducts(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()
}

function cheddar(page: Page) {
  return mainTable(page).getByTestId('object-row').filter({ hasText: 'Mature cheddar' }).first()
}

test('inline edit saves, shows in Detail, and History restores it', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await openProducts(page)
  const row = cheddar(page)
  await expect(row).toBeVisible({ timeout: 60_000 })
  const objectId = ((await row.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  expect(objectId).not.toBe('')
  const stable = page.locator(`[id="object-row-${objectId}"]`)
  const nameCell = stable.locator('[data-column="name"]').first()
  const original = ((await nameCell.innerText()) ?? '').trim()
  const edited = `${original} row49`
  await stable.click()
  await page.locator('[data-view-type="object_detail"]').first().click()
  const detail = page.getByTestId('object-detail')
  await expect(detail.locator('.detail-title strong')).toHaveText(original)

  const patch = page.waitForRequest((request) =>
    request.method() === 'PATCH' && request.url().includes(`/v1/objects/${objectId}`))
  try {
    await nameCell.dblclick()
    const editor = page.getByTestId('cell-editor-name')
    await expect(editor).toBeVisible()
    await editor.fill(edited)
    await editor.press('Enter')
    const sent = await patch
    expect(sent.headers()['if-match']).toBeTruthy()
    await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)
    await expect(mainTable(page).getByTestId('object-draft-bar')).toHaveCount(0)
    await expect(page.getByTestId('activity-log')).toContainText('Saved', { timeout: 30_000 })
    await expect.poll(async () => ((await nameCell.textContent()) ?? '').trim(), { timeout: 30_000 }).toContain(edited)
    await expect(detail.locator('.detail-title strong')).toHaveText(edited, { timeout: 30_000 })

    await page.getByRole('button', { name: 'History' }).click()
    const history = page.getByTestId('history')
    const changed = history.locator('article', { has: page.getByTestId('field-diff') }).first()
    await expect(changed.getByTestId('field-diff')).toContainText(edited)
    await changed.getByTestId('rollback').click()
    await expect(page.getByTestId('consequence')).toHaveCount(0)
    await expect.poll(async () => ((await nameCell.textContent()) ?? '').replace(/\s+/g, ' ').trim(), { timeout: 30_000 }).toBe(original)
    await page.locator('[data-view-type="object_detail"]').first().click()
    await expect(detail.locator('.detail-title strong')).toHaveText(original, { timeout: 30_000 })
  } finally {
    const current = await page.request.get(`/v1/objects/${objectId}`)
    if (current.ok()) {
      const body = (await current.json()) as { version?: number; values?: { name?: { en?: string } } }
      if (body.values?.name?.en && body.values.name.en !== original) {
        await page.request.patch(`/v1/objects/${objectId}`, {
          headers: { 'If-Match': String(body.version ?? 0) },
          data: { values: { name: { en: original } } },
        })
      }
    }
  }
})

test('a version conflict reloads the stored value and does not overwrite it', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await openProducts(page)
  const row = cheddar(page)
  await expect(row).toBeVisible({ timeout: 60_000 })
  const objectId = ((await row.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  const stable = page.locator(`[id="object-row-${objectId}"]`)
  const nameCell = stable.locator('[data-column="name"]').first()
  const original = ((await nameCell.innerText()) ?? '').trim()
  await page.route('**/v1/objects/*', async (route) => {
    if (route.request().method() !== 'PATCH') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 412,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'about:blank',
        title: 'Precondition Failed',
        status: 412,
        detail: 'version mismatch',
      }),
    })
  })
  await nameCell.dblclick()
  const editor = page.getByTestId('cell-editor-name')
  await expect(editor).toBeVisible()
  await editor.fill(`${original} conflict`)
  await editor.press('Enter')
  const note = nameCell.getByTestId('cell-save-state')
  await expect(note).toHaveAttribute('data-state', 'error')
  await expect(note).toContainText(copy.cellVersionConflict)
  await expect(note).toContainText('version mismatch')
  await expect(nameCell.getByTestId('cell-diff')).toHaveCount(0)
  await expect(nameCell).toContainText(original)
  await expect(nameCell).not.toContainText(`${original} conflict`)
  const stored = await page.request.get(`/v1/objects/${objectId}`)
  expect(stored.ok()).toBeTruthy()
  const body = (await stored.json()) as { values?: { name?: { en?: string } } }
  expect(body.values?.name?.en).toBe(original)
})

test('arrow keys, typing, Ctrl+K and the cell menu edit the focused cell', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await openProducts(page)
  const row = cheddar(page)
  await expect(row).toBeVisible({ timeout: 60_000 })
  const objectId = ((await row.getAttribute('id')) ?? '').replace(/^object-row-/, '')
  const stable = page.locator(`[id="object-row-${objectId}"]`)
  const nameCell = stable.locator('[data-column="name"]').first()
  const versionCell = stable.locator('[data-column="version"]').first()
  await expect(nameCell).toHaveClass(/cell-editable/)
  await expect(nameCell).toHaveCSS('cursor', 'text')
  await expect(versionCell).toHaveAttribute('data-readonly', 'true')
  await expect(versionCell).toHaveCSS('cursor', 'not-allowed')
  await versionCell.dblclick()
  await expect(page.getByTestId('cell-editor-version')).toHaveCount(0)

  const grid = mainTable(page).locator('.grid').first()
  await nameCell.click()
  await grid.focus()
  await expect(stable.locator('.active-cell')).toHaveAttribute('data-column', 'name')
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => stable.locator('.active-cell').getAttribute('data-column')).not.toBe('name')
  for (let step = 0; step < 12 && (await stable.locator('.active-cell').getAttribute('data-column')) !== 'name'; step += 1) {
    await page.keyboard.press('ArrowLeft')
  }
  await expect(stable.locator('.active-cell')).toHaveAttribute('data-column', 'name')

  await page.keyboard.press('F2')
  await expect(page.getByTestId('cell-editor-name')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)

  await grid.focus()
  await page.keyboard.press('q')
  const typed = page.getByTestId('cell-editor-name')
  await expect(typed).toBeVisible()
  await expect(typed).toHaveValue('q')
  await page.keyboard.press('Escape')
  await expect(nameCell).not.toContainText(/^q/)

  await grid.focus()
  await page.keyboard.press('Control+k')
  const palette = page.getByTestId('command-palette')
  await expect(palette).toBeVisible()
  await page.getByTestId('palette-input').fill('Edit cell')
  await palette.locator('[data-value="cell:edit"]').click()
  await expect(page.getByTestId('cell-editor-name')).toBeVisible()
  await page.keyboard.press('Escape')

  await nameCell.click({ button: 'right' })
  await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Edit cell' }).click()
  await expect(page.getByTestId('cell-editor-name')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)

  await versionCell.click({ button: 'right' })
  await expect(page.getByTestId('context-menu').getByRole('menuitem', { name: 'Edit cell' })).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('Tab through editable cells autosaves each value and opens the next editor', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-7)
  const key = `R49-TAB-${stamp}`
  let id = ''
  await login(page)
  await openProducts(page)
  try {
    const created = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: PRODUCT_TYPE,
        groups: { food: 'bread' },
        values: { number: key, name: { en: key }, status: 'draft' },
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    id = ((await created.json()) as { id: string }).id
    const table = mainTable(page)
    await table.getByTestId('quick-filter').fill(key)
    const row = page.locator(`#object-row-${id}`)
    await expect(row).toBeVisible({ timeout: 60_000 })
    const nameCell = row.locator('[data-column="name"]').first()
    const statusCell = row.locator('[data-column="status"]').first()
    const nextName = `${key} tabbed`
    await nameCell.dblclick()
    const nameEditor = page.getByTestId('cell-editor-name')
    await expect(nameEditor).toBeVisible()
    const nameSave = page.waitForResponse((response) => {
      const request = response.request()
      return request.method() === 'PATCH' && response.url().includes(`/v1/objects/${id}`) && response.ok()
    })
    await nameEditor.fill(nextName)
    await nameEditor.press('Tab')
    await nameSave
    await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)
    await expect(table.getByTestId('object-draft-bar')).toHaveCount(0)
    await expect(row.locator('.active-cell')).toHaveAttribute('data-column', 'status')
    await expect(page.getByTestId('cell-editor-status-trigger')).toBeVisible()
    const statusSave = page.waitForResponse((response) => {
      const request = response.request()
      return request.method() === 'PATCH' && response.url().includes(`/v1/objects/${id}`) && response.ok()
    })
    const okOption = page.getByRole('option', { name: 'OK' })
    if (!(await okOption.isVisible().catch(() => false))) {
      await page.getByTestId('cell-editor-status-trigger').click()
    }
    await okOption.click()
    await statusSave
    await expect(page.getByTestId('cell-editor-status')).toHaveCount(0)
    await expect(table.getByTestId('object-draft-bar')).toHaveCount(0)
    await expect.poll(async () => {
      const response = await page.request.get(`/v1/objects/${id}`)
      const body = (await response.json()) as { values?: { name?: { en?: string }; status?: string } }
      return `${body.values?.name?.en ?? ''}|${body.values?.status ?? ''}`
    }).toBe(`${nextName}|ok`)
    await expect(nameCell).toContainText(nextName)
    await expect(statusCell).toContainText('OK', { timeout: 60_000 })
  } finally {
    if (id) {
      const latest = await page.request.get(`/v1/objects/${id}`)
      if (latest.ok()) {
        const body = (await latest.json()) as { version?: number }
        await page.request.delete(`/v1/objects/${id}`, { headers: { 'If-Match': String(body.version ?? 0) } }).catch(() => undefined)
      }
    }
  }
})

test('a manual table edit while an agent session is open autosaves and stays out of the proposal', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-7)
  const key = `R49-AGENT-${stamp}`
  const name = `Agent row49 ${stamp}`
  let id = ''
  let proposalId = ''
  await login(page)
  await openProducts(page)
  try {
    const created = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: PRODUCT_TYPE,
        groups: { food: 'bread' },
        values: { number: key, name: { en: name }, status: 'draft' },
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    id = ((await created.json()) as { id: string }).id
    const table = mainTable(page)
    await table.getByTestId('quick-filter').fill(key)
    const row = page.locator(`#object-row-${id}`)
    await expect(row).toBeVisible({ timeout: 60_000 })
    await row.click()
    await page.locator('[data-view-type="object_detail"]').first().click()
    await waitDetailReady(page)
    await expect(page.getByTestId('object-detail')).toContainText(key)

    const prompt = `propose a new name for this product ${stamp}`
    await page.keyboard.press('Control+k')
    await expect(page.getByTestId('command-palette')).toBeVisible()
    await page.getByTestId('palette-input').fill(prompt)
    await page.keyboard.press('Control+j')
    await expect(page.getByTestId('command-palette')).toHaveCount(0)
    const agent = agentSessionView(page, prompt)
    await expect(agent.getByTestId('agent-status')).toHaveAttribute('data-status', 'done', { timeout: 30_000 })
    await expect(agent.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 15_000 })
    await openAgentDraftInTable(page, agent)
    await expect(row.locator('[data-column="name"]').getByTestId('cell-diff')).toContainText('Agent draft', { timeout: 30_000 })
    await expect(table.getByTestId('object-draft-bar')).toHaveCount(0)

    await expect.poll(async () => {
      const listed = await page.request.get('/v1/proposals?status=open&limit=20')
      if (!listed.ok()) return ''
      const body = (await listed.json()) as { proposals?: Array<{ id: string }> }
      for (const item of body.proposals ?? []) {
        const detail = await page.request.get(`/v1/proposals/${item.id}`)
        if (!detail.ok()) continue
        const proposal = (await detail.json()) as { rows?: Array<{ object_id?: string; patch?: { values?: Record<string, unknown> } }> }
        const rowMatch = proposal.rows?.find((entry) => entry.object_id === id)
        if (rowMatch) {
          proposalId = item.id
          return JSON.stringify(rowMatch.patch?.values ?? {})
        }
      }
      return ''
    }, { timeout: 20_000 }).not.toBe('')

    const statusCell = row.locator('[data-column="status"]').first()
    await statusCell.dblclick()
    const statusSave = page.waitForResponse((response) => {
      const request = response.request()
      return request.method() === 'PATCH' && response.url().includes(`/v1/objects/${id}`) && response.ok()
    })
    const okOption = page.getByRole('option', { name: 'OK' })
    await expect(page.getByTestId('cell-editor-status-trigger')).toBeVisible()
    if (!(await okOption.isVisible().catch(() => false))) {
      await page.getByTestId('cell-editor-status-trigger').click()
    }
    await okOption.click()
    await statusSave
    await expect(page.getByTestId('cell-editor-status')).toHaveCount(0)
    await expect(table.getByTestId('object-draft-bar')).toHaveCount(0)
    await expect(page.getByTestId('activity-log')).toContainText('Saved', { timeout: 30_000 })
    await expect(statusCell).toContainText('OK', { timeout: 60_000 })
    await expect(statusCell.getByTestId('cell-diff')).toHaveCount(0)
    await expect(row.locator('[data-column="name"]').getByTestId('cell-diff')).toContainText('Agent draft')

    const proposal = await page.request.get(`/v1/proposals/${proposalId}`)
    expect(proposal.ok(), await proposal.text()).toBeTruthy()
    const patch = (await proposal.json()) as { rows?: Array<{ patch?: { values?: Record<string, unknown> } }> }
    const values = patch.rows?.[0]?.patch?.values ?? {}
    expect(values).toHaveProperty('name')
    expect(values).not.toHaveProperty('status')
    await expect.poll(async () => {
      const response = await page.request.get(`/v1/objects/${id}`)
      const body = (await response.json()) as { values?: { status?: string; name?: { en?: string } } }
      return body.values?.status ?? ''
    }).toBe('ok')
  } finally {
    if (proposalId) await page.request.post(`/v1/proposals/${proposalId}/discard`).catch(() => undefined)
    if (id) {
      const latest = await page.request.get(`/v1/objects/${id}`)
      if (latest.ok()) {
        const body = (await latest.json()) as { version?: number }
        await page.request.delete(`/v1/objects/${id}`, { headers: { 'If-Match': String(body.version ?? 0) } }).catch(() => undefined)
      }
    }
  }
})

test('import check preview paints row and cell diffs in the shared cell', async ({ page }) => {
  await page.goto('/?importPreview=diff')
  await expect(page.getByTestId('import-preview')).toBeVisible()
  const changed = page.getByTestId('import-row-changed')
  await expect(changed).toHaveAttribute('data-row-status', 'changed')
  await expect(changed.locator('.changed')).toBeVisible()
  await expect(changed.locator('.diff-old')).toHaveText('Cable 3m')
  await expect(changed.locator('.diff-new')).toHaveText('Cable 5m')
  await expect(page.getByTestId('import-row-new')).toHaveAttribute('data-row-status', 'new')
  await expect(page.getByTestId('import-row-new').locator('.import-cell.new')).toHaveCount(2)
  const failed = page.getByTestId('import-row-failed')
  await expect(failed).toHaveAttribute('data-row-status', 'failed')
  await expect(failed.locator('.import-cell.error')).toHaveCount(1)
  await expect(page.getByTestId('import-save')).toHaveText('Save 3 rows')
  await expect(page.getByTestId('import-save')).toBeDisabled()
  await expect(page.getByTestId('import-preview').locator('input, textarea')).toHaveCount(0)
})
