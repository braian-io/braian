import { expect, type Locator, type Page } from '@playwright/test'
import { openSignedIn } from './session'

/** The pane that holds the named object table, not a peer table with the same test ids. */
export function paneWithTab(page: Page, title: string): Locator {
  return page.locator('section.pane').filter({
    has: page.locator('.pane-tab[data-view-type="object_table"]', { hasText: title }),
  }).first()
}

/** Main object table in a type workspace. Products is the default type workspace. */
export function mainTable(page: Page, title = 'Products'): Locator {
  return paneWithTab(page, title).getByTestId('object-table').first()
}

/** Pane host for a view id (`data-pane`). */
export function pane(page: Page, viewId: string): Locator {
  return page.locator(`[data-pane="${viewId}"]`)
}

/** Open the Products workspace tab and wait for the main object table. */
export async function openProducts(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()
}

export function rowByName(page: Page, name: RegExp | string) {
  return mainTable(page).getByTestId('object-row').filter({ hasText: name }).first()
}

export function rowFor(page: Page, id: string) {
  return page.locator(`#object-row-${id}`)
}

export async function filterTo(page: Page, text: string) {
  const filter = mainTable(page).getByTestId('quick-filter').first()
  await filter.fill(text)
  await expect(filter).toHaveValue(text)
}

export async function openSelections(page: Page) {
  await page.locator('.pane-tab', { hasText: 'Selections' }).first().click()
  await expect(page.getByTestId('assortment-list')).toBeVisible()
}

export async function focusProductsTable(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  await expect(page.locator('.pane.focused')).toBeVisible()
}

export async function openCatalogsTable(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: 'Catalogs' }).click()
  const table = page.getByTestId('catalogs-table-chrome')
  await expect(table).toBeVisible()
  return table
}

/** Open the header picker only after /v1/catalogs has returned source rows. */
export async function waitForCatalogs(page: Page) {
  await expect
    .poll(async () => {
      const response = await page.evaluate(async () => {
        const res = await fetch('/v1/catalogs', { credentials: 'include' })
        if (!res.ok) return [] as { key?: string }[]
        return (await res.json()) as { key?: string }[]
      })
      return Array.isArray(response) && response.some((row) => row.key === 'item')
    }, { timeout: 30_000 })
    .toBe(true)
}

export async function openFieldsPalette(page: Page) {
  await focusMainTable(page)
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Select fields')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('fields-mode')).toBeVisible()
}

export async function openAgentAsk(page: Page, prompt: string) {
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill(prompt)
  await page.keyboard.press('Control+j')
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
}

/** Sign in on the Products catalog URL used by the click-test follow-ups. */
export async function loginProducts(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.goto('/?ws=products&view=products&catalog=product')
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await expect(mainTable(page)).toBeVisible({ timeout: 60_000 })
}

/** Full Postgres body loaded; list preview and debounced nav have settled. */
export async function waitDetailReady(page: Page, detail = page.getByTestId('object-detail')) {
  await expect(detail).toBeVisible()
  await expect(detail).toHaveAttribute('data-detail-ready', 'true', { timeout: 60_000 })
}

/** Mirrors the server title stub (first five words) used in e2e under BRAIAN_AGENT_MOCK. */
export function agentTitleStubHint(text: string): string {
  return text.trim().split(/\s+/).slice(0, 5).join(' ')
}

/** Mirrors session_title_word_fallback (six words) on the server. */
export function agentWordFallbackHint(text: string): string {
  const words = text.trim().split(/\s+/)
  if (words.length <= 6) return words.join(' ')
  return `${words.slice(0, 6).join(' ')}…`
}

export function agentPaneTab(page: Page, sessionTitle?: string, which: 'first' | 'last' = 'last') {
  let tabs = page.locator('.pane-tab[data-view-type="agent"]')
  if (sessionTitle) {
    const hint = agentTitleStubHint(sessionTitle)
    const escaped = hint.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    tabs = page.locator(`.pane-tab[data-view-type="agent"][title*="${escaped}"]`)
  } else {
    tabs = tabs.filter({ hasText: /^Agent$/ })
  }
  return which === 'first' ? tabs.first() : tabs.last()
}

export function agentSessionView(page: Page, needle: string) {
  const escaped = needle.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const heading = page.getByTestId('agent-session-title')
  return page.getByTestId('agent-view').filter({
    has: heading.filter({ hasText: needle }).or(page.locator(`[data-testid="agent-session-title"][title*="${escaped}"]`)),
  }).last()
}

export function agentSessionViewByFullPrompt(page: Page, fragment: string) {
  return agentSessionView(page, fragment)
}

/** Close every open agent pane tab so layout reset can paint the catalog again. */
export async function closeAllAgentTabs(page: Page) {
  for (let guard = 0; guard < 16; guard += 1) {
    const tabs = page.locator('.pane-tab[data-view-type="agent"]')
    const count = await tabs.count()
    if (count === 0) return
    const tab = tabs.first()
    await tab.hover({ timeout: 3_000 }).catch(() => undefined)
    await tab.getByRole('button', { name: 'Close tab' }).click({ timeout: 3_000 }).catch(() => undefined)
    if ((await tabs.count()) >= count) {
      await page.keyboard.press('Control+j').catch(() => undefined)
    }
  }
}

const PRODUCTS_SHARE_TOKEN = 'braian-type-product'

/** Panes that host a Products (or named type) object table — not dock tabs. */
export function productsTablePanes(page: Page, title = 'Products'): Locator {
  return page.locator('section.pane').filter({
    has: page.locator('.pane-tab[data-view-type="object_table"]', { hasText: title }),
  })
}

export async function resetProductsLayout(page: Page, title = 'Products') {
  await closeAllAgentTabs(page).catch(() => undefined)
  await page.getByTestId('discard-draft').first().click({ timeout: 2_000 }).catch(() => undefined)
  await page.evaluate(() => sessionStorage.setItem('braian.layout.suppressFlush', '1'))
  const listed = await page.request.get('/v1/workspaces')
  expect(listed.ok()).toBeTruthy()
  const body = (await listed.json()) as {
    workspaces: Array<{ id: string; name: string; share_token?: string | null }>
  }
  const workspace = body.workspaces.find(
    (item) => item.share_token === PRODUCTS_SHARE_TOKEN || item.name === title,
  )
  if (!workspace) throw new Error(`missing canonical ${title} workspace`)
  const me = await page.request.get('/v1/me')
  const userId = ((await me.json()) as { user_id?: string }).user_id
  if (userId) {
    await page.evaluate((key) => localStorage.removeItem(key), `braian.layout.${userId}.default.${workspace.id}`)
  }
  const deleted = await page.request.delete(`/v1/workspaces/${workspace.id}/state?environment=default`)
  expect(deleted.ok() || deleted.status() === 204).toBeTruthy()
  await page.reload()
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => sessionStorage.removeItem('braian.layout.suppressFlush'))
  await expect(productsTablePanes(page, title)).toHaveCount(1, { timeout: 60_000 })
  await showProductsInner(page, title)
}

async function showProductsInner(page: Page, title = 'Products') {
  await page.locator('nav.tabs').getByRole('button', { name: new RegExp(`^${title}`) }).click()
  const rows = mainTable(page, title).getByTestId('object-row')
  if (await rows.first().isVisible().catch(() => false)) return
  const pane = paneWithTab(page, title)
  const tab = pane.locator('.pane-tab[data-view-type="object_table"]', { hasText: title }).first()
  await tab.scrollIntoViewIfNeeded()
  await tab.click()
  await expect(rows.first()).toBeVisible({ timeout: 60_000 })
}

/** Workspace tab that holds a seeded object table. Article rows live in Items. */
export function demoWorkspaceName(tableTitle: string): string {
  return tableTitle === 'Articles' ? 'Items' : tableTitle
}

/**
 * Open the workspace that owns this table.
 * A peer pane titled Articles on Products is not that table.
 */
export async function openDemoWorkspace(page: Page, tableTitle: string) {
  const workspace = demoWorkspaceName(tableTitle)
  await page.locator('nav.tabs').getByRole('button', { name: new RegExp(`^${workspace}`) }).click()
}

/** Focus the Products table in the pane that owns the main object table. */
export async function showProducts(page: Page, title = 'Products') {
  await showProductsInner(page, title)
}

/** Draft links live in chat; review and save stay on the object table pane. */
export async function openAgentDraftInTable(page: Page, view: Locator, title = 'Products') {
  await view.getByTestId('agent-result-link').first().click({ timeout: 15_000 })
  await showProducts(page, title)
}

/**
 * Focus the main table before opening the Fields palette. The palette's fields
 * host is the last mounted object table, so a peer table would win; close the
 * peer and click the main row again before opening Fields.
 */
export async function focusMainTable(page: Page, title = 'Products'): Promise<Locator> {
  const table = mainTable(page, title)
  await expect(table).toBeVisible()
  const rows = table.getByTestId('object-row')
  await expect(rows.first()).toBeVisible()
  await rows.first().click()
  await expect(rows.first()).toHaveAttribute('aria-selected', 'true')

  // The Fields host is global and the last mounted object table wins. Close any
  // peer table before opening the palette, then click the selected main row
  // again so the main table publishes the host after the peer is gone.
  const objects = page.locator('section.pane').filter({
    has: page.locator('.pane-tab[data-view-type="object_table"]'),
  })
  const peer = objects
    .filter({ hasNot: page.locator('.pane-tab', { hasText: title }) })
    .first()
  if ((await peer.count()) > 0) {
    const peerTable = peer.getByTestId('object-table').first()
    const peerTab = peer.locator('.pane-tab[data-view-type="object_table"]').first()
    await peerTab.hover()
    await peerTab.getByRole('button', { name: 'Close tab' }).click()
    await expect(peerTable).toHaveCount(0)
  }
  await rows.first().click()
  await expect(rows.first()).toHaveAttribute('aria-selected', 'true')
  return table
}

/** Switch the theme through the user menu and wait until `<html data-theme>` follows. */
export async function setTheme(page: Page, theme: 'light' | 'dark') {
  const html = page.locator('html')
  if ((await html.getAttribute('data-theme')) !== theme) {
    await page.getByTestId('user-menu').click()
    await page.getByTestId('user-menu-theme').click()
  }
  await expect(html).toHaveAttribute('data-theme', theme)
}

function boxesOverlap(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width - 1 && a.x + a.width > b.x + 1 && a.y < b.y + b.height - 1 && a.y + a.height > b.y + 1
}

/** A notice may cover the detail pane. It must not cover a product or article list. */
export async function expectToastClearsLists(page: Page, toast: Locator) {
  const toastBox = await toast.boundingBox()
  expect(toastBox).toBeTruthy()
  const lists = page.locator('section.pane').filter({ has: page.locator('[data-view-type="object_table"]') })
  const count = await lists.count()
  for (let index = 0; index < count; index += 1) {
    const box = await lists.nth(index).boundingBox()
    if (!box || !toastBox) continue
    expect(boxesOverlap(toastBox, box), 'toast overlaps a list pane').toBe(false)
  }
  const detail = await page.locator('section.pane').filter({ has: page.locator('[data-view-type="object_detail"]') }).first().boundingBox()
  if (!detail || !toastBox) return
  expect(toastBox.x + 4).toBeGreaterThanOrEqual(detail.x)
  expect(toastBox.x + toastBox.width).toBeLessThanOrEqual(detail.x + detail.width + 4)
}
