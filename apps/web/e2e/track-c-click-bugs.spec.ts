import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import {
  ITEM_CATALOG_ID,
  MASTER_CATALOG_ID,
  PRODUCTS_VIEW_ID,
  PRODUCTS_WORKSPACE_ID,
  setProductsViewCatalogOverride,
  waitForViewCatalogOverridePost,
} from './catalog-products-fixture'
import { mainTable, openDemoWorkspace, paneWithTab } from './ui'

const ITEMS_WORKSPACE_ID = '018f2000-0000-7000-8000-000000000005'
const PRODUCT = { key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014' }
const VIEW = {
  tree: '018f2000-0000-7000-8000-000000000301',
  products: '018f2000-0000-7000-8000-000000000302',
  articles: '018f2000-0000-7000-8000-000000000310',
  detail: '018f2000-0000-7000-8000-000000000303',
  graph: '018f2000-0000-7000-8000-000000000304',
}

type LayoutNode =
  | { type: 'tabs'; views: string[]; active: number }
  | { type: 'split'; dir: 'horizontal' | 'vertical'; ratios: number[]; children: LayoutNode[] }

const tabs = (view: string): LayoutNode => ({ type: 'tabs', views: [view], active: 0 })
const split = (dir: 'horizontal' | 'vertical', ratios: number[], children: LayoutNode[]): LayoutNode => ({
  type: 'split',
  dir,
  ratios,
  children,
})

const smallGraphLayout = split('horizontal', [0.13, 0.2, 0.2, 0.33, 0.14], [
  tabs(VIEW.tree),
  tabs(VIEW.products),
  tabs(VIEW.articles),
  tabs(VIEW.detail),
  tabs(VIEW.graph),
])

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function workspaceCatalog(page: Page, workspaceId: string) {
  const response = await page.request.get(`/v1/workspaces/${workspaceId}`)
  expect(response.ok(), await response.text()).toBeTruthy()
  const body = (await response.json()) as { catalog?: { catalogId?: string } }
  return body.catalog?.catalogId ?? null
}

async function workspaceIds(page: Page) {
  const response = await page.request.get('/v1/workspaces')
  expect(response.ok(), await response.text()).toBeTruthy()
  const body = (await response.json()) as { workspaces?: Array<{ id?: string }> }
  return (body.workspaces ?? []).map((row) => row.id).filter(Boolean).sort()
}

async function clearSessionCatalogs(page: Page) {
  await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('braian.session.catalog.')) sessionStorage.removeItem(key)
    }
  })
}

async function restoreProductsMaster(page: Page) {
  await clearSessionCatalogs(page)
  const current = await page.request.get(`/v1/workspaces/${PRODUCTS_WORKSPACE_ID}`)
  if (!current.ok()) return
  const ws = (await current.json()) as {
    name?: string
    locked?: boolean
    share_token?: string | null
    layout?: unknown
  }
  await page.request.post('/v1/workspaces', {
    data: {
      id: PRODUCTS_WORKSPACE_ID,
      name: ws.name ?? 'Products',
      locked: ws.locked ?? false,
      share_token: ws.share_token ?? undefined,
      layout: ws.layout ?? {},
      catalog: { catalogId: MASTER_CATALOG_ID },
    },
  })
  await setProductsViewCatalogOverride(page, null)
}

async function applySmallGraphLayout(page: Page) {
  const me = (await (await page.request.get('/v1/me')).json()) as { user_id?: string; id?: string }
  const userId = me.user_id ?? me.id ?? ''
  await page.evaluate(
    ({ user, id, next, focus }) => {
      sessionStorage.setItem('braian.layout.suppressFlush', '1')
      localStorage.setItem(
        `braian.layout.${user}.default.${id}`,
        JSON.stringify({
          document: { id, title: 'Products', layout: next, focus },
          savedAt: Date.now() + 60_000,
        }),
      )
    },
    { user: userId, id: PRODUCTS_WORKSPACE_ID, next: smallGraphLayout, focus: VIEW.graph },
  )
  await page.reload()
  await page.evaluate(() => sessionStorage.removeItem('braian.layout.suppressFlush'))
  await expect(page.getByTestId('dock')).toBeVisible()
}

async function waitGraph(page: Page) {
  const canvas = page.locator('canvas[data-testid=graph]')
  await expect(canvas).toBeVisible()
  await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
  await expect.poll(async () => canvas.getAttribute('data-settling'), { timeout: 60_000 }).not.toBe('true')
}

async function openProductGraphSheet(page: Page) {
  await applySmallGraphLayout(page)
  await openDemoWorkspace(page, 'Products')
  const pane = paneWithTab(page, 'Products')
  const source = pane.getByTestId('view-source-label')
  if ((await source.count()) > 0 && /unplaced/i.test((await source.innerText()) ?? '')) {
    await page.getByTestId('structure-tree').getByRole('button', { name: 'Food' }).click()
    await expect(source).not.toContainText(/unplaced/i)
  }
  await pane.getByTestId('quick-filter').fill(PRODUCT.key)
  const row = pane.getByTestId('object-row').filter({ hasText: PRODUCT.key }).first()
  await expect(row).toBeVisible()
  await row.click()
  if ((await page.locator('canvas[data-testid=graph]').count()) === 0) {
    const graphTab = page.locator('.pane-tab', { hasText: 'Graph' }).first()
    if ((await graphTab.count()) > 0) await graphTab.click()
  }
  await waitGraph(page)
  const node = page.getByTestId('graph-nodes').locator(`[data-node-id="object:${PRODUCT.id}"]`)
  await expect(node).toHaveCount(1)
  const x = Number(await node.getAttribute('data-x'))
  const y = Number(await node.getAttribute('data-y'))
  await page.mouse.click(x, y)
  await expect(page.getByTestId('graph-inspector')).toHaveAttribute('data-placement', 'sheet')
  await expect(page.getByTestId('graph-add-link')).toBeVisible()
}

test.afterEach(async ({ page }) => {
  try {
    await restoreProductsMaster(page)
  } catch {
    // Login may have failed; nothing to restore.
  }
})

test('header catalog switch stays on the open workspace and does not rewrite Items', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await setProductsViewCatalogOverride(page, null)
  const itemsBefore = await workspaceCatalog(page, ITEMS_WORKSPACE_ID)
  expect(itemsBefore).toBe(ITEM_CATALOG_ID)

  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(page.getByTestId('catalog-selector')).toContainText(/Product/i)
  await page.getByTestId('catalog-selector').click()
  await page.getByTestId('catalog-selector-menu').getByRole('menuitem', { name: /^Item$/ }).click()
  await expect(page.getByTestId('catalog-selector')).toContainText(/Item/i)
  expect(await workspaceCatalog(page, PRODUCTS_WORKSPACE_ID)).toBe(MASTER_CATALOG_ID)
  expect(await workspaceCatalog(page, ITEMS_WORKSPACE_ID)).toBe(ITEM_CATALOG_ID)

  await page.locator('nav.tabs').getByRole('button', { name: /^Items/ }).click()
  await expect(page.getByTestId('catalog-selector')).toContainText(/Item/i)
  expect(await workspaceCatalog(page, ITEMS_WORKSPACE_ID)).toBe(ITEM_CATALOG_ID)
  expect(await workspaceCatalog(page, PRODUCTS_WORKSPACE_ID)).toBe(MASTER_CATALOG_ID)
})

test('Ctrl+K Switch catalog overrides the focused view and does not create a workspace', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  await setProductsViewCatalogOverride(page, null)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  const before = await workspaceIds(page)
  const created: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().includes('/v1/workspaces')) return
    const body = request.postDataJSON() as { id?: string } | null
    if (!body?.id) created.push(request.url())
  })

  const viewSave = waitForViewCatalogOverridePost(page, ITEM_CATALOG_ID)
  await page.keyboard.press('Control+K')
  await page.getByTestId('palette-input').fill('Switch catalog')
  await page.keyboard.press('Enter')
  await page.getByTestId('command-palette').getByRole('option', { name: /^Item\b/ }).click()
  await viewSave

  expect(created).toEqual([])
  expect(await workspaceIds(page)).toEqual(before)
  expect(await workspaceCatalog(page, PRODUCTS_WORKSPACE_ID)).toBe(MASTER_CATALOG_ID)
  await expect(page.getByTestId('catalog-selector')).toContainText(/Product/i)
  const stored = await page.request.get(`/v1/workspaces/${PRODUCTS_WORKSPACE_ID}`)
  const ws = (await stored.json()) as {
    views?: { id?: string; state?: { catalogOverride?: { catalogId?: string } } }[]
  }
  const view = (ws.views ?? []).find((row) => row.id === PRODUCTS_VIEW_ID)
  expect(view?.state?.catalogOverride?.catalogId).toBe(ITEM_CATALOG_ID)
})

test('PROD-OAT search with Unplaced ranks the matching product first', async ({ page }) => {
  test.setTimeout(120_000)
  const stamp = Date.now().toString().slice(-6)
  const matchKey = `PROD-OAT-${stamp}`
  const decoyA = `QA215NPmw9ns${stamp}A`
  const decoyB = `QA215NPmw9ns${stamp}B`
  await login(page)

  const created: string[] = []
  for (const key of [decoyA, decoyB, matchKey]) {
    const response = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: 'product',
        values: { number: key, name: { en: key === matchKey ? `Organic oat drink ${stamp}` : `Decoy ${key}` }, status: 'draft' },
      },
    })
    expect(response.ok(), await response.text()).toBeTruthy()
    created.push(((await response.json()) as { id: string }).id)
  }

  try {
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    await expect(page.getByTestId('structure-tree')).toBeVisible({ timeout: 60_000 })
    await page.getByTestId('structure-tree').getByRole('treeitem', { name: /Unplaced/ }).click()
    const table = mainTable(page)
    await table.getByTestId('quick-filter').fill('PROD-OAT')
    await expect(table.getByTestId('object-row').filter({ hasText: /QA215NPmw9ns/ })).toHaveCount(0)
    await table.getByTestId('quick-filter').fill(matchKey)
    await expect(table.getByTestId('object-row').first()).toContainText(matchKey, { timeout: 30_000 })
    const first = ((await table.getByTestId('object-row').first().innerText()) ?? '').trim()
    expect(first).toContain(matchKey)
    expect(first).not.toMatch(/QA215/)

    const unplaced = await page.request.get(
      `/v1/catalogs/product/search?q=${encodeURIComponent(matchKey)}&filter=${encodeURIComponent('type_key:=product && groups:=food:unplaced')}&sort=a_number:asc&lang=en`,
    )
    expect(unplaced.ok(), await unplaced.text()).toBeTruthy()
    const unplacedBody = (await unplaced.json()) as { hits?: Array<{ document?: { key?: string }; key?: string }> }
    const unplacedKeys = (unplacedBody.hits ?? []).map((hit) => hit.document?.key ?? hit.key ?? '')
    expect(unplacedKeys[0]).toBe(matchKey)
    expect(unplacedKeys.filter((key) => key.includes('QA215'))).toEqual([])

    const placed = await page.request.get(
      `/v1/catalogs/product/search?q=PROD-OAT&filter=${encodeURIComponent('type_key:=product && groups:=food:unplaced')}&sort=a_number:asc&lang=en`,
    )
    expect(placed.ok(), await placed.text()).toBeTruthy()
    const placedBody = (await placed.json()) as { hits?: Array<{ document?: { key?: string }; key?: string }> }
    const placedKeys = (placedBody.hits ?? []).map((hit) => hit.document?.key ?? hit.key ?? '')
    expect(placedKeys).not.toContain('PROD-OAT')
    expect(placedKeys.filter((key) => /QA215/.test(key))).toEqual([])

    const ranked = await page.request.get(
      '/v1/catalogs/product/search?q=PROD-OAT&filter=' + encodeURIComponent('type_key:=product') + '&sort=a_number:asc&lang=en',
    )
    expect(ranked.ok(), await ranked.text()).toBeTruthy()
    const rankedBody = (await ranked.json()) as { hits?: Array<{ document?: { key?: string }; key?: string }> }
    const rankedKeys = (rankedBody.hits ?? []).map((hit) => hit.document?.key ?? hit.key ?? '')
    expect(rankedKeys[0]).toBe('PROD-OAT')
  } finally {
    for (const id of created) {
      await page.request.delete(`/v1/catalogs/product/objects/${id}`).catch(() => undefined)
    }
  }
})

test('graph side sheet Add link opens the picker and can create a link', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  await openProductGraphSheet(page)

  await page.getByTestId('graph-add-link').click()
  const picker = page.getByTestId('link-picker')
  await expect(picker).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)

  const stamp = Date.now().toString().slice(-6)
  const articleKey = `TC407-${stamp}`
  const articleResponse = await page.request.post('/v1/catalogs/item/objects', {
    data: {
      type: 'article',
      groups: { food: 'cheese' },
      values: { number: articleKey, name: { en: articleKey }, status: 'draft' },
    },
  })
  expect(articleResponse.ok(), await articleResponse.text()).toBeTruthy()
  const articleId = ((await articleResponse.json()) as { id: string }).id
  let linkId = ''
  try {
    await expect.poll(async () => {
      const searched = await page.request.get(
        `/v1/catalogs/item/search?q=${encodeURIComponent(articleKey)}&filter=${encodeURIComponent('type_key:=article')}`,
      )
      if (!searched.ok()) return false
      const body = (await searched.json()) as { hits?: Array<{ key?: string; document?: { key?: string } }> }
      return (body.hits ?? []).some((hit) => (hit.document?.key ?? hit.key) === articleKey)
    }).toBe(true)

    await page.locator(`[data-tab="${VIEW.graph}"]`).click()
    await page.getByTestId('graph-add-link').focus()
    await page.keyboard.press('Control+K')
    await page.getByTestId('palette-input').fill('Add link')
    await page.getByTestId('command-palette').getByRole('option', { name: /^Add link/ }).click()
    await expect(picker).toHaveCount(1)
    await expect(picker).toBeVisible()
    await picker.getByTestId('link-search').fill(articleKey)
    await picker.getByRole('option').filter({ hasText: articleKey }).first().click()
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    const created = page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/links') && response.request().method() === 'POST',
    )
    await dialog.getByTestId('link-create-confirm').click()
    const body = (await (await created).json()) as { id?: string }
    linkId = String(body.id ?? '')
    await expect(dialog).toHaveCount(0)
  } finally {
    if (linkId) await page.request.delete(`/v1/catalogs/product/links/${linkId}`).catch(() => undefined)
    await page.request.delete(`/v1/catalogs/item/objects/${articleId}`).catch(() => undefined)
  }
})
