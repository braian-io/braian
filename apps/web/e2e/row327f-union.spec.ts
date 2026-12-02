import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoCredentials } from './demo'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
}

function pane(page: Page, viewId: string): Locator {
  return page.locator(`[data-pane="${viewId}"]`)
}

async function createObject(page: Page, type: 'product' | 'article', number: string) {
  const catalog = type === 'article' ? 'item' : 'product'
  const response = await page.request.post(`/v1/catalogs/${catalog}/objects`, {
    data: {
      type,
      groups: { food: 'bread' },
      values: { number, name: { en: number }, status: 'draft' },
    },
  })
  expect(response.ok(), `create ${type} ${response.status()} ${await response.text()}`).toBeTruthy()
  return await response.json() as { id: string }
}

async function linkProductArticle(page: Page, productId: string, articleId: string) {
  const response = await page.request.post('/v1/catalogs/product/links', {
    data: { type: 'product_articles', from_id: productId, to_id: articleId },
  })
  expect(response.ok(), `link ${response.status()} ${await response.text()}`).toBeTruthy()
}

async function articleNumbers(table: Locator) {
  return table.getByTestId('object-row').evaluateAll((rows) =>
    rows.map((row) => (row.querySelector('[data-column="number"]')?.textContent ?? '').trim()).filter(Boolean),
  )
}

test.describe('linked view union for multi-selected rows (row 327-F)', () => {
  test('union, narrow, clear, lock, and readable caption', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)

    const stamp = Date.now().toString().slice(-8)
    const productKeys = ['P1', 'P2', 'P3', 'P4'].map((label) => `R327F-${label}-${stamp}`)
    const articleKeys = ['A1', 'A2'].map((label) => `R327F-${label}-${stamp}`)

    const [p1, p2, p3, p4] = await Promise.all(productKeys.map((key) => createObject(page, 'product', key)))
    const [a1, a2] = await Promise.all(articleKeys.map((key) => createObject(page, 'article', key)))
    await linkProductArticle(page, p1.id, a1.id)
    await linkProductArticle(page, p2.id, a2.id)

    const workspaceId = crypto.randomUUID()
    const productsId = crypto.randomUUID()
    const articlesId = crypto.randomUUID()
    const layout = {
      type: 'split',
      dir: 'horizontal',
      ratios: [0.5, 0.5],
      children: [
        { type: 'tabs', views: [productsId], active: 0 },
        { type: 'tabs', views: [articlesId], active: 0 },
      ],
    }
    const created = await page.request.post('/v1/workspaces', {
      data: {
        id: workspaceId,
        name: `Row327F ${workspaceId.slice(0, 8)}`,
        locked: false,
        share_token: `row327f-${workspaceId.slice(0, 8)}`,
        layout,
      },
    })
    expect(created.ok()).toBeTruthy()

    for (const view of [
      {
        id: productsId,
        type: 'object_table',
        title: 'Products',
        pane: 'center',
        position: 0,
        state: { columns: ['number', 'name', 'status'], sort: 'number', object_type: PRODUCT_TYPE_ID, type_key: 'product' },
      },
      {
        id: articlesId,
        type: 'object_table',
        title: 'Articles',
        pane: 'center',
        position: 0,
        state: {
          columns: ['number', 'name', 'status'],
          sort: 'number',
          object_type: ARTICLE_TYPE_ID,
          type_key: 'article',
          source: { kind: 'peer', viewId: productsId, selection: 'row' },
        },
      },
    ]) {
      const response = await page.request.post('/v1/views', {
        data: { ...view, workspace_id: workspaceId },
      })
      expect(response.ok()).toBeTruthy()
    }

    try {
      await page.reload()
      await page.locator('nav.tabs').getByRole('button', { name: /Row327F/ }).click()
      const products = pane(page, productsId)
      const articles = pane(page, articlesId)
      await expect(products.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })
      await expect(articles.getByTestId('object-table').first()).toBeVisible({ timeout: 60_000 })

      const filter = products.getByTestId('quick-filter')
      await filter.fill(`R327F-`)
      const productRows = products.getByTestId('object-row')
      await expect(productRows).toHaveCount(4, { timeout: 60_000 })

      await productRows.nth(0).click()
      await expect
        .poll(async () => articleNumbers(articles), { timeout: 30_000 })
        .toEqual([articleKeys[0]!])

      await productRows.nth(1).click({ modifiers: ['Shift'] })
      await expect
        .poll(async () => (await articleNumbers(articles)).sort(), { timeout: 30_000 })
        .toEqual([...articleKeys].sort())
      await expect(articles.getByTestId('object-row')).toHaveCount(2)

      await products.getByTestId('table-selection-clear').click()
      await expect(products.getByTestId('table-selection-bar')).toHaveCount(0)
      await expect(articles.getByTestId('peer-empty-text')).toHaveText('Select a row in Products', { timeout: 30_000 })
      await expect(articles.getByTestId('object-row')).toHaveCount(0)

      await productRows.nth(0).click()
      await productRows.nth(1).click({ modifiers: ['Shift'] })
      await expect
        .poll(async () => (await articleNumbers(articles)).sort(), { timeout: 30_000 })
        .toEqual([...articleKeys].sort())

      await productRows.nth(0).click()
      await expect
        .poll(async () => articleNumbers(articles), { timeout: 30_000 })
        .toEqual([articleKeys[0]!])

      await productRows.nth(3).click({ modifiers: ['Shift'] })
      const label = articles.getByTestId('view-source-label')
      await expect(label).toContainText('and 2 more', { timeout: 30_000 })
      await expect
        .poll(async () => (await articleNumbers(articles)).sort(), { timeout: 30_000 })
        .toEqual([...articleKeys].sort())

      const unionCount = await articles.getByTestId('object-row').count()
      expect(unionCount).toBe(2)
      const lock = articles.getByTestId('view-source-lock')
      await lock.click()
      await expect(lock).toHaveAttribute('aria-pressed', 'true')

      await productRows.nth(0).click()
      await expect
        .poll(async () => articles.getByTestId('object-row').count(), { timeout: 30_000 })
        .toBe(unionCount)
      await expect(label).toContainText('and 2 more')
    } finally {
      await page.request.delete(`/v1/workspaces/${workspaceId}`)
    }
  })
})