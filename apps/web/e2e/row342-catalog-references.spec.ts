import { expect, test, type Page } from '@playwright/test'
import { demoCredentials } from './demo'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('workspace')).toBeVisible()
}

test('a peer view and detail follow a link into another catalog', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const stamp = Date.now().toString().slice(-6)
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

  const link = await page.request.post(`/v1/catalogs/${productKey}/links`, {
    data: { type: 'product_articles', from_id: productId, to_id: articleId },
  })
  expect(link.ok(), await link.text()).toBeTruthy()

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

  await page.reload()
  await page.locator('nav.tabs').getByRole('button', { name: /Catalog refs/ }).click()
  const products = page.locator(`[data-pane="${productsId}"]`)
  const articles = page.locator(`[data-pane="${articlesId}"]`)
  await expect(products.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })
  await products.getByTestId('quick-filter').first().fill(productNumber)
  const productRow = products.getByTestId('object-row').filter({ hasText: productNumber }).first()
  await expect(productRow).toBeVisible({ timeout: 30_000 })
  await productRow.click()

  await expect(articles.getByTestId('object-row').filter({ hasText: articleNumber }).first()).toBeVisible({
    timeout: 30_000,
  })
  const detail = page.locator(`[data-pane="${detailId}"]`)
  await expect(detail.getByTestId('object-detail')).toBeVisible({ timeout: 30_000 })
  await expect(detail.locator('.detail-id')).toHaveText(productNumber)
  await detail.getByTestId('link-open-peer').click()
  await expect(detail.locator('.detail-id')).toHaveText(articleNumber, { timeout: 30_000 })
  const opened = await page.evaluate(async (id) => {
    const res = await fetch(`/v1/objects/${id}`, { credentials: 'include' })
    return res.ok ? ((await res.json()) as { catalog?: string; type?: string }) : { catalog: '' }
  }, articleId)
  expect(opened.catalog).toBe(articleKey)
  expect(opened.type).toBe('article')
})
