// QA retest round 6: seeded Agent view + tab_open run, personal layout omits Agent (post-PR-#501).
import { expect, test, type Page, type Response } from '@playwright/test'
import { openSignedIn } from './session'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.locator('nav.tabs')).toBeVisible({ timeout: 60_000 })
}

async function createPostPr501ProductsShape(page: Page) {
  const workspaceId = crypto.randomUUID()
  const slug = workspaceId.slice(0, 8)
  const name = `Round6 pr501 ${slug}`
  const shareToken = `braian-type-product-round6-${slug}`
  const agentViewId = crypto.randomUUID()
  const views = Array.from({ length: 8 }, () => crypto.randomUUID())
  const [tree, selections, main, peer, detail, graph, history, attributes] = views
  const layout = {
    type: 'split',
    dir: 'horizontal',
    ratios: [0.22, 0.78],
    children: [
      { type: 'tabs', views: [tree, selections], active: 0 },
      {
        type: 'split',
        dir: 'horizontal',
        ratios: [0.5, 0.5],
        children: [
          { type: 'tabs', views: [main], active: 0 },
          {
            type: 'split',
            dir: 'horizontal',
            ratios: [0.5, 0.5],
            children: [
              { type: 'tabs', views: [peer], active: 0 },
              { type: 'tabs', views: [detail, graph, history, attributes], active: 0 },
            ],
          },
        ],
      },
    ],
  }
  const created = await page.request.post('/v1/workspaces', {
    data: { id: workspaceId, name, locked: false, share_token: shareToken, layout },
  })
  expect(created.ok(), `create workspace ${created.status()}`).toBeTruthy()

  for (const view of [
    { id: tree, type: 'structure_tree', title: 'Structure', pane: 'left', position: 0, state: {} },
    { id: selections, type: 'assortment_list', title: 'Selections', pane: 'left', position: 1, state: {} },
    {
      id: main,
      type: 'object_table',
      title: 'Products',
      pane: 'main',
      position: 2,
      state: { columns: ['number', 'name', 'type', 'status'], sort: 'number', object_type: PRODUCT_TYPE_ID, type_key: 'product' },
    },
    {
      id: peer,
      type: 'object_table',
      title: 'Articles',
      pane: 'main',
      position: 3,
      state: {
        columns: ['number', 'name', 'type', 'status'],
        sort: 'number',
        object_type: ARTICLE_TYPE_ID,
        type_key: 'article',
        source: { kind: 'peer', viewId: main, selection: 'row' },
      },
    },
    { id: detail, type: 'object_detail', title: 'Detail', pane: 'main', position: 4, state: { language: 'en' } },
    { id: graph, type: 'graph', title: 'Graph', pane: 'main', position: 5, state: {} },
    { id: history, type: 'history', title: 'History', pane: 'main', position: 6, state: {} },
    { id: attributes, type: 'class_attributes', title: 'Group attributes', pane: 'main', position: 7, state: {} },
  ]) {
    const response = await page.request.post('/v1/views', {
      data: { ...view, workspace_id: workspaceId },
    })
    expect(response.ok(), `create view ${view.type} ${response.status()}`).toBeTruthy()
  }

  const compose = await page.request.post('/v1/agent/runs', {
    data: { messages: [], context: {}, workspace_id: workspaceId },
  })
  expect(compose.ok(), `compose run ${compose.status()}`).toBeTruthy()
  const agentRunId = ((await compose.json()) as { id: string }).id
  const agentView = await page.request.post('/v1/views', {
    data: {
      id: agentViewId,
      workspace_id: workspaceId,
      type: 'agent',
      title: 'Agent',
      pane: 'main',
      position: 8,
      state: { run_id: agentRunId },
    },
  })
  expect(agentView.ok(), `create agent view ${agentView.status()}`).toBeTruthy()
  const linked = await page.request.patch(`/v1/agent/runs/${agentRunId}`, {
    data: { view_id: agentViewId, tab_open: true },
  })
  expect(linked.ok(), `link run ${linked.status()}`).toBeTruthy()

  const me = await page.request.get('/v1/me')
  expect(me.ok()).toBeTruthy()
  const userId = ((await me.json()) as { user_id?: string }).user_id
  expect(userId).toBeTruthy()
  const personal = await page.request.put(`/v1/workspaces/${workspaceId}/state`, {
    data: {
      environment: 'default',
      document: {
        id: workspaceId,
        title: name,
        layout,
      },
    },
  })
  expect(personal.ok(), `personal layout ${personal.status()}`).toBeTruthy()

  return { workspaceId, name, agentViewId, agentRunId }
}

function trackClientErrors(page: Page) {
  const bad: Array<{ method: string; url: string; status: number }> = []
  const onResponse = (response: Response) => {
    const status = response.status()
    if (status < 400) return
    const url = response.url()
    if (!url.includes('/v1/')) return
    bad.push({ method: response.request().method(), url, status })
  }
  page.on('response', onResponse)
  return {
    bad,
    stop: () => page.off('response', onResponse),
  }
}

async function openWorkspaceTab(page: Page, name: string) {
  const tab = page.locator('nav.tabs').getByRole('button', { name: new RegExp(`^${name}`) })
  await tab.click()
  await expect(tab).toHaveClass(/active/)
  await expect(page.locator('section.pane .pane-tab[data-view-type="object_table"]', { hasText: 'Products' }).first())
    .toBeVisible({ timeout: 60_000 })
}

async function agentTabCount(page: Page) {
  return page.locator('.pane-tab[data-view-type="agent"]').count()
}

test.describe('retest round 6 PR-501 agent tab heal', () => {
  test('personal layout without Agent docks seeded tab_open compose run', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    const own = await createPostPr501ProductsShape(page)

    const errors = trackClientErrors(page)
    try {
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
      await openWorkspaceTab(page, own.name)
      await expect(page.getByTestId('layout-heal-loading')).toHaveCount(0, { timeout: 120_000 })
      await expect.poll(() => agentTabCount(page), { timeout: 90_000, intervals: [500, 1000, 2000] }).toBe(1)
      await page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT'
          && new URL(response.url()).pathname.includes('/state')
          && response.ok(),
        { timeout: 60_000 },
      ).catch(() => undefined)
      const agentTab = page.locator('.pane-tab[data-view-type="agent"]').first()
      await agentTab.click()
      await expect(page.getByTestId('agent-view')).toBeVisible({ timeout: 30_000 })

      await page.reload()
      await openWorkspaceTab(page, own.name)
      await expect(page.getByTestId('layout-heal-loading')).toHaveCount(0, { timeout: 120_000 })
      await expect.poll(() => agentTabCount(page), { timeout: 90_000, intervals: [500, 1000, 2000] }).toBe(1)

      const tabToClose = page.locator('.pane-tab[data-view-type="agent"]').first()
      await tabToClose.hover()
      await tabToClose.getByRole('button', { name: 'Close tab' }).click()
      await expect.poll(() => agentTabCount(page), { timeout: 30_000 }).toBe(0)
      const closed = await page.request.patch(`/v1/agent/runs/${own.agentRunId}`, { data: { tab_open: false } })
      expect(closed.ok()).toBeTruthy()

      await page.reload()
      await openWorkspaceTab(page, own.name)
      await expect(page.getByTestId('layout-heal-loading')).toHaveCount(0, { timeout: 120_000 })
      await expect.poll(() => agentTabCount(page), { timeout: 90_000, intervals: [500, 1000, 2000] }).toBe(0)

      expect(errors.bad, `no 4xx/5xx on /v1 during heal: ${JSON.stringify(errors.bad)}`).toEqual([])
    } finally {
      errors.stop()
      const deleted = await page.request.delete(`/v1/workspaces/${own.workspaceId}`)
      expect(deleted.ok() || deleted.status() === 404).toBeTruthy()
    }
  })
})