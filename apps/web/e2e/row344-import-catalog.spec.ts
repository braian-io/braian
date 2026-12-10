import { expect, test, type Page, type Request } from '@playwright/test'
import { openSignedIn } from './session'
import { setProductsViewCatalogOverride } from './catalog-products-fixture'
import { mainTable } from './ui'

type CatalogRow = { id?: string; key?: string; name?: string; type_key?: string | null }

const articleCsv = (key: string) => ({
  name: `${key}.csv`,
  mimeType: 'text/csv',
  buffer: Buffer.from(`number,name\n${key},Lamp\n`),
})

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function catalogRows(page: Page): Promise<CatalogRow[]> {
  const response = await page.request.get('/v1/catalogs')
  expect(response.ok(), await response.text()).toBeTruthy()
  return (await response.json()) as CatalogRow[]
}

function installKey(rows: CatalogRow[]): string {
  if (rows.some((row) => row.key === 'product')) return 'product'
  return 'master'
}

async function ensureItemCatalog(page: Page): Promise<{ item: CatalogRow; product: CatalogRow }> {
  let rows = await catalogRows(page)
  const home = installKey(rows)
  if (!rows.some((row) => row.key === 'item')) {
    const staged = await page.request.post(`/v1/catalogs/${home}/model/draft/steps`, {
      data: {
        steps: [{
          op: 'upsert_catalog',
          catalog: { key: 'item', name: 'Item', editable: true, type_key: 'article' },
        }],
      },
    })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post(`/v1/catalogs/${home}/model/draft/save`, { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
    rows = await catalogRows(page)
  }
  const item = rows.find((row) => row.key === 'item')
  const product = rows.find((row) => row.key === home)
  expect(item?.id, JSON.stringify(rows)).toBeTruthy()
  expect(product?.id).toBeTruthy()
  return { item: item!, product: product! }
}

async function focusProducts(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await mainTable(page).click({ position: { x: 24, y: 24 } })
  await expect(page.locator('.pane.focused')).toBeVisible()
}

/** Ctrl+K Switch catalog. A focused view stores the choice as its catalog override. */
async function switchFocusedCatalog(page: Page, catalog: CatalogRow) {
  const saved = page.waitForResponse((response) => {
    if (response.request().method() !== 'POST' || !response.url().includes('/v1/views') || !response.ok()) {
      return false
    }
    const body = response.request().postDataJSON() as { state?: { catalogOverride?: { catalogId?: string } } } | null
    return body?.state?.catalogOverride?.catalogId === catalog.id
  })
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(palette).toBeVisible()
  await page.getByTestId('palette-input').fill('Switch catalog')
  await expect(palette.getByRole('option', { name: /^Switch catalog/ })).toBeVisible()
  await page.keyboard.press('Enter')
  const option = palette.getByRole('option', { name: new RegExp(`^${catalog.name}\\b`) })
  await expect(option).toBeVisible()
  await option.click()
  await saved
  await expect(palette).toBeHidden()
}

function importUpload(request: Request): boolean {
  return request.method() === 'POST' && /\/v1\/catalogs\/[^/]+\/imports$/.test(new URL(request.url()).pathname)
}

async function startImport(page: Page, key: string) {
  const uploaded = page.waitForResponse((response) => {
    const request = response.request()
    return request.method() === 'POST' && importUpload(request)
  })
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Import file')
  await page.getByTestId('command-palette').locator('[data-value="import:file"]').click()
  await expect(page.getByTestId('import-screen')).toBeVisible()
  await page.getByTestId('import-file').setInputFiles(articleCsv(key))
  const response = await uploaded
  expect(response.ok(), await response.text()).toBeTruthy()
  const body = (await response.json()) as { id?: string }
  expect(body.id).toBeTruthy()
  await expect(page.getByTestId('import-mapping')).toBeVisible({ timeout: 60_000 })
  return { path: new URL(response.url()).pathname, sessionId: body.id! }
}

async function chooseType(page: Page, typeKey: string) {
  const type = page.getByTestId('import-type')
  if ((await type.inputValue()) === typeKey) return
  const remap = page.waitForResponse((response) => response.url().includes('/remap') && response.ok())
  await type.selectOption(typeKey)
  await remap
}

async function dismissImportIfOpen(page: Page) {
  const screen = page.getByTestId('import-screen')
  if ((await screen.count()) === 0) return
  const close = screen.getByRole('button', { name: 'Close' })
  await close.click()
  const confirm = page.getByTestId('import-confirm')
  if ((await confirm.count()) > 0) {
    await confirm.getByRole('button', { name: 'Yes' }).click()
  }
  await expect(screen).toHaveCount(0)
}

async function mapColumn(page: Page, index: number, query: string) {
  const button = page.getByTestId(`import-target-${index}`)
  if ((await button.innerText()).trim() !== 'Choose a field') return
  await button.click()
  const picker = page.getByTestId('import-field-mode')
  await expect(picker).toBeVisible()
  await picker.getByTestId('import-field-mode-input').fill(query)
  await picker.getByRole('option', { name: new RegExp(query, 'i') }).first().click()
  await expect(picker).toBeHidden()
}

async function closeFinishedImport(page: Page) {
  await page.getByTestId('import-screen').getByRole('button', { name: 'Close' }).click()
  await expect(page.getByTestId('import-screen')).toHaveCount(0)
}

test.afterEach(async ({ page }) => {
  try {
    await setProductsViewCatalogOverride(page, null)
  } catch {
    // Login may have failed; nothing to restore.
  }
})

test('import follows the selected catalog and keeps mappings there', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-6)
  const articleKey = `R344-${stamp}`
  const productKey = `P344-${stamp}`
  const mappingName = `Row 344 ${stamp}`

  await login(page)
  const { item, product } = await ensureItemCatalog(page)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await focusProducts(page)
  const selector = page.getByTestId('catalog-selector')
  const workspaceLabel = (await selector.innerText()).trim()

  await switchFocusedCatalog(page, item)
  const label = page.locator('.pane.focused').getByTestId('view-source-label')
  await expect(label).toContainText(item.name || 'Item')
  await expect(selector).toContainText(workspaceLabel)

  const itemImport = await startImport(page, articleKey)
  expect(itemImport.path).toBe(`/v1/catalogs/${item.key}/imports`)
  await chooseType(page, 'article')
  await mapColumn(page, 0, 'number')
  await mapColumn(page, 1, 'name')
  const idColumn = page.getByTestId('import-id-column')
  if ((await idColumn.inputValue()) === 'none') await idColumn.selectOption({ index: 1 })
  await expect(page.getByTestId('import-save-mapping')).toBeEnabled()

  const itemMapping = page.waitForRequest((request) =>
    request.method() === 'PUT'
    && request.url().includes(`/v1/catalogs/${item.key}/imports/`)
    && request.url().includes('/mapping'),
  )
  const itemApprove = page.waitForRequest((request) =>
    request.method() === 'POST'
    && request.url().includes(`/v1/catalogs/${item.key}/imports/`)
    && request.url().endsWith('/approve'),
  )
  await page.getByTestId('import-save-mapping').click()
  const dialog = page.getByTestId('import-save-mapping-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('import-save-mapping-name').fill(mappingName)
  await dialog.getByTestId('import-save-mapping-submit').click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('import-mapping-saved')).toHaveText(`Saved as ${mappingName}.`)

  await page.getByTestId('import-approve').click()
  expect((await itemMapping).url()).toContain(`/v1/catalogs/${item.key}/`)
  expect((await itemApprove).url()).toContain(`/v1/catalogs/${item.key}/`)
  await expect(page.getByTestId('import-preview')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('import-row-new')).toBeVisible()
  await expect(page.getByTestId('import-save')).toBeEnabled()
  await page.getByTestId('import-save').click()
  await expect(page.getByText(/Imported 1/)).toBeVisible({ timeout: 60_000 })

  const inItem = await page.request.get(`/v1/catalogs/${item.key}/objects?type=article&q=${articleKey}`)
  expect(inItem.ok(), await inItem.text()).toBeTruthy()
  expect(await inItem.text()).toContain(articleKey)
  const inProduct = await page.request.get(`/v1/catalogs/${product.key}/objects?type=article&q=${articleKey}`)
  expect(inProduct.ok(), await inProduct.text()).toBeTruthy()
  expect(await inProduct.text()).not.toContain(articleKey)

  await closeFinishedImport(page)
  await switchFocusedCatalog(page, product)

  const productImport = await startImport(page, productKey)
  expect(productImport.path).toBe(`/v1/catalogs/${product.key}/imports`)
  expect(productImport.path).not.toContain('/v1/imports/')
  await expect(page.getByTestId('import-saved-mapping-status')).toHaveText('Manual mapping.')
  await expect(page.getByTestId('import-saved-mapping')).toHaveValue('')
  await chooseType(page, 'product')
  await mapColumn(page, 0, 'number')
  await mapColumn(page, 1, 'name')

  const productApprove = page.waitForRequest((request) =>
    request.method() === 'POST'
    && request.url().includes(`/v1/catalogs/${product.key}/imports/`)
    && request.url().endsWith('/approve'),
  )
  await page.getByTestId('import-approve').click()
  expect((await productApprove).url()).toContain(`/v1/catalogs/${product.key}/`)
  await expect(page.getByTestId('import-preview')).toBeVisible({ timeout: 60_000 })
  const beforeSave = await page.request.get(`/v1/catalogs/${product.key}/objects?type=product&q=${productKey}`)
  expect(beforeSave.ok(), await beforeSave.text()).toBeTruthy()
  expect(await beforeSave.text()).not.toContain(productKey)
  await dismissImportIfOpen(page)
})

test('import rejects Product rows while the Item catalog is selected', async ({ page }) => {
  test.setTimeout(180_000)
  const stamp = Date.now().toString().slice(-6)
  const productKey = `R344-BAD-${stamp}`

  await login(page)
  const { item } = await ensureItemCatalog(page)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await dismissImportIfOpen(page)
  await focusProducts(page)
  await switchFocusedCatalog(page, item)
  await mainTable(page).click({ position: { x: 20, y: 20 } })

  const { sessionId } = await startImport(page, productKey)
  const type = page.getByTestId('import-type')
  await expect(type.locator('option[value="product"]')).toHaveCount(0)
  await expect(type.locator('option[value="article"]')).toHaveCount(1)
  const remap = await page.request.put(`/v1/catalogs/${item.key}/imports/${sessionId}/mapping`, {
    data: {
      type: 'product',
      id_column: 0,
      columns: [{ col: 0, target: 'type:number' }],
    },
  })
  expect(remap.status()).toBe(422)
  const problem = (await remap.json()) as { code?: string; detail?: string }
  expect(problem.code).toBe('catalog_type')
  expect(problem.detail ?? '').toMatch(/catalog is bound to article/i)
  await expect(page.getByTestId('import-preview')).toHaveCount(0)

  await page.getByTestId('import-screen').getByRole('button', { name: 'Close' }).click()
  await expect(page.getByTestId('import-screen')).toHaveCount(0)

  const inItem = await page.request.get(`/v1/catalogs/${item.key}/objects?type=product&q=${productKey}`)
  expect(inItem.ok(), await inItem.text()).toBeTruthy()
  expect(await inItem.text()).not.toContain(productKey)
})
