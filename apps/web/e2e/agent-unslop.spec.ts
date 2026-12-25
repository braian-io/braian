// Agent pane header geometry, closed-run reopen, and Ctrl+J compose.
import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.locator('nav.tabs')).toBeVisible({ timeout: 60_000 })
}

async function openAgentAsk(page: Page, prompt: string) {
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill(prompt)
  await page.keyboard.press('Control+j')
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
}

function agentView(page: Page) {
  return page.getByTestId('agent-view').last()
}

async function cleanupDrafts(page: Page) {
  const cancel = page.getByRole('button', { name: 'Cancel' })
  if (await cancel.count()) await cancel.click({ timeout: 5_000 }).catch(() => undefined)
  await page.keyboard.press('Control+j').catch(() => undefined)
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

test('narrow Agent header keeps Done clear of the link icon', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Items/ }).click()
  const items = mainTable(page, 'Articles')
  await expect(items.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
  await items.getByTestId('object-row').first().click()
  await page.locator('nav.tabs').getByRole('button', { name: /Review/ }).click()
  await page.keyboard.press('Control+k')
  await page.getByTestId('palette-input').fill('Agents table')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('agents-table')).toBeVisible({ timeout: 30_000 })
  const marker = `unslop-done-${Date.now().toString().slice(-5)}`
  const prompt = `säg bara hej ${marker}`
  try {
    await openAgentAsk(page, prompt)
    const view = agentView(page)
    await expect(view).toBeVisible({ timeout: 30_000 })
    await expect(view.getByTestId('agent-status')).toHaveAttribute('data-status', 'done', { timeout: 30_000 })
    await expect(view.getByTestId('agent-status')).toHaveText('Done')
    const status = await view.getByTestId('agent-status').boundingBox()
    const mode = view.getByTestId('agent-mode')
    expect(status, 'Done status needs a layout box').toBeTruthy()
    if (await mode.count()) {
      const icon = await mode.boundingBox()
      expect(icon, 'background action needs a layout box').toBeTruthy()
      expect(boxesOverlap(status!, icon!), 'Done must not overlap the header action icon').toBe(false)
    }
    const actions = await view.locator('.agent-head-actions').boundingBox()
    if (actions) expect(boxesOverlap(status!, actions), 'Done must not overlap header actions').toBe(false)
  } finally {
    await cleanupDrafts(page)
  }
})

test('closed done run reopens from ?run=, Agents table, and Review', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  const products = mainTable(page, 'Products')
  await expect(products.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
  await products.getByTestId('object-row').first().click()
  const marker = `unslop-reopen-${Date.now().toString().slice(-5)}`
  const prompt = `byt namn på den här produkten till ${marker}`
  try {
    await openAgentAsk(page, prompt)
    const view = agentView(page)
    await expect(view).toBeVisible({ timeout: 30_000 })
    await expect(view.getByTestId('agent-status')).toHaveAttribute('data-status', 'done', { timeout: 30_000 })
    const runId = await view.getAttribute('data-run')
    expect(runId).toBeTruthy()
    const run = await page.request.get(`/v1/agent/runs/${runId}`)
    expect(run.ok(), await run.text()).toBeTruthy()
    const body = (await run.json()) as { title?: string; proposals?: Array<{ id: string }> }
    const proposalId = body.proposals?.[0]?.id
    expect(proposalId, 'rename run should create a proposal').toBeTruthy()
    const runTitle = String(body.title ?? '')
    const proposal = await page.request.get(`/v1/proposals/${proposalId}`)
    expect(proposal.ok(), await proposal.text()).toBeTruthy()
    const proposalBody = (await proposal.json()) as { rows?: Array<{ id: string }> }
    const rowIds = (proposalBody.rows ?? []).map((row) => row.id)
    expect(rowIds.length).toBeGreaterThan(0)
    const accepted = await page.request.post(`/v1/proposals/${proposalId}/accept`, { data: { rows: rowIds } })
    expect(accepted.ok(), await accepted.text()).toBeTruthy()

    await page.keyboard.press('Control+j')
    await expect(page.getByTestId('agent-view')).toHaveCount(0)

    await page.goto(`/?run=${runId}`)
    await expect(page.getByTestId('user-menu')).toBeVisible({ timeout: 60_000 })
    await expect(page.locator(`[data-testid="agent-view"][data-run="${runId}"]`)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator(`[data-testid="agent-view"][data-run="${runId}"]`).getByTestId('agent-chat-user')).toContainText(marker)

    await page.keyboard.press('Control+j')
    await expect(page.getByTestId('agent-view')).toHaveCount(0)
    await page.keyboard.press('Control+j')
    const compose = agentView(page)
    await expect(compose).toBeVisible({ timeout: 30_000 })
    await expect(compose.getByTestId('agent-chat-user').filter({ hasText: marker })).toHaveCount(0)
    await page.keyboard.press('Control+j')
    await expect(page.getByTestId('agent-view')).toHaveCount(0)

    await page.keyboard.press('Control+k')
    await page.getByTestId('palette-input').fill('Agents table')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('agents-table')).toBeVisible({ timeout: 30_000 })
    await page.getByTestId('agent-table-row').filter({ hasText: runTitle }).first().click()
    await expect(page.locator(`[data-testid="agent-view"][data-run="${runId}"]`)).toBeVisible({ timeout: 30_000 })

    await page.keyboard.press('Control+j')
    await expect(page.getByTestId('agent-view')).toHaveCount(0)
    const cancel = page.getByRole('button', { name: 'Cancel' })
    if (await cancel.count()) await cancel.click()
    await page.locator('nav.tabs').getByRole('button', { name: /Review/ }).click()
    await page.locator('.pane-tab').filter({ hasText: /^Proposals$/ }).first().click()
    await expect(page.getByTestId('proposal-list')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId(`proposal-row-${proposalId}`)).toBeVisible({ timeout: 30_000 })
    await page.getByTestId(`proposal-row-${proposalId}`).click()
    await expect(page.locator(`[data-testid="agent-view"][data-run="${runId}"]`)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('proposal-open-agent')).toBeVisible()
  } finally {
    await cleanupDrafts(page)
  }
})
