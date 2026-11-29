import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { mainTable } from './ui'

const RUN_COMPOSE_A = '018f3000-0000-7000-8000-0000000000ab'
const RUN_COMPOSE_B = '018f3000-0000-7000-8000-0000000000ac'

function runDetail(id: string) {
  return {
    id,
    title: 'Agent',
    status: 'waiting',
    mode: 'foreground',
    session_kind: 'own',
    hidden: false,
    tab_open: true,
    workspace_id: null,
    created_at: '2026-11-29T18:00:00Z',
    updated_at: '2026-11-29T18:00:00Z',
    messages: [],
    proposals: [],
  }
}

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
}

function products(page: Page) {
  return mainTable(page)
}

function rows(page: Page) {
  return products(page).getByTestId('object-row')
}

async function openProducts(page: Page) {
  await login(page)
  await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
  return products(page)
}

async function rowUuid(row: Locator) {
  const id = await row.getAttribute('id')
  expect(id).toMatch(/^object-row-/)
  return id!.slice('object-row-'.length)
}

test('Ask agent from the selection bar opens compose with every selected id', async ({ page }) => {
  test.setTimeout(120_000)
  const table = await openProducts(page)
  const list = rows(page)

  let captured: { messages: unknown[]; context: { focused?: string; selection?: Array<{ id: string }> } } | null = null
  const detail = runDetail(RUN_COMPOSE_A)
  await page.route('**/v1/agent/runs**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'POST' && url.pathname === '/v1/agent/runs') {
      captured = route.request().postDataJSON() as {
        messages: unknown[]
        context: { focused?: string; selection?: Array<{ id: string }> }
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detail),
      })
      return
    }
    const match = url.pathname.match(/^\/v1\/agent\/runs\/([0-9a-f-]{36})$/)
    if (route.request().method() === 'GET' && match?.[1] === RUN_COMPOSE_A) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detail),
      })
      return
    }
    await route.continue()
  })

  try {
    await list.nth(0).click()
    await list.nth(2).click({ modifiers: ['Shift'] })
    const unique = [await rowUuid(list.nth(0)), await rowUuid(list.nth(1)), await rowUuid(list.nth(2))]
    expect(new Set(unique).size).toBe(3)

    await expect(table.getByTestId('table-selection-bar')).toBeVisible()
    await table.getByTestId('table-selection-ask-agent').click()

    const agent = page.getByTestId('agent-view').last()
    await expect(agent).toBeVisible({ timeout: 30_000 })
    await expect(agent.getByTestId('agent-follow-up')).toBeVisible({ timeout: 15_000 })
    expect(captured).toBeTruthy()
    expect(captured!.messages).toEqual([])
    expect(captured!.context.selection?.map((row) => row.id).sort()).toEqual(unique.sort())
    expect(captured!.context.focused).toBeTruthy()
    await expect(page.getByTestId('agent-chat-user')).toHaveCount(0)
  } finally {
    await page.unroute('**/v1/agent/runs**').catch(() => undefined)
  }
})

test('Ask the agent from the row menu works for one selected row', async ({ page }) => {
  test.setTimeout(120_000)
  await openProducts(page)
  const list = rows(page)

  let captured: { messages: unknown[]; context: { selection?: Array<{ id: string }> } } | null = null
  const detail = runDetail(RUN_COMPOSE_B)
  await page.route('**/v1/agent/runs**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'POST' && url.pathname === '/v1/agent/runs') {
      captured = route.request().postDataJSON() as {
        messages: unknown[]
        context: { selection?: Array<{ id: string }> }
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detail),
      })
      return
    }
    const match = url.pathname.match(/^\/v1\/agent\/runs\/([0-9a-f-]{36})$/)
    if (route.request().method() === 'GET' && match?.[1] === RUN_COMPOSE_B) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detail),
      })
      return
    }
    await route.continue()
  })

  try {
    await list.nth(4).click()
    const rowId = await rowUuid(list.nth(4))
    await list.nth(4).click({ button: 'right' })
    await expect(page.getByTestId('context-menu')).toBeVisible()
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Ask the agent' }).click()
    const agent = page.getByTestId('agent-view').last()
    await expect(agent).toBeVisible({ timeout: 30_000 })
    await expect(agent.getByTestId('agent-follow-up')).toBeVisible({ timeout: 15_000 })
    expect(captured).toBeTruthy()
    expect(captured!.messages).toEqual([])
    expect(captured!.context.selection?.map((row) => row.id)).toEqual([rowId])
    await expect(page.getByTestId('agent-chat-user')).toHaveCount(0)
  } finally {
    await page.unroute('**/v1/agent/runs**').catch(() => undefined)
  }
})