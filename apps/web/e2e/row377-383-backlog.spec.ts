import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable } from './ui'

const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function catalogs(page: Page) {
  return (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{
    id?: string
    key?: string
    type_key?: string
  }>
}

async function createProposal(page: Page, title: string, rows: unknown[] = []) {
  const created = await page.request.post('/v1/proposals', { data: { title, rows } })
  expect(created.ok(), await created.text()).toBeTruthy()
  return (await created.json()) as { id: string }
}

async function discardProposal(page: Page, id: string) {
  const response = await page.request.post(`/v1/proposals/${id}/discard`)
  expect(response.ok(), await response.text()).toBeTruthy()
}

test('New in a peer-catalog table creates the object in that catalog', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  const stamp = Date.now().toString().slice(-8)
  const rows = await catalogs(page)
  const itemCatalog = rows.find((row) => row.key === 'item')
  expect(itemCatalog?.id).toBeTruthy()

  const articlesId = crypto.randomUUID()
  const workspaceId = crypto.randomUUID()
  const workspaceName = `Row377 ${stamp}`
  const workspace = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
      name: workspaceName,
      locked: false,
      share_token: `row377-${stamp}`,
      layout: { type: 'tabs', views: [articlesId], active: 0 },
    },
  })
  expect(workspace.ok(), await workspace.text()).toBeTruthy()
  const view = await page.request.post('/v1/views', {
    data: {
      id: articlesId,
      workspace_id: workspaceId,
      type: 'object_table',
      title: 'Item articles',
      pane: 'main',
      position: 0,
      state: {
        columns: ['number', 'name', 'status'],
        sort: 'number',
        object_type: ARTICLE_TYPE_ID,
        type_key: 'article',
        catalogOverride: { catalogId: itemCatalog?.id },
      },
    },
  })
  expect(view.ok(), await view.text()).toBeTruthy()

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 })
  await expect(page.getByTestId('dock')).toBeVisible({ timeout: 60_000 })
  const tab = page.locator('nav.tabs button.tab', { hasText: workspaceName })
  await expect(tab).toBeVisible({ timeout: 60_000 })
  await tab.click()
  await expect(tab).toHaveClass(/active/)
  const articles = page.locator(`[data-pane="${articlesId}"]`)
  const table = articles.getByTestId('object-table').first()
  await expect(table).toBeVisible({ timeout: 60_000 })

  const key = `ROW377-${stamp}`
  const create = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST'
      && response.url().includes('/v1/catalogs/item/objects')
      && response.ok(),
  )
  await articles.getByTestId('table-add-row').click()
  const dialog = page.getByTestId('new-object')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('new-number').fill(key)
  await dialog.getByTestId('new-name').fill(`Row377 article ${stamp}`)
  await dialog.getByTestId('create-object').click()
  const createResponse = await create
  await expect(dialog).toHaveCount(0)
  const createdObject = (await createResponse.json()) as { id: string; catalog?: string }
  expect(createdObject.id).toBeTruthy()
  expect(createdObject.catalog).toBe('item')

  await expect.poll(async () => {
    const inItem = await page.request.get(`/v1/catalogs/item/objects?type=article&q=${key}`)
    if (!inItem.ok()) return false
    const hits = (await inItem.json()) as { hits?: Array<{ number?: string }> }
    return hits.hits?.some((row) => row.number === key) ?? false
  }).toBe(true)
  await expect.poll(async () => {
    const inProduct = await page.request.get(`/v1/catalogs/product/objects?type=article&q=${key}`)
    if (!inProduct.ok()) return true
    const productHits = (await inProduct.json()) as { hits?: Array<{ number?: string }> }
    return !productHits.hits?.some((row) => row.number === key)
  }).toBe(true)
  await page.request.delete(`/v1/workspaces/${workspaceId}`)
})

test('the proposal list paginates and shows how many are visible', async ({ page }) => {
  test.setTimeout(300_000)
  const stamp = Date.now().toString().slice(-8)
  const createdIds: string[] = []
  try {
    await login(page)
    for (let index = 0; index < 55; index += 1) {
      const proposal = await createProposal(page, `Row379 filler ${stamp}-${index}`)
      createdIds.push(proposal.id)
    }
    await page.locator('nav.tabs').getByRole('button', { name: /Review/ }).click()
    const footer = page.getByTestId('proposal-list-footer')
    await expect(footer).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId('proposal-list-shown')).toHaveText(/50 of \d+ proposals/)
    const shownText = await page.getByTestId('proposal-list-shown').innerText()
    const total = Number(shownText.match(/of (\d+)/)?.[1] ?? 0)
    expect(total).toBeGreaterThanOrEqual(55)
    await page.getByTestId('proposal-list-more').click()
    await expect.poll(async () => page.locator('[data-testid^="proposal-row-"]').count()).toBeGreaterThanOrEqual(55)
    await expect(page.getByTestId('proposal-list-shown')).toContainText(`${total} of ${total}`)
    await expect(page.getByTestId('proposal-list-more')).toHaveCount(0)
  } finally {
    for (const id of createdIds) {
      await discardProposal(page, id).catch(() => undefined)
    }
  }
})

test('open proposal badges stay visible when older than fifty closed proposals', async ({ page }) => {
  test.setTimeout(300_000)
  const stamp = Date.now().toString().slice(-8)
  const productKey = `ROW380-${stamp}`
  let productId = ''
  const closed: string[] = []
  let openId = ''
  try {
    await login(page)
    const created = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: 'product',
        groups: { food: 'bread' },
        values: { number: productKey, name: { en: `Row380 ${stamp}` }, status: 'draft' },
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const body = (await created.json()) as { id: string; version?: number; key?: string; type?: string }
    productId = body.id

    const open = await page.request.post('/v1/proposals', {
      data: {
        title: `Row380 open ${stamp}`,
        rows: [
          {
            object_id: productId,
            object_key: body.key ?? productKey,
            type_key: body.type ?? 'product',
            base_version: body.version ?? 0,
            patch: { values: { name: { en: `Row380 proposed ${stamp}` } } },
          },
        ],
      },
    })
    expect(open.ok(), await open.text()).toBeTruthy()
    openId = ((await open.json()) as { id: string }).id

    for (let index = 0; index < 55; index += 1) {
      const filler = await createProposal(page, `Row380 closed ${stamp}-${index}`)
      closed.push(filler.id)
      await discardProposal(page, filler.id)
    }

    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    const table = mainTable(page)
    await table.getByTestId('quick-filter').fill(productKey)
    const row = page.locator(`#object-row-${productId}`)
    await expect(row).toBeVisible({ timeout: 60_000 })
    await expect(row.getByTestId('suggestion-count')).toBeVisible({ timeout: 60_000 })
    await expect(row.getByTestId('suggestion-count')).toContainText('1 suggested')

    const listed = await page.request.get('/v1/proposals?status=open&limit=200')
    const ids = (((await listed.json()) as { proposals?: Array<{ id: string }> }).proposals ?? []).map((row) => row.id)
    expect(ids).toContain(openId)
  } finally {
  await discardProposal(page, openId).catch(() => undefined)
    if (productId) {
      const latest = await page.request.get(`/v1/objects/${productId}`)
      if (latest.ok()) {
        const version = ((await latest.json()) as { version?: number }).version ?? 0
        await page.request.delete(`/v1/objects/${productId}`, { headers: { 'If-Match': String(version) } })
      }
    }
    for (const id of closed) await discardProposal(page, id).catch(() => undefined)
  }
})