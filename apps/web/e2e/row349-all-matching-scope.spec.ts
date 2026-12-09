import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { mainTable } from './ui'

const RUN_COMPOSE = '018f3000-0000-7000-8000-0000000000cf'
const PAGE_SIZE = 100

function runDetail() {
  return {
    id: RUN_COMPOSE,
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

function grid(page: Page) {
  return products(page).locator('.grid').first()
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

async function rowTotal(table: Locator) {
  const text = await table.getByTestId('row-count').innerText()
  const total = Number(text.replace(/[^\d]/g, ''))
  expect(total).toBeGreaterThan(1)
  return total
}

async function ensureAtLeast(page: Page, table: Locator, minimum: number) {
  let total = await rowTotal(table)
  if (total >= minimum) return total
  const stamp = Date.now()
  const extra = minimum - total
  for (let index = 0; index < extra; index += 1) {
    const number = `SYN-R349-${stamp}-${index}`
    const response = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: 'product',
        groups: { food: 'bread' },
        values: { number, name: { en: number }, status: 'draft' },
      },
    })
    expect(response.ok(), await response.text()).toBeTruthy()
  }
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
  await expect.poll(async () => {
    const text = await table.getByTestId('row-count').innerText()
    return Number(text.replace(/[^\d]/g, ''))
  }).toBeGreaterThanOrEqual(minimum)
  return rowTotal(table)
}

async function selectAllMatching(page: Page, table: Locator) {
  const total = await rowTotal(table)
  await rows(page).first().click()
  await grid(page).focus()
  await page.keyboard.press('Control+a')
  const banner = table.getByTestId('select-all-matching')
  await expect(banner).toHaveText(`Select all ${total} matching`)
  await banner.click()
  await expect(banner).toHaveCount(0, { timeout: 30_000 })
  await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`)
  return total
}

async function routeAskAgent(page: Page) {
  let captured: {
    context: {
      selection?: Array<{ id: string }>
      selectionTotal?: number
      selectionAllMatching?: boolean
    }
  } | null = null
  const detail = runDetail()
  await page.route('**/v1/agent/runs**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'POST' && url.pathname === '/v1/agent/runs') {
      captured = route.request().postDataJSON() as typeof captured
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detail),
      })
      return
    }
    const match = url.pathname.match(/^\/v1\/agent\/runs\/([0-9a-f-]{36})$/)
    if (route.request().method() === 'GET' && match?.[1] === RUN_COMPOSE) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detail),
      })
      return
    }
    await route.continue()
  })
  return {
    captured: () => captured,
    stop: () => page.unroute('**/v1/agent/runs**').catch(() => undefined),
  }
}

test('row click after Select all matching scopes Ask agent to that row only', async ({ page }) => {
  test.setTimeout(120_000)
  const table = await openProducts(page)
  const list = rows(page)
  await selectAllMatching(page, table)

  await list.nth(2).click()
  await expect(table.getByTestId('table-selection-bar')).toHaveCount(0)
  await expect(list.nth(2)).toHaveAttribute('aria-selected', 'true')
  const rowId = await rowUuid(list.nth(2))

  const ask = await routeAskAgent(page)
  try {
    await list.nth(2).click({ button: 'right' })
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Ask the agent' }).click()
    await expect(page.getByTestId('agent-view').last()).toBeVisible({ timeout: 30_000 })
    const captured = ask.captured()
    expect(captured).toBeTruthy()
    expect(captured!.context.selection?.map((row) => row.id)).toEqual([rowId])
    expect(captured!.context.selectionAllMatching).toBeFalsy()
  } finally {
    await ask.stop()
  }
})

test('Open from the row menu after Select all matching scopes Ask agent to that row only', async ({ page }) => {
  test.setTimeout(120_000)
  const table = await openProducts(page)
  const list = rows(page)
  await selectAllMatching(page, table)

  await list.nth(2).click({ button: 'right' })
  await page.getByTestId('context-menu').getByRole('menuitem', { name: /^Open/ }).click()
  await expect(table.getByTestId('table-selection-bar')).toHaveCount(0)
  await expect(list.nth(2)).toHaveAttribute('aria-selected', 'true')
  const rowId = await rowUuid(list.nth(2))

  const ask = await routeAskAgent(page)
  try {
    await list.nth(2).click({ button: 'right' })
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Ask the agent' }).click()
    await expect(page.getByTestId('agent-view').last()).toBeVisible({ timeout: 30_000 })
    const captured = ask.captured()
    expect(captured).toBeTruthy()
    expect(captured!.context.selection?.map((row) => row.id)).toEqual([rowId])
    expect(captured!.context.selectionAllMatching).toBeFalsy()
  } finally {
    await ask.stop()
  }
})

test('Ctrl+A after Select all matching scopes Ask agent to loaded rows only', async ({ page }) => {
  test.setTimeout(180_000)
  const table = await openProducts(page)
  const total = await ensureAtLeast(page, table, PAGE_SIZE + 10)
  expect(total).toBeGreaterThan(PAGE_SIZE)

  await selectAllMatching(page, table)

  await grid(page).focus()
  await page.keyboard.press('Control+a')
  await expect(table.getByTestId('select-all-matching')).toBeVisible()
  await expect(table.getByTestId('table-selection-count')).toHaveText(`${PAGE_SIZE} selected`)

  const ask = await routeAskAgent(page)
  try {
    await table.getByTestId('table-selection-ask-agent').click()
    await expect(page.getByTestId('agent-view').last()).toBeVisible({ timeout: 30_000 })
    const captured = ask.captured()
    expect(captured).toBeTruthy()
    expect(captured!.context.selectionAllMatching).toBeFalsy()
    expect(captured!.context.selection).toHaveLength(PAGE_SIZE)
  } finally {
    await ask.stop()
  }
})