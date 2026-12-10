// Table search stays local to the session and is not restored when a view reopens.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Browser, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { e2eStorageState, openSignedIn } from './session'
import { mainTable, paneWithTab } from './ui'

{
  // Former e2e/row229-search-isolation.spec.ts
  const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
  
  type WorkspaceView = {
    id: string
    type: string
    title: string
    pane?: string
    position?: number
    state: Record<string, unknown>
  }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  }
  
  async function createProductsWorkspace(page: Page): Promise<{ id: string; name: string; viewId: string }> {
    const id = crypto.randomUUID()
    const viewId = crypto.randomUUID()
    const suffix = id.slice(0, 8)
    const name = `Row229 search ${suffix}`
    const created = await page.request.post('/v1/workspaces', {
      data: {
        id,
        name,
        locked: false,
        share_token: `row229-search-${suffix}`,
        layout: { type: 'tabs', views: [viewId], active: 0 },
      },
    })
    expect(created.ok(), `create workspace ${created.status()}`).toBeTruthy()
    const view = await page.request.post('/v1/views', {
      data: {
        id: viewId,
        workspace_id: id,
        type: 'object_table',
        title: 'Products',
        pane: 'main',
        position: 0,
        state: {
          columns: ['number', 'name', 'status'],
          sort: 'number',
          object_type: PRODUCT_TYPE_ID,
          type_key: 'product',
        },
      },
    })
    expect(view.ok(), `create Products view ${view.status()}`).toBeTruthy()
    return { id, name, viewId }
  }
  
  async function reloadDock(page: Page) {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 })
    await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  }
  
  async function openWorkspaceTab(page: Page, name: string) {
    const tab = page.locator('nav.tabs button.tab').filter({ hasText: name }).first()
    await tab.click()
    await expect(tab).toHaveClass(/active/)
    const table = mainTable(page)
    await expect(table).toBeVisible({ timeout: 30_000 })
    await expect(table.getByTestId('quick-filter')).toHaveValue('')
    await expect(table.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
    return table
  }
  
  async function getView(page: Page, workspaceId: string, viewId: string): Promise<WorkspaceView> {
    const response = await page.request.get(`/v1/workspaces/${workspaceId}`)
    expect(response.ok()).toBeTruthy()
    const workspace = (await response.json()) as { views: WorkspaceView[] }
    const view = workspace.views.find((item) => item.id === viewId)
    if (!view) throw new Error(`workspace ${workspaceId} has no view ${viewId}`)
    return view
  }
  
  async function storedTableFilter(page: Page, workspaceId: string, viewId: string): Promise<string> {
    const view = await getView(page, workspaceId, viewId)
    const table = view.state.table as { filter?: string } | undefined
    return table?.filter ?? ''
  }
  
  /** Simulate an old client that only wrote toolbar search into state.table.filter. */
  async function poisonViewTableFilter(page: Page, workspaceId: string, viewId: string, filter: string) {
    const view = await getView(page, workspaceId, viewId)
    const state = view.state
    const table = { ...(state.table as Record<string, unknown> | undefined), filter }
    const poisoned = await page.request.post('/v1/views', {
      data: {
        id: viewId,
        workspace_id: workspaceId,
        type: view.type,
        title: view.title,
        pane: view.pane ?? 'main',
        position: view.position ?? 0,
        state: { ...state, table },
      },
    })
    expect(poisoned.ok(), `poison view ${poisoned.status()}`).toBeTruthy()
  }
  
  test('table search stays local per browser session', async ({ browser }) => {
    test.setTimeout(300_000)
    let workspaceId = ''
    let viewId = ''
    let workspaceName = ''
    const contexts: Array<Awaited<ReturnType<Browser['newContext']>>> = []
  
    try {
      const seed = await browser.newContext({
        storageState: e2eStorageState(),
        baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
      })
      contexts.push(seed)
      const seedPage = await seed.newPage()
      await login(seedPage)
      const workspace = await createProductsWorkspace(seedPage)
      workspaceId = workspace.id
      viewId = workspace.viewId
      workspaceName = workspace.name
      await seed.close()
  
      const contextA = await browser.newContext({
        storageState: e2eStorageState(),
        baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
      })
      const contextB = await browser.newContext({
        storageState: e2eStorageState(),
        baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
      })
      contexts.push(contextA, contextB)
      const pageA = await contextA.newPage()
      const pageB = await contextB.newPage()
      await login(pageA)
      await login(pageB)
  
      await reloadDock(pageA)
      await reloadDock(pageB)
      await openWorkspaceTab(pageA, workspaceName)
      await openWorkspaceTab(pageB, workspaceName)
  
      const termA = `ROW229-A-${Date.now()}`
      const termB = `ROW229-B-${Date.now() + 1}`
      const quickA = mainTable(pageA).getByTestId('quick-filter')
      const quickB = mainTable(pageB).getByTestId('quick-filter')
  
      await quickA.fill(termA)
      await expect(quickA).toHaveValue(termA)
      await expect(quickB).toHaveValue('')
  
      await quickB.fill(termB)
      await expect(quickB).toHaveValue(termB)
      await expect(quickA).toHaveValue(termA)
  
      const poison = `ROW229-POISON-${Date.now()}`
      await poisonViewTableFilter(pageB, workspaceId, viewId, poison)
      expect(await storedTableFilter(pageB, workspaceId, viewId)).toBe('')
  
      await reloadDock(pageA)
      await openWorkspaceTab(pageA, workspaceName)
  
      await quickA.fill(termA)
      await expect(quickA).toHaveValue(termA)
      await expect(mainTable(pageB).getByTestId('quick-filter')).toHaveValue(termB)
    } finally {
      for (const context of contexts) {
        try {
          await context.close()
        } catch {
          // Context may already be closed.
        }
      }
      if (workspaceId) {
        try {
          const dispose = await browser.newContext({
        storageState: e2eStorageState(),
        baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
      })
          const page = await dispose.newPage()
          await login(page)
          await page.request.delete(`/v1/workspaces/${workspaceId}`)
          await dispose.close()
        } catch {
          // Best-effort cleanup.
        }
      }
    }
  })
}

{
  // Former e2e/row242-search-reset.spec.ts
  const shots = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row242-shots')
  mkdirSync(shots, { recursive: true })
  
  const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
  
  type WorkspaceDetail = {
    id: string
    views: Array<{
      id: string
      type: string
      title: string
      state: { table?: { filter?: string } }
    }>
  }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  }
  
  async function getWorkspace(page: Page, id: string): Promise<WorkspaceDetail> {
    const response = await page.request.get(`/v1/workspaces/${id}`)
    expect(response.ok()).toBeTruthy()
    return (await response.json()) as WorkspaceDetail
  }
  
  /** Create a throwaway single-table Products workspace via the API so closing
   * and reopening a view never edits the canonical Products layout shared by
   * other specs. The seeded product rows feed the table, so no objects are
   * inserted. */
  async function createProductsWorkspace(
    page: Page,
  ): Promise<{ id: string; name: string; viewId: string }> {
    const id = crypto.randomUUID()
    const viewId = crypto.randomUUID()
    const suffix = id.slice(0, 8)
    const name = `Row242 search ${suffix}`
    const created = await page.request.post('/v1/workspaces', {
      data: {
        id,
        name,
        locked: false,
        share_token: `row242-search-${suffix}`,
        layout: { type: 'tabs', views: [viewId], active: 0 },
      },
    })
    expect(created.ok(), `create workspace ${created.status()}`).toBeTruthy()
  
    const view = await page.request.post('/v1/views', {
      data: {
        id: viewId,
        workspace_id: id,
        type: 'object_table',
        title: 'Products',
        pane: 'main',
        position: 0,
        state: {
          columns: ['number', 'name', 'status'],
          sort: 'number',
          object_type: PRODUCT_TYPE_ID,
          type_key: 'product',
        },
      },
    })
    expect(view.ok(), `create Products view ${view.status()}`).toBeTruthy()
    return { id, name, viewId }
  }
  
  async function openWorkspaceTab(page: Page, name: string) {
    const tab = page.locator('nav.tabs button.tab').filter({ hasText: name }).first()
    await tab.click()
    await expect(tab).toHaveClass(/active/)
    const table = mainTable(page)
    await expect(table).toBeVisible({ timeout: 30_000 })
    await expect(table.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
    return table
  }
  
  async function reloadDock(page: Page) {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 })
    await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  }
  
  async function waitForSearch(page: Page, text: string) {
    return page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/search') && response.url().includes(text) && response.ok(),
      { timeout: 30_000 },
    )
  }
  
  async function openClosedView(page: Page, title: string) {
    await page.keyboard.press('Control+k')
    const palette = page.getByTestId('command-palette')
    await expect(palette).toBeVisible()
    await palette.getByTestId('palette-input').fill('Open view')
    const root = palette.getByRole('option', { name: /^Open view/ }).first()
    await expect(root).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('palette-crumb')).toContainText('Open view ›')
    await palette.getByTestId('palette-input').fill(title)
    const option = palette.getByRole('option', { name: new RegExp(`^${title}`) }).first()
    await expect(option).toBeVisible()
    await option.click()
    await expect(palette).toHaveCount(0)
  }
  
  function productsTable(workspace: WorkspaceDetail) {
    return workspace.views.find((item) => item.type === 'object_table' && item.title === 'Products')
  }
  
  async function storedFilter(page: Page, workspaceId: string): Promise<string | undefined> {
    const workspace = await getWorkspace(page, workspaceId)
    return productsTable(workspace)?.state.table?.filter
  }
  
  test('Products search is not silently restored when the view is reopened', async ({ page }) => {
    // The budget covers an API-created Products workspace plus close/reopen and reload.
    test.setTimeout(300_000)
    await login(page)
  
    let workspaceId = ''
    try {
      const workspace = await createProductsWorkspace(page)
      workspaceId = workspace.id
      await reloadDock(page)
      const table = await openWorkspaceTab(page, workspace.name)
      const quick = table.getByTestId('quick-filter')
      const rows = table.getByTestId('object-row')
      const empty = table.getByTestId('object-table-empty')
      const view = productsTable(await getWorkspace(page, workspace.id))
      if (!view) throw new Error('workspace has no Products object table view')
      expect(view.id).toBe(workspace.viewId)
  
      // 1. An in-session query that matches nothing names itself and can be cleared.
      const noMatch = `ROW242-NO-MATCH-${Date.now()}`
      const noMatchSearch = waitForSearch(page, noMatch)
      await quick.fill(noMatch)
      await noMatchSearch
      await expect(empty).toBeVisible({ timeout: 30_000 })
      await expect(empty).toContainText(noMatch)
      const clear = table.getByTestId('clear-search')
      await expect(clear).toBeVisible()
      await page.screenshot({ path: `${shots}/row242-01-empty-state-named-query.png` })
  
      await clear.click()
      await expect(quick).toHaveValue('')
      await expect(rows.first()).toBeVisible({ timeout: 60_000 })
  
      // 2. A query long enough for the old 400 ms view save must not be stored.
      // The pause below is that debounce window: the filter must still be empty after it.
      const stale = `ROW242-STALE-${Date.now()}`
      const staleSearch = waitForSearch(page, stale)
      await quick.fill(stale)
      await staleSearch
      await expect(empty).toContainText(stale)
      await page.waitForTimeout(700)
      expect(await storedFilter(page, workspace.id)).toBe('')
  
      // Close and reopen the view: the box starts empty and the rows come back.
      await page.getByTestId(`close-tab-${view.id}`).click()
      await expect(page.locator(`[data-tab="${view.id}"]`)).toHaveCount(0)
      await openClosedView(page, view.title)
      const reopened = mainTable(page)
      await expect(reopened).toBeVisible({ timeout: 30_000 })
      await expect(reopened.getByTestId('quick-filter')).toHaveValue('')
      await expect(reopened.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: `${shots}/row242-02-reopened-full-table-empty-search.png` })
  
      // 3. Reload rehydrates the view row. A stale search must still not come back.
      // Use a fresh query: reusing `stale` here can be served from the React Query
      // cache, so no new /v1/catalogs/product/search request would ever arrive.
      // The pause is the old view-save debounce: a stored filter would be a failure.
      const reloadQuery = `ROW242-RELOAD-${Date.now()}`
      const reloadSearch = waitForSearch(page, reloadQuery)
      await reopened.getByTestId('quick-filter').fill(reloadQuery)
      await reloadSearch
      await expect(reopened.getByTestId('object-table-empty')).toContainText(reloadQuery)
      await page.waitForTimeout(700)
      expect(await storedFilter(page, workspace.id)).toBe('')
  
      await reloadDock(page)
      const afterReload = await openWorkspaceTab(page, workspace.name)
      await expect(afterReload.getByTestId('quick-filter')).toHaveValue('')
      await expect(afterReload.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
    } finally {
      if (workspaceId) {
        try {
          await page.request.delete(`/v1/workspaces/${workspaceId}`)
        } catch {
          // The page or context may already be gone; the run is isolated anyway.
        }
      }
    }
  })
  
  test('Products search is cleared by switching to another workspace and back', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
  
    let firstId = ''
    let secondId = ''
    try {
      const first = await createProductsWorkspace(page)
      firstId = first.id
      const second = await createProductsWorkspace(page)
      secondId = second.id
  
      await reloadDock(page)
      const firstTable = await openWorkspaceTab(page, first.name)
  
      const query = `ROW242-WORKSPACE-${Date.now()}`
      const search = waitForSearch(page, query)
      await firstTable.getByTestId('quick-filter').fill(query)
      await search
      const empty = firstTable.getByTestId('object-table-empty')
      await expect(empty).toBeVisible({ timeout: 30_000 })
      await expect(empty).toContainText(query)
  
      const secondTable = await openWorkspaceTab(page, second.name)
      await expect(secondTable.getByTestId('quick-filter')).toHaveValue('')
      await expect(secondTable.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
  
      const backTable = await openWorkspaceTab(page, first.name)
      await expect(backTable.getByTestId('quick-filter')).toHaveValue('')
      await expect(backTable.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
      expect(await storedFilter(page, first.id)).toBe('')
      await page.screenshot({ path: `${shots}/row242-03-after-workspace-switch.png` })
    } finally {
      for (const id of [firstId, secondId]) {
        if (!id) continue
        try {
          await page.request.delete(`/v1/workspaces/${id}`)
        } catch {
          // The page or context may already be gone; the run is isolated anyway.
        }
      }
    }
  })

  test('Products search is cleared by switching to another view tab in the pane and back', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    let workspaceId = ''
    try {
      const id = crypto.randomUUID()
      const productsViewId = crypto.randomUUID()
      const historyViewId = crypto.randomUUID()
      const suffix = id.slice(0, 8)
      const name = `Row356 viewtab ${suffix}`
      workspaceId = id
      const created = await page.request.post('/v1/workspaces', {
        data: {
          id,
          name,
          locked: false,
          share_token: `row356-viewtab-${suffix}`,
          layout: { type: 'tabs', views: [productsViewId, historyViewId], active: 0 },
        },
      })
      expect(created.ok(), `create workspace ${created.status()}`).toBeTruthy()
      const productsView = await page.request.post('/v1/views', {
        data: {
          id: productsViewId,
          workspace_id: id,
          type: 'object_table',
          title: 'Products',
          pane: 'main',
          position: 0,
          state: {
            columns: ['number', 'name', 'status'],
            sort: 'number',
            object_type: PRODUCT_TYPE_ID,
            type_key: 'product',
          },
        },
      })
      expect(productsView.ok(), `create Products view ${productsView.status()}`).toBeTruthy()
      const historyView = await page.request.post('/v1/views', {
        data: {
          id: historyViewId,
          workspace_id: id,
          type: 'history',
          title: 'History',
          pane: 'main',
          position: 1,
          state: {},
        },
      })
      expect(historyView.ok(), `create History view ${historyView.status()}`).toBeTruthy()

      await reloadDock(page)
      const table = await openWorkspaceTab(page, name)
      const pane = paneWithTab(page, 'Products')
      const quick = table.getByTestId('quick-filter')

      const query = `ROW356-VIEWTAB-${Date.now()}`
      const search = waitForSearch(page, query)
      await quick.fill(query)
      await search
      const empty = table.getByTestId('object-table-empty')
      await expect(empty).toBeVisible({ timeout: 30_000 })
      await expect(empty).toContainText(query)

      const historyTab = pane.locator('.pane-tab[data-view-type="history"]')
      await expect(historyTab).toBeVisible({ timeout: 30_000 })
      await historyTab.click()
      await expect(pane.getByTestId('history')).toBeVisible({ timeout: 30_000 })

      const productsTab = pane.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' })
      await productsTab.click()
      const reopened = pane.getByTestId('object-table')
      await expect(reopened).toBeVisible({ timeout: 30_000 })
      await expect(reopened.getByTestId('quick-filter')).toHaveValue('')
      await expect(reopened.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
    } finally {
      if (workspaceId) {
        try {
          await page.request.delete(`/v1/workspaces/${workspaceId}`)
        } catch {
          // The page or context may already be gone; the run is isolated anyway.
        }
      }
    }
  })
}
