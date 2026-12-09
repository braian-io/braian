import { expect, test, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { PRODUCTS_VIEW_ID } from './catalog-products-fixture'
import { mainTable } from './ui'

const RUN_COMPOSE_CAP = '018f3000-0000-7000-8000-0000000000ad'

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

async function rowTotal(table: ReturnType<typeof products>) {
  const text = await table.getByTestId('row-count').innerText()
  const total = Number(text.replace(/[^\d]/g, ''))
  expect(total).toBeGreaterThan(1)
  return total
}

async function ensureAtLeast(page: Page, table: ReturnType<typeof products>, minimum: number) {
  let total = await rowTotal(table)
  if (total >= minimum) return total
  const stamp = Date.now()
  const extra = minimum - total
  for (let index = 0; index < extra; index += 1) {
    const number = `SYN-R369-${stamp}-${index}`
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

function searchPage(url: string): number {
  const parsed = new URL(url)
  const raw = parsed.searchParams.get('page') ?? parsed.searchParams.get('query[page]')
  if (raw) return Number(raw) || 1
  const match = url.match(/page=(\d+)/)
  return match ? Number(match[1]) : 1
}

test('a failed shift range load shows an error and blocks delete and set field', async ({ page }) => {
  test.setTimeout(180_000)
  const table = await openProducts(page)
  const total = await ensureAtLeast(page, table, 210)
  const setFieldPatches: string[] = []
  const deletePosts: string[] = []

  await page.route('**/v1/catalogs/**/search**', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    if (searchPage(route.request().url()) >= 2) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'forced shift range failure' }),
      })
      return
    }
    await route.continue()
  })
  await page.route('**/v1/objects/**', async (route) => {
    if (route.request().method() === 'PATCH') setFieldPatches.push(route.request().url())
    await route.continue()
  })
  await page.route('**/v1/catalogs/**/objects/**', async (route) => {
    if (route.request().method() === 'DELETE') deletePosts.push(route.request().url())
    await route.continue()
  })

  try {
    await rows(page).first().click()
    await grid(page).focus()
    await page.keyboard.press('Shift+End')
    // Delete while the range load is in flight (rangeWait), even if the bar has not painted yet.
    await page.keyboard.press('Delete')
    const rangeError = table.getByTestId('table-selection-range-error')
    await expect(rangeError).toBeVisible({ timeout: 30_000 })
    await expect(rangeError).toContainText('The full selection could not be loaded')
    await expect(rangeError).not.toContainText('forced shift range failure')
    await expect(rangeError).not.toContainText('Failed to fetch')
    await expect(page.getByTestId('delete-object-dialog')).toHaveCount(0)
    expect(deletePosts).toHaveLength(0)

    await page.reload()
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })

    await rows(page).first().click()
    await grid(page).focus()
    await page.keyboard.press('Shift+End')
    await page.evaluate((viewId) => {
      window.dispatchEvent(new CustomEvent('braian:request-set-field', { detail: { viewId, ids: [] } }))
    }, PRODUCTS_VIEW_ID)
    const rangeErrorAfterReload = table.getByTestId('table-selection-range-error')
    await expect(rangeErrorAfterReload).toBeVisible({ timeout: 30_000 })
    await expect(rangeErrorAfterReload).toContainText('The full selection could not be loaded')
    await expect(page.getByTestId('set-field-dialog')).toHaveCount(0)
    expect(setFieldPatches).toHaveLength(0)
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  } finally {
    await page.unroute('**/v1/catalogs/**/search**').catch(() => undefined)
    await page.unroute('**/v1/objects/**').catch(() => undefined)
    await page.unroute('**/v1/catalogs/**/objects/**').catch(() => undefined)
  }
})

test('aborted shift range search shows localized error text', async ({ page }) => {
  test.setTimeout(180_000)
  const table = await openProducts(page)
  await ensureAtLeast(page, table, 210)

  await page.route('**/v1/catalogs/**/search**', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    if (searchPage(route.request().url()) >= 2) {
      await route.abort('failed')
      return
    }
    await route.continue()
  })

  try {
    await rows(page).first().click()
    await grid(page).focus()
    await page.keyboard.press('Shift+End')
    const rangeError = table.getByTestId('table-selection-range-error')
    await expect(rangeError).toBeVisible({ timeout: 30_000 })
    await expect(rangeError).toContainText('The full selection could not be loaded')
    await expect(rangeError).not.toContainText('Failed to fetch')
  } finally {
    await page.unroute('**/v1/catalogs/**/search**').catch(() => undefined)
  }
})

test('shift range across unloaded pages selects the full count and Ask agent caps at 200', async ({ page }) => {
  test.setTimeout(180_000)
  const table = await openProducts(page)
  const total = await ensureAtLeast(page, table, 210)

  let captured: { context: { selection?: Array<{ id: string }>; selectionTotal?: number } } | null = null
  const detail = {
    id: RUN_COMPOSE_CAP,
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
  await page.route('**/v1/agent/runs**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'POST' && url.pathname === '/v1/agent/runs') {
      captured = route.request().postDataJSON() as {
        context: { selection?: Array<{ id: string }>; selectionTotal?: number }
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(detail),
      })
      return
    }
    const match = url.pathname.match(/^\/v1\/agent\/runs\/([0-9a-f-]{36})$/)
    if (route.request().method() === 'GET' && match?.[1] === RUN_COMPOSE_CAP) {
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
    await rows(page).first().click()
    await grid(page).focus()
    await page.keyboard.press('Shift+End')
    await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`, { timeout: 60_000 })
    await table.getByTestId('table-selection-ask-agent').click()
    const agent = page.getByTestId('agent-view').last()
    await expect(agent).toBeVisible({ timeout: 30_000 })
    expect(captured).toBeTruthy()
    expect(captured!.context.selection).toHaveLength(200)
    expect(captured!.context.selectionTotal).toBe(total)
    expect(total).toBeGreaterThan(200)
  } finally {
    await page.unroute('**/v1/agent/runs**').catch(() => undefined)
  }
})