// QA retest round 5: type workspace with zero agent views/tabs heals to one Agent tab.
import { expect, test, type Page, type Response } from '@playwright/test'
import { openSignedIn } from './session'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.locator('nav.tabs')).toBeVisible({ timeout: 60_000 })
}

/** Minimal Products-shaped type workspace with no agent view (post-PR-499 corruption). */
async function createTypeWorkspaceWithoutAgent(page: Page) {
  const workspaceId = crypto.randomUUID()
  const slug = workspaceId.slice(0, 8)
  const name = `Round5 heal ${slug}`
  const shareToken = `braian-type-product-round5-${slug}`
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
  const columns = ['number', 'name', 'type', 'status']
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
      state: { columns, sort: 'number', object_type: PRODUCT_TYPE_ID, type_key: 'product' },
    },
    {
      id: peer,
      type: 'object_table',
      title: 'Articles',
      pane: 'main',
      position: 3,
      state: {
        columns,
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
  return { workspaceId, name }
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

async function waitForAgentTab(page: Page, workspaceId: string) {
  await expect(page.getByTestId('layout-heal-loading')).toHaveCount(0, { timeout: 120_000 })
  await expect
    .poll(() => agentTabCount(page), { timeout: 90_000, intervals: [500, 1000, 2000] })
    .toBe(1)
  await expect.poll(async () => {
    const workspace = await page.request.get(`/v1/workspaces/${workspaceId}`)
    if (!workspace.ok()) return 0
    const body = (await workspace.json()) as { views?: Array<{ type: string }> }
    return body.views?.filter((view) => view.type === 'agent').length ?? 0
  }, { timeout: 90_000, intervals: [500, 1000, 2000] }).toBe(1)
}

test.describe('retest round 5 missing agent tab heal', () => {
  test('type workspace regains exactly one Agent tab when views were empty', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    const own = await createTypeWorkspaceWithoutAgent(page)

    const errors = trackClientErrors(page)
    try {
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })

      const createdView = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST'
          && response.url().includes('/v1/views')
          && response.ok(),
        { timeout: 90_000 },
      )
      await openWorkspaceTab(page, own.name)
      await createdView.catch(() => undefined)
      await waitForAgentTab(page, own.workspaceId)

      await page.reload()
      await openWorkspaceTab(page, own.name)
      await waitForAgentTab(page, own.workspaceId)
      expect(errors.bad, `no 4xx/5xx on /v1 during heal: ${JSON.stringify(errors.bad)}`).toEqual([])
    } finally {
      errors.stop()
      const deleted = await page.request.delete(`/v1/workspaces/${own.workspaceId}`)
      expect(deleted.ok() || deleted.status() === 404).toBeTruthy()
    }
  })
})