import { expect, test, type Browser, type Page } from '@playwright/test'
import { e2eStorageState, openSignedIn } from './session'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function openDataModel(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
  await expect(page.getByTestId('data-model').first()).toBeVisible({ timeout: 30_000 })
}

async function openTypeAttributes(page: Page, typeKey: string) {
  await openDataModel(page)
  const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
  await expect(objectTypes).toBeVisible({ timeout: 30_000 })
  await objectTypes.click()
  const typeRow = page.getByTestId('object-types-table').locator(`[data-row-id="${typeKey}"]`)
  await expect(async () => {
    await typeRow.click({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
  const table = page.getByTestId('attribute-table')
  await expect(table).toBeVisible()
  return table
}

async function stageAndSaveUi(page: Page, operation: string, args: Record<string, unknown>) {
  const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', { data: { operation, args } })
  expect(staged.ok(), await staged.text()).toBeTruthy()
  // API staging does not update the in-memory draft query; reload to paint the bar.
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await openDataModel(page)
  await expect(page.getByTestId('unsaved-changes')).toBeVisible({ timeout: 30_000 })
  const saved = page.waitForResponse(
    (response) => response.url().includes('/v1/catalogs/product/model/draft/save') && response.request().method() === 'POST',
  )
  await page.getByTestId('review-save').click()
  const response = await saved
  expect(response.ok()).toBeTruthy()
  await expect(page.getByTestId('model-reload-banner')).toHaveCount(0)
}

test.describe('model reload banner (row 309)', () => {
  test('remote save shows reload banner; reload keeps the table draft', async ({ browser }) => {
    test.setTimeout(180_000)
    const stamp = Date.now().toString(36)
    const plural = `Products ${stamp}`
    let contextA: Awaited<ReturnType<Browser['newContext']>> | null = null
    let contextB: Awaited<ReturnType<Browser['newContext']>> | null = null
    let searchableBefore = true
    try {
      contextA = await browser.newContext({
      storageState: e2eStorageState(),
      baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
    })
      contextB = await browser.newContext({
      storageState: e2eStorageState(),
      baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
    })
      const pageA = await contextA.newPage()
      const pageB = await contextB.newPage()
      await login(pageA)
      await login(pageB)

      const tableB = await openTypeAttributes(pageB, 'product')
      const searchable = tableB.locator('[data-key="description"]').getByRole('checkbox', { name: 'Searchable' })
      const before = await searchable.isChecked()
      searchableBefore = before
      const committed = pageB.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await searchable.click()
      expect((await committed).ok()).toBeTruthy()
      await expect(tableB.getByTestId('review-and-save')).toHaveCount(0)
      await expect(pageB.getByTestId('model-reload-banner')).toHaveCount(0)

      await openDataModel(pageA)
      await stageAndSaveUi(pageA, 'model.update_type', { key: 'product', language: 'en', plural })

      await expect(pageB.getByTestId('model-reload-banner')).toBeVisible({ timeout: 30_000 })
      await expect(pageB.getByText('Model changed – reload')).toBeVisible()
      await expect(pageA.getByTestId('model-reload-banner')).toHaveCount(0)

      await pageB.getByTestId('model-reload-button').click()
      await expect(pageB.getByTestId('model-reload-banner')).toHaveCount(0, { timeout: 30_000 })

      const defs = (await (await pageB.request.get('/v1/catalogs/product/definitions')).json()) as {
        types?: Array<{ key?: string; plural?: Record<string, string> }>
      }
      const product = defs.types?.find((item) => item.key === 'product')
      expect(product?.plural?.en).toBe(plural)

      const tableAfter = pageB.getByTestId('attribute-table')
      await expect(tableAfter).toBeVisible({ timeout: 30_000 })
      await expect(tableAfter.getByTestId('review-and-save')).toHaveCount(0)
      const searchableAfter = tableAfter.locator('[data-key="description"]').getByRole('checkbox', { name: 'Searchable' })
      await expect(searchableAfter).toBeChecked({ checked: !before })
    } finally {
      try {
        const cleanup = await browser.newContext({
      storageState: e2eStorageState(),
      baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
    })
        const page = await cleanup.newPage()
        await login(page)
        await page.request.delete('/v1/catalogs/product/model/draft').catch(() => {})
        await page.request.post('/v1/catalogs/product/model/draft/steps', {
          data: { operation: 'model.update_type', args: { key: 'product', language: 'en', plural: 'Products' } },
        }).catch(() => {})
        await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} }).catch(() => {})
        await page.request.post('/v1/catalogs/product/model/draft/steps', {
          data: { steps: [{ op: 'update_attribute', key: 'description', searchable: searchableBefore }] },
        }).catch(() => {})
        await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} }).catch(() => {})
        await cleanup.close()
      } catch {
        // Best-effort cleanup.
      }
      await contextA?.close()
      await contextB?.close()
    }
  })
})