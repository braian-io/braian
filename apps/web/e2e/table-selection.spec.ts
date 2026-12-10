// Table selection, shift-range fetch, and Select all matching scope.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { PRODUCTS_VIEW_ID } from './catalog-products-fixture'
import { openSignedIn } from './session'
import { mainTable, waitDetailReady } from './ui'

{
  // Former e2e/row369-shift-range-fetch.spec.ts
  const RUN_COMPOSE_CAP = '018f3000-0000-7000-8000-0000000000ad'
  
  async function login(page: Page) {
    await openSignedIn(page)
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
  
  test('Shift+PageDown across unloaded pages selects the full count', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    const total = await ensureAtLeast(page, table, 210)

    await rows(page).first().click()
    await grid(page).focus()
    const pageDownSteps = Math.ceil((total - 1) / 10)
    for (let step = 0; step < pageDownSteps; step += 1) {
      await page.keyboard.press('Shift+PageDown')
    }
    await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`, { timeout: 60_000 })
  })

  test('Shift+click loads rows between the anchor and a row scrolled into view', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    await ensureAtLeast(page, table, 110)
    const list = rows(page)

    await list.nth(0).click()
    const target = list.nth(25)
    await target.scrollIntoViewIfNeeded()
    await expect(target).toBeVisible({ timeout: 60_000 })
    await target.click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-count')).toHaveText('26 selected', { timeout: 60_000 })
  })

  async function seedFilteredProducts(page: Page, prefix: string, count: number) {
    for (let index = 0; index < count; index += 1) {
      const number = `${prefix}-${String(index).padStart(3, '0')}`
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
    const table = mainTable(page)
    await expect.poll(async () => {
      const search = await page.request.get(`/v1/catalogs/product/search?q=${encodeURIComponent(prefix)}`)
      if (!search.ok()) return 0
      const body = (await search.json()) as { found?: number }
      return body.found ?? 0
    }, { timeout: 120_000 }).toBeGreaterThanOrEqual(count)
    await table.getByTestId('quick-filter').fill(prefix)
    await expect.poll(async () => {
      const text = await table.getByTestId('row-count').innerText()
      return Number(text.replace(/[^\d]/g, ''))
    }, { timeout: 120_000 }).toBeGreaterThanOrEqual(count)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    return table
  }

  test('Shift+click across an unloaded page selects every row in the range', async ({ page }) => {
    test.setTimeout(180_000)
    const stamp = Date.now()
    const prefix = `SYN-R370A-${stamp}`
    await openProducts(page)
    const total = 120
    const table = await seedFilteredProducts(page, prefix, total)
    const list = rows(page)

    await list.nth(0).click()
    await grid(page).focus()
    for (let step = 0; step < 11; step += 1) {
      await page.keyboard.press('PageDown')
    }
    const active = list.filter({ has: page.locator(':scope[aria-selected="true"]') }).last()
    await expect(active).toBeVisible({ timeout: 60_000 })
    await active.click({ modifiers: ['Shift'] })
    await expect.poll(async () => {
      const text = await table.getByTestId('table-selection-count').innerText()
      return Number(text.replace(/[^\d]/g, ''))
    }, { timeout: 60_000 }).toBeGreaterThan(100)
    expect(total).toBeGreaterThan(100)
  })

  test('Shift+click through the last row selects the full count', async ({ page }) => {
    test.setTimeout(180_000)
    const stamp = Date.now()
    const prefix = `SYN-R370B-${stamp}`
    await openProducts(page)
    const total = 120
    const table = await seedFilteredProducts(page, prefix, total)
    const list = rows(page)

    await list.nth(0).click()
    await grid(page).focus()
    await page.keyboard.press('End')
    const last = list.filter({ has: page.locator(':scope[aria-selected="true"]') }).last()
    await expect(last).toBeVisible({ timeout: 60_000 })
    await last.click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`, { timeout: 60_000 })
  })

  test('Delete pressed during a delayed shift range load waits and then confirms every row', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    const total = await ensureAtLeast(page, table, 210)
    let slowPage2 = true

    await page.route('**/v1/catalogs/**/search**', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue()
        return
      }
      if (slowPage2 && searchPage(route.request().url()) >= 2) {
        await new Promise((resolve) => setTimeout(resolve, 2_000))
      }
      await route.continue()
    })

    try {
      await rows(page).first().click()
      await grid(page).focus()
      await page.keyboard.press('Shift+End')
      await page.keyboard.press('Delete')
      await expect(page.getByTestId('delete-object-dialog')).toHaveCount(0)
      await expect(page.getByTestId('delete-object-dialog')).toBeVisible({ timeout: 60_000 })
      await expect(page.getByTestId('delete-object-counts')).toContainText(`${total} objects`)
      await page.getByTestId('cancel-delete-object').click()
      slowPage2 = false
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
}

{
  // Former e2e/row349-all-matching-scope.spec.ts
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
    await openSignedIn(page)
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
    await page.getByTestId('context-menu').locator('[data-command="object:open"]').click()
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
  
  test('Ask agent after Select all matching sends the all-matching scope', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    const total = await ensureAtLeast(page, table, PAGE_SIZE + 10)
    expect(total).toBeGreaterThan(PAGE_SIZE)

    await selectAllMatching(page, table)

    const ask = await routeAskAgent(page)
    try {
      await table.getByTestId('table-selection-ask-agent').click()
      await expect(page.getByTestId('agent-view').last()).toBeVisible({ timeout: 30_000 })
      const captured = ask.captured()
      expect(captured).toBeTruthy()
      expect(captured!.context.selectionAllMatching).toBe(true)
      expect(captured!.context.selectionTotal).toBe(total)
      expect(captured!.context.selection).toHaveLength(Math.min(total, 200))
      if (total > 200) {
        expect(captured!.context.selection).toHaveLength(200)
      }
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
}

{
  // Former e2e/row327a-table-selection.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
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
  
  async function rowTotal(table: Locator) {
    const text = await table.getByTestId('row-count').innerText()
    const total = Number(text.replace(/[^\d]/g, ''))
    expect(total).toBeGreaterThan(1)
    return total
  }
  
  test('shift range, ctrl toggle, checkbox, action bar, and detail hint', async ({ page }) => {
    test.setTimeout(120_000)
    const table = await openProducts(page)
    const list = rows(page)
  
    const firstBox = list.first().getByTestId('row-checkbox')
    await expect.poll(async () => firstBox.evaluate((element) => getComputedStyle(element).opacity)).toBe('0')
    await list.first().hover()
    await expect.poll(async () => firstBox.evaluate((element) => getComputedStyle(element).opacity)).toBe('1')
  
    await list.nth(0).click()
    await list.nth(2).click({ modifiers: ['Shift'] })
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(2)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(3)).toHaveAttribute('aria-selected', 'false')
    const thirdName = (await list.nth(2).locator('[data-column="name"]').innerText()).trim()
    await waitDetailReady(page)
    await expect(page.getByTestId('object-detail').locator('.detail-title strong')).toHaveText(thirdName)
    await expect(page.getByTestId('detail-selection-hint')).toHaveText('3 selected')
    await expect(table.getByTestId('table-selection-count')).toHaveText('3 selected')
  
    await list.nth(1).click({ modifiers: ['Control'] })
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'false')
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(2)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('detail-selection-hint')).toHaveText('2 selected')
    await expect.poll(async () => list.nth(3).getByTestId('row-checkbox').evaluate((element) => getComputedStyle(element).opacity)).toBe('1')
  
    await list.nth(0).click()
    await list.nth(3).getByTestId('row-checkbox').click()
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(3)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'false')
    await expect(table.getByTestId('table-selection-count')).toHaveText('2 selected')
  
    await list.nth(4).getByTestId('row-checkbox').click({ modifiers: ['Shift'] })
    for (const index of [0, 1, 2, 3, 4]) {
      await expect(list.nth(index)).toHaveAttribute('aria-selected', 'true')
    }
    await expect(table.getByTestId('table-selection-count')).toHaveText('5 selected')
    const rangedName = (await list.nth(4).locator('[data-column="name"]').innerText()).trim()
  
    await table.getByTestId('table-selection-clear').click()
    await expect(table.getByTestId('table-selection-bar')).toHaveCount(0)
    await expect(page.getByTestId('detail-selection-hint')).toHaveCount(0)
    await expect(page.getByTestId('object-detail').locator('.detail-title strong')).toHaveText(rangedName)
    await expect(table.locator('[data-testid="object-row"][aria-selected="true"]')).toHaveCount(0)
  
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-bar')).toBeVisible()
    await list.nth(2).click()
    await expect(table.getByTestId('table-selection-bar')).toHaveCount(0)
    await expect(list.nth(2)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'false')
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'false')
  })
  
  test('context menu keeps the selection and delete confirms every selected row', async ({ page }) => {
    test.setTimeout(120_000)
    await openProducts(page)
    const list = rows(page)
  
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await list.nth(1).click({ button: 'right' })
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('menuitem', { name: 'Delete…' }).click()
    await expect(page.getByTestId('delete-object-dialog')).toBeVisible()
    await expect(page.getByTestId('delete-object-counts')).toContainText('2 objects')
    await page.getByTestId('cancel-delete-object').click()
    await expect(page.getByTestId('delete-object-dialog')).toHaveCount(0)
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'true')
  
    await list.nth(3).click({ button: 'right' })
    await expect(list.nth(3)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'false')
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'false')
    await page.keyboard.press('Escape')
  })
  
  test('Shift+End selects every row across pages', async ({ page }) => {
    test.setTimeout(120_000)
    const table = await openProducts(page)
    let total = await rowTotal(table)
    // The isolated seed is about 60 products, one page. A second and third page
    // are what make Shift+End skip rows that are not mounted yet.
    if (total <= 200) {
      const stamp = Date.now()
      const extra = 210 - total
      for (let index = 0; index < extra; index += 1) {
        const number = `SYN-RANGE-${stamp}-${index}`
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
      }).toBeGreaterThan(200)
      total = await rowTotal(table)
    }
    await rows(page).first().click()
    await grid(page).focus()
    await page.keyboard.press('Shift+End')
    await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`)
  })
  
  test('Ctrl+A selects loaded rows, then Select all matching selects the filter total', async ({ page }) => {
    test.setTimeout(120_000)
    const table = await openProducts(page)
    const total = await rowTotal(table)
    await rows(page).first().click()
    await grid(page).focus()
    await page.keyboard.press('Control+a')
    const banner = table.getByTestId('select-all-matching')
    await expect(banner).toHaveText(`Select all ${total} matching`)
    await banner.click()
    await expect(banner).toHaveCount(0, { timeout: 30_000 })
    await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`)
  })
  
  test('selection clears when the search changes and when the tree node changes', async ({ page }) => {
    test.setTimeout(120_000)
    const table = await openProducts(page)
    const list = rows(page)
  
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-bar')).toBeVisible()
    await table.getByTestId('quick-filter').fill('zzz-no-match')
    await expect(table.getByTestId('table-selection-bar')).toHaveCount(0)
    await expect(table.locator('[data-testid="object-row"][aria-selected="true"]')).toHaveCount(0)
  
    await table.getByTestId('quick-filter').fill('')
    await expect(list.first()).toBeVisible({ timeout: 60_000 })
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-bar')).toBeVisible()
  
    const milk = page.getByRole('treeitem').filter({ hasText: /^Milk\b/ }).first()
    const cheese = page.getByRole('treeitem').filter({ hasText: /^Cheese\b/ }).first()
    await expect(milk).toBeVisible()
    const next = (await milk.getAttribute('aria-selected')) === 'true' ? cheese : milk
    await next.click()
    await expect(table.getByTestId('table-selection-bar')).toHaveCount(0)
    await expect(table.locator('[data-testid="object-row"][aria-selected="true"]')).toHaveCount(0)
  })
}
