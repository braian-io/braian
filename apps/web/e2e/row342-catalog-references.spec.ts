import { expect, test, type Locator, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { waitDetailReady } from './ui'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function setupWorkspace(page: Page, stamp: string) {
  const productKey = `ref-p-${stamp}`
  const articleKey = `ref-a-${stamp}`
  const productNumber = `RP-${stamp}`
  const articleNumber = `RA-${stamp}`

  const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
    data: {
      steps: [
        {
          op: 'upsert_catalog',
          catalog: { key: productKey, name: `Ref products ${stamp}`, editable: true, type_key: 'product' },
        },
        {
          op: 'upsert_catalog',
          catalog: { key: articleKey, name: `Ref articles ${stamp}`, editable: true, type_key: 'article' },
        },
      ],
    },
  })
  expect(staged.ok(), await staged.text()).toBeTruthy()
  const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
  expect(saved.ok(), await saved.text()).toBeTruthy()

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
  const article = await page.request.post(`/v1/catalogs/${articleKey}/objects`, {
    data: {
      type: 'article',
      groups: { food: 'bread' },
      values: { number: articleNumber, name: { en: articleNumber }, status: 'draft' },
    },
  })
  expect(article.ok(), await article.text()).toBeTruthy()
  const articleId = (await article.json()).id as string

  const workspaceId = crypto.randomUUID()
  const productsId = crypto.randomUUID()
  const articlesId = crypto.randomUUID()
  const detailId = crypto.randomUUID()
  const name = `Catalog refs ${stamp}`
  const created = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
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

function articlesAddLink(page: Page, detail: Locator) {
  return detail
    .getByTestId('link-section')
    .filter({ has: page.locator('h3', { hasText: 'Articles' }) })
    .getByTestId('add-link')
}

async function linkArticleFromDetail(page: Page, detailId: string, articleNumber: string) {
  const detail = page.locator(`[data-pane="${detailId}"]`).getByTestId('object-detail')
  await waitDetailReady(page, detail)
  await articlesAddLink(page, detail).click()
  const picker = page.getByTestId('link-picker')
  await expect(picker).toBeVisible()
  const search = picker.getByTestId('link-search')
  await search.fill(articleNumber)
  const option = picker.getByRole('option').filter({ hasText: articleNumber }).first()
  await expect(option).toBeVisible()
  await option.click()
  const created = page.waitForResponse(
    (response) => response.url().includes('/links') && response.request().method() === 'POST' && response.ok(),
  )
  const dialog = page.getByTestId('link-create-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('link-create-confirm').click()
  await created
  await expect(dialog).toBeHidden()
  await expect(detail.getByTestId('link-row').filter({ hasText: articleNumber })).toBeVisible()
}

async function openRefsWorkspace(page: Page, name: string) {
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(palette).toBeVisible()
  await page.getByTestId('palette-input').fill('Open workspace')
  await palette.getByRole('option', { name: /^Open workspace/ }).first().click()
  await page.getByTestId('palette-input').fill(name)
  const hit = palette.locator('.hit').filter({ hasText: name }).first()
  await expect(hit).toBeVisible({ timeout: 60_000 })
  await hit.click()
  await expect(palette).toHaveCount(0)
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

    await productRow.click()
    await waitDetailReady(page, detail)
    await expect(detail.getByTestId('link-row').filter({ hasText: ctx.articleNumber })).toHaveCount(0, {
      timeout: 60_000,
    })

    await page.getByTestId('user-menu').click()
    await page.getByTestId('user-menu-trash').click()
    const trash = page.getByTestId('trash-table-chrome')
    await expect(trash).toBeVisible()
    const trashRow = trash.locator('[data-testid="trash-row"]').filter({
      has: page.getByRole('gridcell', { name: ctx.articleNumber, exact: true }),
    })
    await expect(trashRow).toBeVisible()
    await trashRow.click()
    await page.getByTestId('trash-detail-restore').click()
    await expect(trashRow).toHaveCount(0)

    await expect.poll(async () => (await page.request.get(`/v1/objects/${ctx.articleId}`)).status()).toBe(200)
    await productRow.click()
    await expect(detail.getByTestId('link-row').filter({ hasText: ctx.articleNumber })).toBeVisible({
      timeout: 60_000,
    })
  } finally {
    await page.request.delete(`/v1/workspaces/${ctx.workspaceId}`)
  }
})