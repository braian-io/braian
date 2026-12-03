import { expect, test, type Locator, type Page } from '@playwright/test'
import { MASTER_CATALOG_ID } from './catalog-products-fixture'
import { demoCredentials } from './demo'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'

const PRODUCTS_TOKEN = 'braian-type-product'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
}

async function resetProductsLayout(page: Page) {
  await page.evaluate(() => sessionStorage.setItem('braian.layout.suppressFlush', '1'))
  const listed = await page.request.get('/v1/workspaces')
  expect(listed.ok()).toBeTruthy()
  const body = (await listed.json()) as { workspaces: Array<{ id: string; share_token?: string | null }> }
  const row = body.workspaces.find((item) => item.share_token === PRODUCTS_TOKEN)
  if (!row) throw new Error('missing canonical Products workspace')
  const me = await page.request.get('/v1/me')
  const userId = ((await me.json()) as { user_id?: string }).user_id
  if (userId) {
    await page.evaluate((key) => localStorage.removeItem(key), `braian.layout.${userId}.default.${row.id}`)
  }
  const deleted = await page.request.delete(`/v1/workspaces/${row.id}/state?environment=default`)
  expect(deleted.ok() || deleted.status() === 204).toBeTruthy()
  await page.reload()
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => sessionStorage.removeItem('braian.layout.suppressFlush'))
  return row.id
}

async function openFoodStructure(page: Page, modifiers: { ctrl?: boolean } = {}) {
  await page.keyboard.press('Control+k')
  const palette = page.getByTestId('command-palette')
  await palette.getByTestId('palette-input').fill('open tree')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('palette-crumb')).toContainText('Open structure ›')
  await palette.getByTestId('palette-input').fill('food')
  if (modifiers.ctrl) {
    await page.keyboard.press('Control+Enter')
  } else {
    await page.keyboard.press('Enter')
  }
  await expect(palette).toHaveCount(0)
}

async function foodStructureTreeViewCount(page: Page, workspaceId: string) {
  const views = await page.request.get(`/v1/workspaces/${workspaceId}`)
  const body = (await views.json()) as { views?: Array<{ type: string; title?: string }> }
  return (body.views ?? []).filter((view) => view.type === 'structure_tree').length
}

test('Open structure from Ctrl+K shows the structure tree', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const workspaceId = await resetProductsLayout(page)
  try {
    await expect(page.getByTestId('structure-tree')).toBeVisible()
    await page.locator('.pane-tab[data-view-type="structure_tree"]').first().click()
    await page.keyboard.press('Control+Alt+w')
    await expect(page.getByTestId('structure-tree')).toHaveCount(0)

    await openFoodStructure(page)
    await expect(page.getByTestId('structure-tree')).toBeVisible({ timeout: 30_000 })
    expect(await foodStructureTreeViewCount(page, workspaceId)).toBe(1)
  } finally {
    await resetProductsLayout(page)
  }
})

test('Ctrl+Enter opens the structure tree to the right without duplicating views', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
  const workspaceId = await resetProductsLayout(page)
  try {
    await expect(page.getByTestId('structure-tree')).toBeVisible()

    const products = page.getByTestId('object-table').first()
    await expect(products).toBeVisible()
    await page.locator('[data-view-type="object_detail"]').first().click()

    await openFoodStructure(page, { ctrl: true })
    const trees = page.getByTestId('structure-tree')
    await expect(trees).toHaveCount(1, { timeout: 30_000 })
    expect(await foodStructureTreeViewCount(page, workspaceId)).toBe(1)

    const detailPane = page.locator('section.pane').filter({ has: page.locator('[data-view-type="object_detail"]') })
    const treePane = page.locator('section.pane').filter({ has: page.getByTestId('structure-tree') })
    await expect(detailPane).toBeVisible()
    await expect(treePane).toBeVisible()
    const detailBox = await detailPane.boundingBox()
    const treeBox = await treePane.boundingBox()
    if (!detailBox || !treeBox) throw new Error('missing pane boxes')
    expect(treeBox.x, 'structure tree opens in a pane to the right of Detail').toBeGreaterThan(detailBox.x + 40)

    await openFoodStructure(page, { ctrl: true })
    await expect(page.getByTestId('structure-tree')).toHaveCount(1)
    expect(await foodStructureTreeViewCount(page, workspaceId)).toBe(1)

    await expect(products).toBeVisible()
    await expect(page.locator('[data-view-type="object_detail"]').first()).toBeVisible()
  } finally {
    await resetProductsLayout(page)
  }
})

function pane(page: Page, viewId: string): Locator {
  return page.locator(`[data-pane="${viewId}"]`)
}

type SourceState = { kind?: string; viewId?: string; selection?: string }

async function viewSource(page: Page, workspaceId: string, viewId: string) {
  const response = await page.request.get(`/v1/workspaces/${workspaceId}`)
  expect(response.ok()).toBeTruthy()
  const body = (await response.json()) as {
    views?: Array<{ id?: string; type?: string; state?: { source?: SourceState } }>
  }
  return body.views?.find((view) => view.id === viewId)?.state?.source
}

test('opening Food links an unlinked Products table to that tree', async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)

  const workspaceId = crypto.randomUUID()
  const treeId = crypto.randomUUID()
  const productsId = crypto.randomUUID()
  const name = `Open structure ${workspaceId.slice(0, 8)}`
  const created = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
      name,
      locked: false,
      share_token: `open-structure-${workspaceId.slice(0, 8)}`,
      catalog: { catalogId: MASTER_CATALOG_ID },
      layout: { type: 'tabs', views: [productsId], active: 0 },
    },
  })
  expect(created.ok(), `create workspace ${created.status()}`).toBeTruthy()

  for (const view of [
    {
      id: treeId,
      type: 'structure_tree',
      title: 'Renamed pantry',
      pane: 'left',
      position: 0,
      state: { expanded: ['dairy'], structure_key: 'food' },
    },
    {
      id: productsId,
      type: 'object_table',
      title: 'Products',
      pane: 'center',
      position: 0,
      state: {
        columns: ['number', 'name', 'status'],
        sort: 'number',
        object_type: PRODUCT_TYPE_ID,
        type_key: 'product',
        source: { kind: 'all' },
      },
    },
  ]) {
    const response = await page.request.post('/v1/views', {
      data: { ...view, workspace_id: workspaceId },
    })
    expect(response.ok(), `create view ${view.type} ${response.status()}`).toBeTruthy()
  }

  try {
    await page.reload()
    await page.locator('nav.tabs').getByRole('button', { name: new RegExp(name) }).click()
    const products = pane(page, productsId)
    await expect(products.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })
    await expect(products.getByTestId('view-source-label')).toHaveText('All Products')
    expect(await viewSource(page, workspaceId, productsId)).toEqual({ kind: 'all' })
    await expect(pane(page, treeId)).toHaveCount(0)

    await openFoodStructure(page)

    await expect(pane(page, treeId).getByTestId('structure-tree')).toBeVisible({ timeout: 30_000 })
    await expect.poll(async () => viewSource(page, workspaceId, productsId), {
      message: 'Products source becomes a node peer of the opened Food tree',
      timeout: 30_000,
    }).toEqual({ kind: 'peer', viewId: treeId, selection: 'node' })
    await page.locator('.pane-tab').filter({ hasText: 'Products' }).click()
    await expect(pane(page, productsId).getByTestId('view-source-label')).toContainText('Renamed pantry', {
      timeout: 30_000,
    })
    const listed = await page.request.get(`/v1/workspaces/${workspaceId}`)
    const body = (await listed.json()) as { views?: Array<{ type?: string }> }
    expect(body.views?.filter((view) => view.type === 'structure_tree')).toHaveLength(1)
  } finally {
    await page.request.delete(`/v1/workspaces/${workspaceId}`)
  }
})