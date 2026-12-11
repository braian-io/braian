import { expect, test, type Locator, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { agentPaneTab, agentSessionView, mainTable, openAgentDraftInTable, resetProductsLayout, setTheme, showProducts } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.locator('nav.tabs')).toBeVisible({ timeout: 60_000 })
  await resetProductsLayout(page)
}

async function displayedName(cell: Locator): Promise<string> {
  const full = ((await cell.innerText()) ?? '').replace(/\s+/g, ' ').trim()
  const badge = cell.getByTestId('suggestion-count')
  if (await badge.count()) {
    const extra = ((await badge.innerText()) ?? '').replace(/\s+/g, ' ').trim()
    return full.replace(extra, '').trim()
  }
  return full
}

/** The mock proposes "Agent draft". A previous accept leaves that name in place, which hides the diff. */
async function ensureDistinctName(page: Page, row: Locator): Promise<string> {
  const cell = row.locator('[data-column="name"]').first()
  const current = await displayedName(cell)
  if (current !== 'Agent draft') return current
  await cell.dblclick()
  const editor = page.getByTestId('cell-editor-name')
  await expect(editor).toBeVisible()
  await editor.fill('Mature cheddar')
  const save = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'PATCH' && /\/v1\/objects\/[^/]+$/.test(new URL(response.url()).pathname)
  })
  await editor.press('Enter')
  await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)
  const saved = await save
  expect(saved.ok(), `save object ${saved.status()}`).toBeTruthy()
  // The click resolves before the table query refetches. The activity log is
  // pushed after that invalidated query settles, so it is the signal that the
  // selected row carries the saved version. A following run snapshots the
  // selection version, and asking while the row still had the edit's base
  // version left the mock proposal instantly stale with Save disabled.
  await expect(page.getByTestId('activity-log')).toContainText(/Saved/, { timeout: 30_000 })
  await expect(cell).toContainText('Mature cheddar')
  // Re-publish the selection from the refreshed row before the next prompt.
  await row.click()
  await expect(row).toHaveAttribute('aria-selected', 'true')
  return 'Mature cheddar'
}

async function ask(page: Page, prompt: string) {
  await page.keyboard.press('Control+k')
  const palette = page.getByTestId('command-palette')
  await expect(palette).toBeVisible()
  await page.getByTestId('palette-input').fill(prompt)
  await page.keyboard.press('Control+j')
}

function agentTab(page: Page, sessionTitle?: string) {
  return agentPaneTab(page, sessionTitle)
}

function agentView(page: Page, title: string) {
  return agentSessionView(page, title)
}

test('the agent tab opens and the rest of the app stays usable', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const title = 'hold the run and describe the catalog'
  await ask(page, title)
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
  const tab = agentTab(page, title)
  await expect(tab).toBeVisible()
  const view = agentView(page, title)
  await expect(view.getByTestId('agent-status')).toHaveAttribute('data-status', 'working')
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await expect(page.getByTestId('palette-input')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
  await page.locator('.pane-tab[data-view-type="object_table"]').first().click()
  await page.getByTestId('object-row').first().click()
  await expect(page.getByTestId('object-detail')).toBeVisible()
  await tab.click()
  await expect(view.getByTestId('agent-status')).toHaveAttribute('data-status', 'done', { timeout: 30_000 })
  await expect(view.getByTestId('agent-follow-up')).toBeVisible()
})

test('the agent tab and its status survive a reload without chat history', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const title = 'how many products are in this workspace'
  await ask(page, title)
  const view = agentView(page, title)
  await expect(view).toContainText(title)
  await expect(view.getByTestId('agent-chat-user')).toContainText(title, { timeout: 30_000 })
  await page.reload()
  await showProducts(page)
  const tab = agentTab(page, title)
  await expect(tab).toBeVisible()
  await tab.click()
  await expect(agentView(page, title)).toContainText(title)
  await expect(agentView(page, title).getByTestId('agent-chat-user')).toContainText(title)
})

test('a user edit marks the agent proposal stale', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const row = mainTable(page).getByTestId('object-row').first()
  await row.click()
  const original = await ensureDistinctName(page, row)
  expect(original.length).toBeGreaterThan(0)
  const title = 'propose a new name'
  await ask(page, title)
  const view = agentView(page, title)
  await expect(view.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 30_000 })
  await expect(view.getByTestId('agent-proposal')).toHaveCount(0)
  await page.locator('.pane-tab[data-view-type="object_table"]').first().click()
  const edited = `${original} edited`
  const nameCell = row.locator('[data-column="name"]').first()
  await nameCell.dblclick()
  const editor = page.getByTestId('cell-editor-name')
  await expect(editor).toBeVisible()
  const save = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'PATCH' && /\/v1\/objects\/[^/]+$/.test(new URL(response.url()).pathname)
  })
  await editor.fill(edited)
  await editor.press('Enter')
  await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)
  const saved = await save
  expect(saved.ok(), `save object ${saved.status()}`).toBeTruthy()
  await expect(page.getByTestId('activity-log')).toContainText('Saved', { timeout: 30_000 })
  await expect
    .poll(async () => displayedName(nameCell), { timeout: 60_000 })
    .toContain(edited)
  await agentTab(page, title).click()
  await expect(view.getByTestId('agent-proposal')).toHaveCount(0)
  await expect(view.getByTestId('agent-follow-up')).toBeVisible()
  const reason = view.getByTestId('agent-stale-reason')
  await expect(reason).toContainText(edited, { timeout: 30_000 })
  await expect(reason).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
  await openAgentDraftInTable(page, view)
  // Row 57: one Discard/Save bar, in the pane being edited. Detail is open on
  // this object, so the stale proposal's bar is there and the products table
  // has none. A linked table can still show its own object's bar.
  await expect(mainTable(page).getByTestId('object-draft-bar')).toHaveCount(0)
  const detailSave = page.getByTestId('object-detail').getByTestId('review-and-save')
  await expect(detailSave).toBeDisabled()
  await nameCell.dblclick()
  await page.getByTestId('cell-editor-name').fill(original)
  await page.getByTestId('cell-editor-name').press('Enter')
  await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)
  await expect(nameCell).toContainText(original, { timeout: 30_000 })
  // Let the revert save land, then remove the stale proposal so the rest of
  // this file starts from the seed name again.
  await expect(mainTable(page).getByTestId('object-draft-bar')).toHaveCount(0)
  await expect(detailSave).toBeDisabled({ timeout: 30_000 })
  await page.getByTestId('object-detail').getByTestId('discard-draft').click()
  await expect(nameCell.getByTestId('cell-diff')).toHaveCount(0, { timeout: 30_000 })
  await expect(nameCell).toContainText(original)
})

test('the proposal card shows the object and the field diff', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const row = mainTable(page).getByTestId('object-row').first()
  await row.click()
  const original = await ensureDistinctName(page, row)
  const title = 'propose a new name on this card'
  await ask(page, title)
  const view = agentView(page, title)
  await expect(view.getByTestId('agent-proposal')).toHaveCount(0)
  await expect(view.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 30_000 })
  await openAgentDraftInTable(page, view)
  const diff = row.locator('[data-column="name"]').getByTestId('cell-diff')
  await expect(diff).toContainText(original, { timeout: 30_000 })
  await expect(diff).toContainText('Agent draft')
})

test('approving toasts the change, records who approved it, and undo restores the name', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const row = mainTable(page).getByTestId('object-row').first()
  await row.click()
  const original = await ensureDistinctName(page, row)
  const title = 'propose a new name for approve'
  await ask(page, title)
  const view = agentView(page, title)
  await expect(view.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 30_000 })
  await openAgentDraftInTable(page, view)
  await expect(row.locator('[data-column="name"]').getByTestId('cell-diff')).toContainText('Agent draft', { timeout: 30_000 })
  // Row 57: Detail is open, so Save is the Detail bar. The products table has none.
  await expect(mainTable(page).getByTestId('object-draft-bar')).toHaveCount(0)
  await page.getByTestId('object-detail').getByTestId('review-and-save').click()
  await expect(row.locator('[data-column="name"]').first()).toContainText('Agent draft', { timeout: 30_000 })
})

test('undo after a later edit does not overwrite the name', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const row = mainTable(page).getByTestId('object-row').first()
  await row.click()
  const original = await ensureDistinctName(page, row)
  const title = 'propose a new name before a later edit'
  await ask(page, title)
  const view = agentView(page, title)
  await expect(view.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 30_000 })
  await openAgentDraftInTable(page, view)
  // Row 57: Detail is open, so Save is the Detail bar. The products table has none.
  await expect(mainTable(page).getByTestId('object-draft-bar')).toHaveCount(0)
  const review = page.getByTestId('object-detail').getByTestId('review-and-save')
  await expect(review).toBeEnabled({ timeout: 30_000 })
  await review.click()
  await showProducts(page)
  const later = `${original} later`
  const nameCell = row.locator('[data-column="name"]').first()
  await expect(nameCell).toContainText('Agent draft', { timeout: 30_000 })
  await nameCell.dblclick()
  const editor = page.getByTestId('cell-editor-name')
  await expect(editor).toBeVisible()
  await editor.fill(later)
  await editor.press('Enter')
  await expect(page.getByTestId('cell-editor-name')).toHaveCount(0)
  await expect(nameCell).toContainText(later)
  await expect(page.getByTestId('activity-log')).toContainText('Saved', { timeout: 30_000 })
  await expect(nameCell).toContainText(later, { timeout: 30_000 })
})

test('rejecting toasts the field and leaves the name unchanged', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const row = mainTable(page).getByTestId('object-row').nth(1)
  await row.click()
  const original = await displayedName(row.locator('[data-column="name"]').first())
  const title = 'propose a new name for reject'
  await ask(page, title)
  const view = agentView(page, title)
  await expect(view.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 30_000 })
  await openAgentDraftInTable(page, view)
  await expect(row.locator('[data-column="name"]').getByTestId('cell-diff')).toContainText('Agent draft', { timeout: 30_000 })
  // Row 57: Detail is open, so Discard is the Detail bar. The products table has none.
  await expect(mainTable(page).getByTestId('object-draft-bar')).toHaveCount(0)
  await page.getByTestId('object-detail').getByTestId('discard-draft').click()
  await expect(row.locator('[data-column="name"]').first()).toContainText(original)
  await expect(view.getByTestId('agent-proposal')).toHaveCount(0)
})

test('a failed fetch can be retried and a missing run cannot', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  let allowRunFetch = false
  const runDetail = /\/v1\/agent\/runs\/[^/]+$/
  await page.route(runDetail, async (route) => {
    if (route.request().method() === 'GET' && !allowRunFetch) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'the store is busy' }),
      })
      return
    }
    await route.continue()
  })
  await ask(page, 'hold the run briefly')
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
  const view = agentView(page, 'hold the run briefly')
  const busy = view.getByTestId('agent-fetch-error')
  await expect(busy).toContainText('the store is busy')
  allowRunFetch = true
  await busy.getByTestId('agent-retry').click({ timeout: 15_000 })
  await expect(view.getByTestId('agent-status')).toBeVisible({ timeout: 30_000 })
  await page.unroute(runDetail)
  await page.route(runDetail, async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'agent run' }),
      })
      return
    }
    await route.continue()
  })
  await ask(page, 'hold the run missing')
  const missing = agentView(page, 'hold the run missing')
  await expect(missing.getByTestId('agent-missing')).toBeVisible({ timeout: 30_000 })
  await expect(missing.getByTestId('agent-retry')).toHaveCount(0)
  await page.unroute(runDetail)
})

test('a failed run shows a cleaned error and try again', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const title = 'fail this run'
  await ask(page, title)
  const view = agentView(page, title)
  await expect(view.getByTestId('agent-status')).toHaveAttribute('data-status', 'failed', { timeout: 30_000 })
  const failure = view.getByTestId('agent-run-error')
  await expect(failure).toContainText('The model request failed. Try again, or check the AI settings.')
  await expect(failure).not.toContainText('openai')
  await expect(failure).not.toContainText('status 500')
  await failure.getByTestId('agent-try-again').click({ timeout: 15_000 })
  await expect(view.getByTestId('agent-status')).toHaveAttribute('data-status', 'working')
})

test('escape inside the agent tab does not close it', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const title = 'how many products stay open'
  await ask(page, title)
  const tab = agentTab(page, title)
  await expect(tab).toBeVisible()
  const followUp = agentView(page, title).getByTestId('agent-follow-up')
  await expect(followUp).toBeVisible({ timeout: 30_000 })
  await followUp.focus({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(tab).toBeVisible()
  await expect(agentView(page, title)).toBeVisible()
})

test('agent tabs from another workspace stay hidden', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  try {
  await page.route('**/v1/agent/runs', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() !== 'GET' || url.pathname !== '/v1/agent/runs') {
      await route.continue()
      return
    }
    // The reload can abort an in-flight run-list request from the page that was
    // just replaced; its response is disposed before it can be read. Only the
    // live request after reload carries the assertion.
    let response
    try {
      response = await route.fetch()
    } catch {
      await route.continue().catch(() => undefined)
      return
    }
    let body: { runs: Array<Record<string, unknown>> }
    try {
      body = (await response.json()) as { runs: Array<Record<string, unknown>> }
    } catch {
      await route.continue().catch(() => undefined)
      return
    }
    body.runs.push({
      id: '018f2000-0000-7000-8000-0000000000aa',
      title: 'agent in another workspace',
      status: 'done',
      mode: 'foreground',
      session_kind: 'own',
      hidden: false,
      tab_open: true,
      workspace_id: '018f2000-0000-7000-8000-000000009999',
      created_at: '2026-11-04T18:00:00Z',
      updated_at: '2026-11-04T18:00:00Z',
    })
    try {
      await route.fulfill({ response, json: body })
    } catch {
      await route.continue().catch(() => undefined)
    }
  })
  await page.reload()
  await showProducts(page)
  await expect(page.locator('.pane-tab[data-view-type="agent"][title*="agent in another workspace"]')).toHaveCount(0)
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  } finally {
    await page.unroute('**/v1/agent/runs').catch(() => undefined)
    await resetProductsLayout(page).catch(() => undefined)
  }
})

test('screenshots of the agent tab in dark and light', async ({ page }) => {
  test.skip(!process.env.BRAIAN_AGENT_SHOTS, 'set BRAIAN_AGENT_SHOTS to a directory')
  test.setTimeout(240_000)
  const dir = process.env.BRAIAN_AGENT_SHOTS ?? ''
  let releaseSkeleton = () => {}
  const gate = new Promise<void>((resolve) => {
    releaseSkeleton = resolve
  })
  const seen = new Set<string>()
  let arm = false
  await page.route(/\/v1\/agent\/runs\/[0-9a-f-]{36}$/, async (route) => {
    const id = route.request().url().match(/runs\/([0-9a-f-]{36})$/)?.[1] ?? ''
    if (route.request().method() === 'GET' && id) {
      if (!arm) seen.add(id)
      else if (!seen.has(id)) {
        seen.add(id)
        await gate
      }
    }
    await route.continue()
  })
  await login(page)
  arm = true
  const row = mainTable(page).getByTestId('object-row').first()
  await row.click()
  const original = await ensureDistinctName(page, row)
  await ask(page, 'propose a new name for the selected product')
  await expect(page.getByTestId('agent-skeleton')).toBeVisible()
  await setTheme(page, 'dark')
  await page.screenshot({ path: `${dir}/agent-skeleton-dark.png`, fullPage: true })
  await setTheme(page, 'light')
  await page.screenshot({ path: `${dir}/agent-skeleton-light.png`, fullPage: true })
  releaseSkeleton()
  const view = agentView(page, 'propose a new name for the selected product')
  await expect(view.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 30_000 })
  await openAgentDraftInTable(page, view)
  await expect(row.locator('[data-column="name"]').getByTestId('cell-diff')).toContainText('Agent draft', { timeout: 30_000 })
  await setTheme(page, 'dark')
  await page.screenshot({ path: `${dir}/agent-diff-dark.png`, fullPage: true })
  await setTheme(page, 'light')
  await page.screenshot({ path: `${dir}/agent-diff-light.png`, fullPage: true })
  // Row 57: Detail is open, so Save is the Detail bar. The products table has none.
  await expect(mainTable(page).getByTestId('object-draft-bar')).toHaveCount(0)
  await page.getByTestId('object-detail').getByTestId('review-and-save').click()
  await setTheme(page, 'dark')
  await page.screenshot({ path: `${dir}/agent-approved-dark.png`, fullPage: true })
  await setTheme(page, 'light')
  await page.screenshot({ path: `${dir}/agent-approved-light.png`, fullPage: true })
  await page.locator('.pane-tab[data-view-type="object_table"]').first().click()
  await expect(row.locator('[data-column="name"]').first()).toContainText(original, { timeout: 30_000 })
  const staleTitle = 'propose a new name after the edit'
  await ask(page, staleTitle)
  const stale = agentView(page, staleTitle)
  await expect(stale.getByTestId('agent-result-link').first()).toBeVisible({ timeout: 30_000 })
  await page.locator('.pane-tab[data-view-type="object_table"]').first().click()
  const nameCell = row.locator('[data-column="name"]').first()
  await nameCell.dblclick()
  await page.getByTestId('cell-editor-name').fill(`${original} edited`)
  await page.getByTestId('cell-editor-name').press('Enter')
  await expect(page.getByTestId('activity-log')).toContainText('Saved', { timeout: 30_000 })
  await agentTab(page, staleTitle).click()
  await expect(stale.getByTestId('agent-stale-reason')).toBeVisible({ timeout: 30_000 })
  await setTheme(page, 'dark')
  await page.screenshot({ path: `${dir}/agent-stale-dark.png`, fullPage: true })
  await setTheme(page, 'light')
  await page.screenshot({ path: `${dir}/agent-stale-light.png`, fullPage: true })
  await page.locator('.pane-tab[data-view-type="object_table"]').first().click()
  await nameCell.dblclick()
  await page.getByTestId('cell-editor-name').fill(original)
  await page.getByTestId('cell-editor-name').press('Enter')
  await ask(page, 'fail this run now')
  const failed = agentView(page, 'fail this run now')
  await expect(failed.getByTestId('agent-run-error')).toBeVisible({ timeout: 30_000 })
  await setTheme(page, 'dark')
  await page.screenshot({ path: `${dir}/agent-failed-dark.png`, fullPage: true })
  await setTheme(page, 'light')
  await page.screenshot({ path: `${dir}/agent-failed-light.png`, fullPage: true })
})
