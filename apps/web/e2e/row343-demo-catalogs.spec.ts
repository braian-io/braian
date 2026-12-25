import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, openDemoWorkspace, paneWithTab, waitDetailReady } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function openDetailPane(page: Page) {
  const detailTab = page.locator('.pane-tab[data-view-type="object_detail"]').first()
  await expect(detailTab).toBeVisible()
  await detailTab.click()
  await expect(detailTab).toHaveClass(/\bactive\b/)
}

async function switchCatalog(page: Page, name: RegExp) {
  await page.getByTestId('catalog-selector').click()
  const menu = page.getByTestId('catalog-selector-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name }).click()
  await expect(menu).toHaveCount(0)
}

test('product, item and supplier catalogs keep cross-catalog links', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)

  const catalogs = (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{
    key?: string
    type_key?: string | null
    name?: string
  }>
  const keys = catalogs.map((row) => row.key)
  expect(keys).toEqual(expect.arrayContaining(['product', 'item', 'supplier']))
  for (const gone of ['sap', 'supplier-nordic', 'supplier-alpine', 'master']) {
    expect(keys, gone).not.toContain(gone)
  }
  expect(catalogs.find((row) => row.key === 'product')?.type_key).toBe('product')
  expect(catalogs.find((row) => row.key === 'item')?.type_key).toBe('article')
  expect(catalogs.find((row) => row.key === 'item')?.name).toBe('Item')
  expect(catalogs.find((row) => row.key === 'supplier')?.type_key).toBe('supplier')

  const selector = page.getByTestId('catalog-selector')
  await selector.click()
  const menu = page.getByTestId('catalog-selector-menu')
  await expect(menu.getByRole('menuitem', { name: /^Product$/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /^Item$/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /^Supplier$/ })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /SAP/ })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  const products = mainTable(page, 'Products')
  await products.getByTestId('quick-filter').first().fill('PROD-OAT')
  const productRow = products.getByTestId('object-row').filter({ hasText: 'PROD-OAT' }).first()
  await expect(productRow).toBeVisible()
  await productRow.click()
  await expect(productRow).toHaveAttribute('aria-selected', 'true')
  await openDetailPane(page)
  const productDetail = page.getByTestId('object-detail')
  await waitDetailReady(page, productDetail)
  await expect(productDetail.getByTestId('link-row').filter({ hasText: 'ART-OAT-1L' })).toBeVisible()
  const articles = paneWithTab(page, 'Articles').getByTestId('object-table').first()
  await expect(articles.getByTestId('object-row').filter({ hasText: 'ART-OAT-1L' })).toBeVisible()

  await page.locator('nav.tabs').getByRole('button', { name: /^Items/ }).click()
  const items = mainTable(page, 'Articles')
  await items.getByTestId('quick-filter').first().fill('ART-OAT-1L')
  const itemRow = items.getByTestId('object-row').filter({ hasText: 'ART-OAT-1L' }).first()
  await expect(itemRow).toBeVisible()
  await itemRow.click()
  await openDetailPane(page)
  const itemDetail = page.getByTestId('object-detail')
  await waitDetailReady(page, itemDetail)
  await expect(itemDetail.getByTestId('link-row').filter({ hasText: 'PROD-OAT' })).toBeVisible()
  await expect(itemDetail.getByTestId('link-row').filter({ hasText: 'SUP-NORTH' })).toBeVisible()
  const peerProducts = paneWithTab(page, 'Products').getByTestId('object-table').first()
  await expect(peerProducts.getByTestId('object-row').filter({ hasText: 'PROD-OAT' })).toBeVisible()
})

test('graph link articles picker lists items from the Item catalog', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-6)
  const articleNumber = `R343-A-${stamp}`
  await login(page)
  const article = await page.request.post('/v1/catalogs/item/objects', {
    data: {
      type: 'article',
      groups: { food: 'cheese' },
      values: { number: articleNumber, name: { en: articleNumber }, status: 'draft' },
    },
  })
  expect(article.ok(), await article.text()).toBeTruthy()
  const articleId = ((await article.json()) as { id: string }).id
  await openDemoWorkspace(page, 'Products')
  const pane = page.locator('section.pane').filter({
    has: page.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Products' }),
  })
  await pane.getByTestId('quick-filter').fill('PROD-CHEDDAR')
  const productRow = pane.getByTestId('object-row').filter({ hasText: 'PROD-CHEDDAR' }).first()
  await expect(productRow).toBeVisible()
  const objectId = (await productRow.getAttribute('id'))?.replace(/^object-row-/, '') ?? ''
  expect(objectId).not.toBe('')
  await productRow.click()
  await page.locator('.pane-tab', { hasText: 'Graph' }).first().click()
  const canvas = page.locator('canvas[data-testid=graph]')
  await expect(canvas).toBeVisible()
  await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 60_000 })
  const node = page.getByTestId('graph-nodes').locator(`[data-node-id="object:${objectId}"]`)
  await expect(node).toHaveCount(1)
  await expect(node).toHaveAttribute('data-x', /^-?\d+$/, { timeout: 30_000 })
  await expect(node).toHaveAttribute('data-y', /^-?\d+$/, { timeout: 30_000 })
  const x = Number(await node.getAttribute('data-x'))
  const y = Number(await node.getAttribute('data-y'))
  await page.mouse.click(x, y, { button: 'right' })
  const menu = page.getByTestId('context-menu')
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Link Articles…', exact: true }).click()
  const picker = page.getByTestId('link-picker')
  await expect(picker).toBeVisible()
  await expect(picker.getByTestId('link-picker-relation')).toHaveText('Articles · From this object')
  const search = picker.getByTestId('link-search')
  await search.fill(articleNumber)
  await expect(picker.getByRole('option').filter({ hasText: articleNumber })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await page.request.delete(`/v1/objects/${articleId}`)
})

const CHEESE_ARTICLE = /Cheddar|Gouda|Mozzarella|Feta|ART-CHED/i
const NON_CHEESE_ARTICLE = /milk|yoghurt|oat|coffee|choc|ART-OAT|ART-COFFEE|ART-CHOC|Buttermilk/i

async function visibleArticleTexts(items: ReturnType<typeof mainTable>) {
  const rows = items.getByTestId('object-row')
  const count = await rows.count()
  const texts: string[] = []
  for (let index = 0; index < count; index += 1) {
    texts.push(((await rows.nth(index).innerText()) ?? '').replace(/\s+/g, ' ').trim())
  }
  return texts
}

test('item group chips filter the articles table', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Items/ }).click()
  const items = mainTable(page, 'Articles')
  await expect(items.getByTestId('object-row').first()).toBeVisible({ timeout: 60_000 })
  const before = await items.getByTestId('object-row').count()
  expect(before).toBeGreaterThan(0)
  const cheese = items.getByTestId('assortment').filter({ hasText: 'Cheese' })
  await cheese.click()
  await expect(cheese).toHaveClass(/\bon\b/, { timeout: 30_000 })
  await expect
    .poll(async () => items.getByTestId('object-row').count(), { timeout: 30_000 })
    .toBeLessThan(before)
  await expect
    .poll(async () => {
      const texts = await visibleArticleTexts(items)
      return texts.length > 0 && texts.every((text) => CHEESE_ARTICLE.test(text) && !NON_CHEESE_ARTICLE.test(text))
    }, { timeout: 30_000 })
    .toBe(true)
  const cheeseRows = await visibleArticleTexts(items)
  expect(cheeseRows.length).toBeGreaterThan(0)
  expect(cheeseRows.length).toBeLessThan(before)
  for (const text of cheeseRows) {
    expect(text, text).toMatch(CHEESE_ARTICLE)
    expect(text, text).not.toMatch(NON_CHEESE_ARTICLE)
  }
  await expect(items.getByTestId('object-row').filter({ hasText: 'ART-OAT-1L' })).toHaveCount(0)
  await expect(items.getByTestId('object-row').filter({ hasText: 'ART-COFFEE-250' })).toHaveCount(0)
  await expect(items.getByTestId('object-row').filter({ hasText: /milk/i })).toHaveCount(0)
  await cheese.click()
  await expect(cheese).not.toHaveClass(/\bon\b/)
  await expect.poll(async () => items.getByTestId('object-row').count(), { timeout: 30_000 }).toBe(before)
})

test('a second product catalog can be created and removed', async ({ page }) => {
  test.setTimeout(180_000)
  const suffix = Date.now().toString(36)
  const key = `r343p${suffix}`
  const name = `Row343 product ${suffix}`
  await login(page)
  await switchCatalog(page, /^Product$/)
  await page.request.delete('/v1/catalogs/product/model/draft').catch(() => undefined)
  await page.locator('nav.tabs').getByRole('button', { name: 'Catalogs' }).click()
  const table = page.getByTestId('catalogs-table-chrome')
  await expect(table).toBeVisible()
  try {
    await table.getByTestId('table-add-row').click()
    const draftRow = table.locator('[data-row-id^="catalog-new-"]').last()
    await expect(draftRow).toBeVisible()
    await draftRow.locator('[data-column="key"]').dblclick()
    const editor = table.getByTestId('standard-cell-editor')
    await editor.fill(key)
    await page.keyboard.press('Enter')
    await draftRow.locator('[data-column="type"]').dblclick()
    await editor.fill('product')
    const saved = page.waitForResponse(
      (response) => response.url().includes('/model/commit') && response.request().method() === 'POST' && response.ok(),
    )
    await page.keyboard.press('Enter')
    expect((await saved).ok()).toBeTruthy()
    let row = table.locator(`[data-testid="catalog-row"][data-key="${key}"]`)
    await expect(row).toBeVisible()
    await row.click()
    await page.keyboard.press('Control+K')
    await page.getByTestId('palette-input').fill('Rename catalog')
    await page.keyboard.press('Enter')
    await row.locator('[data-column="name"]').dblclick()
    await editor.fill(name)
    const renamed = page.waitForResponse(
      (response) => response.url().includes('/model/commit') && response.request().method() === 'POST' && response.ok(),
    )
    await page.keyboard.press('Enter')
    expect((await renamed).ok()).toBeTruthy()
    await expect.poll(async () => {
      const catalogs = (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{ key?: string }>
      return catalogs.some((item) => item.key === key)
    }).toBe(true)
    await page.getByTestId('catalog-selector').click()
    await expect(page.getByTestId('catalog-selector-menu').getByRole('menuitem', { name })).toBeVisible()
    await page.keyboard.press('Escape')
    // Draft save is scoped to the active catalog. Deleting while that catalog
    // is selected makes /model/draft/save 404 with catalog_not_found.
    await switchCatalog(page, /^Product$/)
    row = table.locator(`[data-testid="catalog-row"][data-key="${key}"]`)
    await row.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Delete catalog' }).click()
    const reviewDialog = page.getByTestId('review-dialog')
    await expect(reviewDialog).toBeVisible({ timeout: 60_000 })
    await reviewDialog.getByTestId('confirm-review').click()
    await expect(reviewDialog).toHaveCount(0, { timeout: 60_000 })
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0, { timeout: 60_000 })
    await expect(row).toHaveCount(0)
    await expect.poll(async () => {
      const catalogs = (await page.request.get('/v1/catalogs').then((res) => res.json())) as Array<{ key?: string }>
      return catalogs.some((item) => item.key === key)
    }).toBe(false)
    await page.getByTestId('catalog-selector').click()
    const picker = page.getByTestId('catalog-selector-menu')
    await expect(picker).toBeVisible()
    await expect(picker.getByRole('menuitem', { name })).toHaveCount(0)
    await expect(picker.getByRole('menuitem', { name: /^Product$/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
  } finally {
    await page.request.delete('/v1/catalogs/product/model/draft').catch(() => undefined)
    const listed = await page.request.get('/v1/catalogs')
    const catalogs = listed.ok()
      ? ((await listed.json()) as Array<{ key?: string }>)
      : []
    if (catalogs.some((item) => item.key === key)) {
      await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { steps: [{ op: 'delete_catalog', key }] },
      }).catch(() => undefined)
      await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} }).catch(() => undefined)
    }
  }
})
