import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { waitDetailReady } from './ui'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'

type LinkSides = Array<{ links?: Array<{ peer_id?: string }> }>

function peerLinkCount(sides: LinkSides | undefined, peerId: string) {
  let count = 0
  for (const side of sides ?? []) {
    for (const link of side.links ?? []) {
      if (link.peer_id === peerId) count += 1
    }
  }
  return count
}

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function setupWorkspace(page: Page, stamp: string) {
  const productKey = 'product'
  const articleKey = 'item'
  const productNumber = `RP-${stamp}`
  const articleNumber = `RA-${stamp}`

  const catalogs = (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{
    id?: string
    key?: string
  }>
  const productCatalog = catalogs.find((row) => row.key === productKey)
  const articleCatalog = catalogs.find((row) => row.key === articleKey)
  expect(productCatalog?.id, JSON.stringify(catalogs)).toBeTruthy()
  expect(articleCatalog?.id).toBeTruthy()

  const product = await page.request.post(`/v1/catalogs/${productKey}/objects`, {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: productNumber, name: { en: productNumber }, status: 'draft' },
    },
  })
  expect(product.ok(), await product.text()).toBeTruthy()
  const productId = (await product.json()).id as string
  const article = await page.request.post(`/v1/catalogs/item/objects`, {
    data: {
      type: 'article',
      groups: { food: 'bread' },
      values: { number: articleNumber, name: { en: articleNumber }, status: 'draft' },
    },
  })
  expect(article.ok(), await article.text()).toBeTruthy()
  const articleId = (await article.json()).id as string

  const productsId = crypto.randomUUID()
  const articlesId = crypto.randomUUID()
  const detailId = crypto.randomUUID()
  const name = `Catalog refs ${stamp}`
  const created = await page.request.post('/v1/workspaces', {
    data: {
      name,
      locked: false,
      share_token: `refs-${stamp}`,
      layout: {
        type: 'split',
        dir: 'horizontal',
        ratios: [0.34, 0.33, 0.33],
        children: [
          { type: 'tabs', views: [productsId], active: 0 },
          { type: 'tabs', views: [articlesId], active: 0 },
          { type: 'tabs', views: [detailId], active: 0 },
        ],
      },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const workspaceId = ((await created.json()) as { id: string }).id
  const views = [
    {
      id: productsId,
      type: 'object_table',
      title: 'Ref products',
      pane: 'left',
      position: 0,
      state: {
        columns: ['number', 'name', 'status'],
        sort: 'number',
        object_type: PRODUCT_TYPE_ID,
        type_key: 'product',
        catalogOverride: { catalogId: productCatalog?.id },
      },
    },
    {
      id: articlesId,
      type: 'object_table',
      title: 'Ref articles',
      pane: 'center',
      position: 0,
      state: {
        columns: ['number', 'name', 'status'],
        sort: 'number',
        object_type: ARTICLE_TYPE_ID,
        type_key: 'article',
        catalogOverride: { catalogId: articleCatalog?.id },
        source: { kind: 'peer', viewId: productsId, selection: 'row', linkType: 'product_articles' },
      },
    },
    {
      id: detailId,
      type: 'object_detail',
      title: 'Detail',
      pane: 'right',
      position: 0,
      state: {},
    },
  ]
  for (const view of views) {
    const response = await page.request.post('/v1/views', { data: { ...view, workspace_id: workspaceId } })
    expect(response.ok(), `${view.title} ${response.status()} ${await response.text()}`).toBeTruthy()
  }

  return {
    workspaceId,
    productKey,
    articleKey,
    productNumber,
    articleNumber,
    productId,
    articleId,
    productsId,
    articlesId,
    detailId,
    name,
  }
}

async function linkArticleFromDetail(page: Page, detailId: string, articleNumber: string) {
  const detail = page.locator(`[data-pane="${detailId}"]`).getByTestId('object-detail')
  await waitDetailReady(page, detail)
  await expect(detail.getByTestId('link-section').filter({ hasText: 'Articles' })).toBeVisible()
  const add = detail.getByTestId('add-link').first()
  await expect(add).toBeVisible()
  await add.click()
  const picker = page.getByTestId('link-picker')
  await expect(picker).toBeVisible()
  const search = picker.getByTestId('link-search')
  await search.fill(articleNumber)
  const option = picker.getByRole('option').filter({ hasText: articleNumber }).first()
  await expect(option).toBeVisible()
  await option.click()
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && /\/links$/.test(new URL(response.url()).pathname),
  )
  const dialog = page.getByTestId('link-create-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('link-create-confirm').click()
  const linkResponse = await created
  expect(linkResponse.ok(), await linkResponse.text()).toBeTruthy()
  await expect(dialog).toBeHidden()
  await expect(detail.getByTestId('link-row').filter({ hasText: articleNumber })).toBeVisible()
}

async function switchHeaderCatalog(page: Page, name: RegExp) {
  await expect.poll(async () => {
    const rows = (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{ key?: string }>
    return Array.isArray(rows) && rows.some((row) => row.key === 'item')
  }).toBe(true)
  const selector = page.getByTestId('catalog-selector')
  await selector.click()
  const menu = page.getByTestId('catalog-selector-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name }).click()
  await expect(selector).toContainText(name)
}

async function openRefsWorkspace(page: Page, name: string) {
  const tab = page.locator('nav.tabs button.tab', { hasText: name })
  await expect(tab).toBeVisible({ timeout: 60_000 })
  await tab.click()
  await expect(tab).toHaveClass(/active/)
  await expect(page.getByTestId('dock')).toBeVisible()
}

test('a peer view and detail follow a link into another catalog', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const stamp = Date.now().toString().slice(-6)
  const ctx = await setupWorkspace(page, stamp)

  await page.reload()
  await openRefsWorkspace(page, ctx.name)
  const products = page.locator(`[data-pane="${ctx.productsId}"]`)
  const articles = page.locator(`[data-pane="${ctx.articlesId}"]`)
  await expect(products.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })
  await products.getByTestId('quick-filter').first().fill(ctx.productNumber)
  const productRow = products.getByTestId('object-row').filter({ hasText: ctx.productNumber }).first()
  await expect(productRow).toBeVisible({ timeout: 30_000 })
  await productRow.click()

  await linkArticleFromDetail(page, ctx.detailId, ctx.articleNumber)

  await expect(articles.getByTestId('object-row').filter({ hasText: ctx.articleNumber }).first()).toBeVisible({
    timeout: 30_000,
  })
  const detail = page.locator(`[data-pane="${ctx.detailId}"]`)
  await expect(detail.getByTestId('object-detail')).toBeVisible({ timeout: 30_000 })
  await expect(detail.locator('.detail-id')).toHaveText(ctx.productNumber)
  await detail.getByTestId('link-open-peer').click()
  await expect(detail.locator('.detail-id')).toHaveText(ctx.articleNumber, { timeout: 30_000 })
  const opened = await page.evaluate(async (id) => {
    const res = await fetch(`/v1/objects/${id}`, { credentials: 'include' })
    return res.ok ? ((await res.json()) as { catalog?: string; type?: string }) : { catalog: '' }
  }, ctx.articleId)
  expect(opened.catalog).toBe(ctx.articleKey)
  expect(opened.type).toBe('article')

  await page.request.delete(`/v1/workspaces/${ctx.workspaceId}`)
})

test('deleting the referenced article cascades the link and trash restore brings both back', async ({ page }) => {
  test.setTimeout(240_000)
  await login(page)
  const stamp = Date.now().toString().slice(-6)
  const ctx = await setupWorkspace(page, stamp)

  try {
    await page.reload()
    await openRefsWorkspace(page, ctx.name)
    const products = page.locator(`[data-pane="${ctx.productsId}"]`)
    await expect(products.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })
    await products.getByTestId('quick-filter').first().fill(ctx.productNumber)
    const productRow = products.getByTestId('object-row').filter({ hasText: ctx.productNumber }).first()
    await expect(productRow).toBeVisible({ timeout: 30_000 })
    await productRow.click()

    await linkArticleFromDetail(page, ctx.detailId, ctx.articleNumber)

    const detail = page.locator(`[data-pane="${ctx.detailId}"]`).getByTestId('object-detail')
    await expect(detail.getByTestId('link-row').filter({ hasText: ctx.articleNumber })).toBeVisible()

    const deleted = await page.request.delete(`/v1/objects/${ctx.articleId}`)
    expect(deleted.ok(), await deleted.text()).toBeTruthy()

    await expect.poll(async () => {
      const res = await page.request.get(`/v1/objects/${ctx.productId}`)
      if (!res.ok()) return -1
      const body = (await res.json()) as { links?: LinkSides }
      return peerLinkCount(body.links, ctx.articleId)
    }).toBe(0)

    await page.reload()
    await openRefsWorkspace(page, ctx.name)
    const productsAfter = page.locator(`[data-pane="${ctx.productsId}"]`)
    await expect(productsAfter.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })
    await productsAfter.getByTestId('quick-filter').first().fill(ctx.productNumber)
    const productRowAfter = productsAfter
      .getByTestId('object-row')
      .filter({ hasText: ctx.productNumber })
      .first()
    await productRowAfter.click()
    const detailAfter = page.locator(`[data-pane="${ctx.detailId}"]`).getByTestId('object-detail')
    await waitDetailReady(page, detailAfter)
    await expect(detailAfter.getByTestId('link-row').filter({ hasText: ctx.articleNumber })).toHaveCount(0)

    await switchHeaderCatalog(page, /^Item$/)
    const catalogs = (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{
      id?: string
      key?: string
    }>
    const productCatalogId = catalogs.find((row) => row.key === 'product')?.id
    expect(productCatalogId).toBeTruthy()
    await expect(page.getByTestId('catalog-selector')).toContainText(/^Item$/)
    const stored = await page.request.get(`/v1/workspaces/${ctx.workspaceId}`)
    expect(stored.ok(), await stored.text()).toBeTruthy()
    expect(((await stored.json()) as { catalog?: { catalogId?: string } }).catalog?.catalogId).toBe(productCatalogId)
    await expect.poll(async () => {
      const res = await page.request.get('/v1/catalogs/item/trash')
      if (!res.ok()) return 0
      const body = (await res.json()) as { items?: Array<{ id: string }> }
      return (body.items ?? []).some((item) => item.id === ctx.articleId) ? 1 : 0
    }).toBe(1)

    await page.getByTestId('user-menu').click()
    await page.getByTestId('user-menu-trash').click()
    const trash = page.getByTestId('trash-table-chrome')
    await expect(trash).toBeVisible()
    await trash.getByTestId('quick-filter').fill(ctx.articleNumber)
    const trashRow = trash.locator('[data-testid="trash-row"]').filter({ hasText: ctx.articleNumber }).first()
    await expect(trashRow).toBeVisible({ timeout: 60_000 })
    await trashRow.click({ button: 'right' })
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Restore' }).click()
    await expect(trashRow).toHaveCount(0)

    await expect.poll(async () => (await page.request.get(`/v1/objects/${ctx.articleId}`)).status()).toBe(200)
    await expect.poll(async () => {
      const res = await page.request.get(`/v1/objects/${ctx.productId}`)
      if (!res.ok()) return -1
      const body = (await res.json()) as { links?: LinkSides }
      return peerLinkCount(body.links, ctx.articleId)
    }, { timeout: 60_000 }).toBe(1)

    await switchHeaderCatalog(page, /^Product$/i)
    await page.reload()
    await openRefsWorkspace(page, ctx.name)
    const productsRestored = page.locator(`[data-pane="${ctx.productsId}"]`)
    await productsRestored.getByTestId('quick-filter').first().fill(ctx.productNumber)
    const productRowRestored = productsRestored
      .getByTestId('object-row')
      .filter({ hasText: ctx.productNumber })
      .first()
    await productRowRestored.click()
    const detailRestored = page.locator(`[data-pane="${ctx.detailId}"]`).getByTestId('object-detail')
    await waitDetailReady(page, detailRestored)
    await expect(detailRestored.getByTestId('link-row').filter({ hasText: ctx.articleNumber })).toBeVisible({
      timeout: 60_000,
    })
  } finally {
    await page.request.delete(`/v1/workspaces/${ctx.workspaceId}`)
  }
})