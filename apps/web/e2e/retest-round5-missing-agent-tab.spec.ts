// QA retest round 5: Products workspace persisted with zero agent views and tabs.
import { expect, test, type Page, type Response } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, paneWithTab, productsTablePanes } from './ui'

const PRODUCT_SHARE = 'braian-type-product'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.locator('nav.tabs')).toBeVisible({ timeout: 60_000 })
}

async function productsWorkspaceId(page: Page): Promise<string> {
  const listed = await page.request.get('/v1/workspaces')
  expect(listed.ok()).toBeTruthy()
  const body = (await listed.json()) as {
    workspaces: Array<{ id: string; name: string; share_token?: string | null }>
  }
  const hit = body.workspaces.find((row) => row.share_token === PRODUCT_SHARE || row.name === 'Products')
  if (!hit) throw new Error('missing canonical Products workspace')
  return hit.id
}

/** Drop agent views and strip agent tabs from layout, matching demo after PR #499. */
async function persistProductsWithoutAgent(page: Page, workspaceId: string) {
  const workspace = await page.request.get(`/v1/workspaces/${workspaceId}`)
  expect(workspace.ok()).toBeTruthy()
  const body = (await workspace.json()) as {
    views?: Array<{ id: string; type: string }>
    layout?: { type: string; views?: string[]; children?: unknown[] }
  }
  const toDelete = (body.views ?? []).filter((view) => view.type === 'agent').map((view) => view.id)
  for (const id of toDelete) {
    const deleted = await page.request.delete(`/v1/views/${id}`)
    expect(deleted.ok() || deleted.status() === 404, `delete agent view ${deleted.status()}`).toBeTruthy()
  }
  const stripAgents = (node: typeof body.layout): typeof body.layout => {
    if (!node || typeof node !== 'object') return node
    if (node.type === 'tabs' && Array.isArray(node.views)) {
      return { ...node, views: node.views.filter((id) => !toDelete.includes(id)) }
    }
    if (Array.isArray(node.children)) {
      return { ...node, children: node.children.map((child) => stripAgents(child as typeof body.layout)) }
    }
    return node
  }
  const layout = stripAgents(body.layout)
  const saved = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
      name: 'Products',
      locked: true,
      share_token: PRODUCT_SHARE,
      layout,
    },
  })
  expect(saved.ok(), `rewrite Products layout ${saved.status()}`).toBeTruthy()
  const me = await page.request.get('/v1/me')
  const userId = ((await me.json()) as { user_id?: string }).user_id
  if (userId) {
    await page.evaluate(
      (key) => localStorage.removeItem(key),
      `braian.layout.${userId}.default.${workspaceId}`,
    )
  }
  await page.request.delete(`/v1/workspaces/${workspaceId}/state?environment=default`)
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

async function openProducts(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(productsTablePanes(page)).toHaveCount(1, { timeout: 60_000 })
  await expect(mainTable(page, 'Products').getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
}

async function agentTabCount(page: Page) {
  return page.locator('.pane-tab[data-view-type="agent"]').count()
}

test.describe('retest round 5 missing agent tab heal', () => {
  test('Products regains exactly one Agent tab after corrupted saved state', async ({ page }) => {
    test.setTimeout(240_000)
    await login(page)
    const workspaceId = await productsWorkspaceId(page)
    await persistProductsWithoutAgent(page, workspaceId)

    const errors = trackClientErrors(page)
    try {
      await page.reload()
      await openProducts(page)
      await expect.poll(() => agentTabCount(page)).toBe(1)
      const tab = page.locator('.pane-tab[data-view-type="agent"]').first()
      await expect(tab).toBeVisible()
      await expect(paneWithTab(page, 'Products')).toBeVisible()

      await page.reload()
      await openProducts(page)
      await expect.poll(() => agentTabCount(page)).toBe(1)
      expect(errors.bad, `no 4xx/5xx on /v1 during heal: ${JSON.stringify(errors.bad)}`).toEqual([])
    } finally {
      errors.stop()
    }
  })
})