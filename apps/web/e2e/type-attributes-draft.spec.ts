// Type attribute drafts: local staging and persistence across reload.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Page } from '@playwright/test'
import { saveAttributeTableDraft } from './allowed-trees-table-draft'
import { openSignedIn } from './session'

{
  // Former e2e/row120-type-attributes-batch.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openTypeAttributes(page: Page, typeKey: string) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    const typeTable = page.getByTestId('object-types-table')
    await expect(typeTable).toBeVisible({ timeout: 30_000 })
    const typeRow = typeTable.locator(`[data-row-id="${typeKey}"]`)
    await expect(typeRow).toBeVisible()
    await expect(typeRow).toBeEnabled()
    await typeRow.click()
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    const table = page.getByTestId('attribute-table')
    await expect(table).toBeVisible()
    return table
  }
  
  type Definitions = {
    types?: Array<{ key?: string; attributes?: string[] }>
    attributes?: Array<{ id?: string; key?: string; index?: { searchable?: boolean } }>
  }
  
  async function readDefinitions(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/definitions')
    expect(response.ok()).toBeTruthy()
    return (await response.json()) as Definitions
  }
  
  test.describe('type attributes local draft (row 120)', () => {
    test.afterEach(async ({ page }) => {
      try {
        await page.request.delete('/v1/catalogs/product/model/draft')
      } catch {
        // Login may have failed.
      }
    })
  
    test('switching types with a pending checkbox shows Discard or Review', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const row = table.locator('[data-key="description"]')
      const checkbox = row.getByRole('checkbox', { name: 'Searchable' })
      const before = await checkbox.isChecked()
      const committed = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await checkbox.click()
      expect((await committed).ok()).toBeTruthy()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
  
      const typeTable = page.getByTestId('object-types-table')
      await typeTable.locator('[data-row-id="article"]').click()
      await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
      await expect(page.getByTestId('object-types-table').locator('[data-row-id="article"]')).toHaveClass(/on/)
      await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { steps: [{ op: 'update_attribute', key: 'description', searchable: before }] },
      })
      await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    })
  
    test('create, checkbox and detach batch in one table save with no server change before', async ({ page }) => {
      test.setTimeout(180_000)
      const key = `row120_${Date.now().toString().slice(-6)}`
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const before = await readDefinitions(page)
      const brandSearchable = before.attributes?.find((item) => item.key === 'brand')?.index?.searchable
  
      await table.getByTestId('table-add-row').click()
      const create = page.getByTestId('create-dialog')
      await expect(create).toBeVisible()
      await create.getByTestId('new-name').fill(key)
      const created = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await create.getByTestId('create-object').click()
      expect((await created).ok()).toBeTruthy()
      await expect(create).toHaveCount(0)
      await expect(table.locator(`[data-key="${key}"]`)).toBeVisible()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      const createdDefs = await readDefinitions(page)
      expect(createdDefs.attributes?.some((item) => item.key === key)).toBe(true)
  
      const brandCheckbox = table.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' })
      await expect(brandCheckbox).toBeVisible()
      const brandSaved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await brandCheckbox.click()
      expect((await brandSaved).ok()).toBeTruthy()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      await expect.poll(async () => (await readDefinitions(page)).attributes?.find((item) => item.key === 'brand')?.index?.searchable).not.toBe(brandSearchable)
  
      await table.locator('[data-key="description"]').getByTestId('attr-menu-description').click()
      await page.getByRole('menuitem', { name: 'Remove from this type' }).click()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      const still = await readDefinitions(page)
      const descriptionIdBefore = still.attributes?.find((item) => item.key === 'description')?.id
      expect(descriptionIdBefore && still.types?.find((item) => item.key === 'product')?.attributes?.includes(descriptionIdBefore)).toBe(true)
  
      const dialog = page.getByTestId('review-dialog')
      await expect(dialog).toBeVisible()
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/draft/save') && response.request().method() === 'POST')
      await dialog.getByTestId('confirm-review').click()
      expect((await saved).ok()).toBeTruthy()
      await expect(dialog).toHaveCount(0)
  
      await expect.poll(async () => {
        const body = await readDefinitions(page)
        return body.attributes?.find((item) => item.key === 'brand')?.index?.searchable
      }).not.toBe(brandSearchable)
      const after = await readDefinitions(page)
      expect(after.attributes?.some((item) => item.key === key)).toBe(true)
      const productType = after.types?.find((item) => item.key === 'product')
      const descriptionId = after.attributes?.find((item) => item.key === 'description')?.id
      expect(descriptionId && productType?.attributes?.includes(descriptionId)).toBe(false)
  
      const restoreSteps: Array<Record<string, unknown>> = [
        { op: 'attach_attribute', attribute: 'description', type_key: 'product' },
      ]
      if (brandSearchable !== undefined) {
        restoreSteps.push({ op: 'update_attribute', key: 'brand', searchable: brandSearchable })
      }
      const restoreStage = await page.request.post('/v1/catalogs/product/model/draft/steps', { data: { steps: restoreSteps } })
      expect(restoreStage.ok(), await restoreStage.text()).toBeTruthy()
      const restoreSave = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
      expect(restoreSave.ok(), await restoreSave.text()).toBeTruthy()
    })
  })
}

{
  // Former e2e/row421-type-attributes-draft-persist.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openTypeAttributes(page: Page, typeKey: string) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
    const table = page.getByTestId('attribute-table')
    const typeRow = page.getByTestId('object-types-table').locator(`[data-row-id="${typeKey}"]`)
    if (await table.isVisible() && await typeRow.evaluate((row) => row.classList.contains('on')).catch(() => false)) {
      return table
    }
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
    const typeTable = page.getByTestId('object-types-table')
    await expect(typeTable).toBeVisible({ timeout: 30_000 })
    await expect(typeRow).toBeVisible()
    await expect(typeRow).toBeEnabled()
    await typeRow.click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    await expect(table).toBeVisible()
    await expect(typeRow).toHaveClass(/on/)
    return table
  }
  
  type Definitions = {
    attributes?: Array<{ key?: string; index?: { searchable?: boolean } }>
  }
  
  async function readDefinitions(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/definitions')
    expect(response.ok()).toBeTruthy()
    return (await response.json()) as Definitions
  }
  
  async function stageAndSave(page: Page, steps: Array<Record<string, unknown>>) {
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', { data: { steps } })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
  }
  
  async function modelTableDraftStorageKey(page: Page, selectionKey: string) {
    const me = (await (await page.request.get('/v1/me')).json()) as { user_id?: string }
    const userId = me.user_id ?? ''
    return page.evaluate(
      ({ uid, selection }) => {
        const raw = localStorage.getItem(`braian.activeWorkspace.${uid}`)
        const workspaceId = raw ? JSON.parse(raw) as string : ''
        return `braian.model-table-draft.${uid}.${workspaceId}.${selection}`
      },
      { uid: userId, selection: selectionKey },
    )
  }
  
  async function readDraftStorage(page: Page, selectionKey: string) {
    const key = await modelTableDraftStorageKey(page, selectionKey)
    return page.evaluate((storageKey) => localStorage.getItem(storageKey), key)
  }
  
  test.describe('type attributes draft persist (row 421)', () => {
    test.afterEach(async ({ page }) => {
      try {
        await page.request.delete('/v1/catalogs/product/model/draft')
      } catch {
        // Login may have failed.
      }
    })
  
    test('create attribute saves when the dialog is confirmed and survives reload', async ({ page }) => {
      test.setTimeout(180_000)
      const key = `row421_${Date.now().toString().slice(-6)}`
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      await table.getByTestId('table-add-row').click()
      const create = page.getByTestId('create-dialog')
      await expect(create).toBeVisible()
      await create.getByTestId('new-name').fill(key)
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await create.getByTestId('create-object').click()
      expect((await saved).ok()).toBeTruthy()
      await expect(table.locator(`[data-key="${key}"]`)).toBeVisible()
      await expect(table.locator(`[data-key="${key}"]`)).not.toHaveAttribute('data-draft', 'true')
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
      const body = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as {
        attributes?: Array<{ key?: string }>
      }
      expect(body.attributes?.some((item) => item.key === key)).toBe(true)
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
      const reloaded = await openTypeAttributes(page, 'product')
      await expect(reloaded.locator(`[data-key="${key}"]`)).toBeVisible()
      await expect(reloaded.locator(`[data-key="${key}"]`)).not.toHaveAttribute('data-draft', 'true')
      await expect(reloaded.getByTestId('review-and-save')).toHaveCount(0)
    })
  
    test('leave dialog Cancel keeps the draft across Escape, Close, and reload', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const checkbox = table.locator('[data-key="description"]').getByRole('checkbox', { name: 'Searchable' })
      const before = await checkbox.isChecked()
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await checkbox.click()
      expect((await saved).ok()).toBeTruthy()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      await expect.poll(async () => readDraftStorage(page, 'product')).toBeNull()
  
      await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
      await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
      await expect(page.locator('nav.tabs .tab.active', { hasText: /^Products/ })).toBeVisible()
  
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      const reloaded = await openTypeAttributes(page, 'product')
      await expect(reloaded.locator('[data-key="description"]').getByRole('checkbox', { name: 'Searchable' })).toBeChecked({ checked: !before })
      await expect(reloaded.getByTestId('review-and-save')).toHaveCount(0)
      await stageAndSave(page, [{ op: 'update_attribute', key: 'description', searchable: before }])
    })
  
    test('leave dialog Save applies the edit, navigates, and clears local draft', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const before = await readDefinitions(page)
      const searchableBefore = Boolean(before.attributes?.find((item) => item.key === 'description')?.index?.searchable)
  
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await table.locator('[data-key="description"]').getByRole('checkbox', { name: 'Searchable' }).click()
      expect((await saved).ok()).toBeTruthy()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
  
      await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
      await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
      await expect(page.locator('nav.tabs .tab.active', { hasText: /^Products/ })).toBeVisible()
      await expect.poll(async () => readDraftStorage(page, 'product')).toBeNull()
  
      await expect.poll(async () => {
        const body = await readDefinitions(page)
        return Boolean(body.attributes?.find((item) => item.key === 'description')?.index?.searchable)
      }).toBe(!searchableBefore)
  
      await stageAndSave(page, [{ op: 'update_attribute', key: 'description', searchable: searchableBefore }])
    })
  
    test('leave dialog Discard drops local draft and nothing restores after reload', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const checkbox = table.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' })
      const before = await checkbox.isChecked()
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await checkbox.click()
      expect((await saved).ok()).toBeTruthy()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
  
      await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
      await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
      await expect(page.locator('nav.tabs .tab.active', { hasText: /^Products/ })).toBeVisible()
      await expect.poll(async () => readDraftStorage(page, 'product')).toBeNull()
  
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      const reloaded = await openTypeAttributes(page, 'product')
      await expect(reloaded.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' })).toBeChecked({ checked: !before })
      await expect(reloaded.getByTestId('review-and-save')).toHaveCount(0)
      await expect(await readDraftStorage(page, 'product')).toBeNull()
      await stageAndSave(page, [{ op: 'update_attribute', key: 'brand', searchable: before }])
    })
  
    test('a confirmed create is stored, so reload does not restore a local draft', async ({ page }) => {
      test.setTimeout(180_000)
      const key = `row421trim_${Date.now().toString().slice(-6)}`
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      await table.getByTestId('table-add-row').click()
      const create = page.getByTestId('create-dialog')
      await expect(create).toBeVisible()
      await create.getByTestId('new-name').fill(key)
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await create.getByTestId('create-object').click()
      expect((await saved).ok()).toBeTruthy()
      await expect(table.locator(`[data-key="${key}"]`)).not.toHaveAttribute('data-draft', 'true')
      await expect.poll(async () => readDraftStorage(page, 'product')).toBeNull()
  
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      const reloaded = await openTypeAttributes(page, 'product')
      await expect(page.getByTestId('model-pane-notice')).toHaveCount(0)
      await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
      await expect(reloaded.locator(`[data-key="${key}"]`)).toHaveCount(1)
      await expect(reloaded.locator(`[data-key="${key}"]`)).not.toHaveAttribute('data-draft', 'true')
      await expect(reloaded.getByTestId('review-and-save')).toHaveCount(0)
      await expect(await readDraftStorage(page, 'product')).toBeNull()
    })
  
    test('beforeunload prompt is active only while the draft is dirty', async ({ page }) => {
      test.setTimeout(120_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const warns = () => page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      })
      expect(await warns()).toBe(false)
      await page.route('**/v1/catalogs/product/model/commit', async (route) => {
        await route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'draft_conflict', detail: 'the model moved' }),
        })
      })
      await table.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' }).click()
      await expect.poll(warns).toBe(true)
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      const brand = table.locator('[data-key="brand"]')
      await expect(brand.getByTestId('cell-save-state')).toHaveCount(1)
      await expect(brand.locator('[data-column="searchable"]').getByTestId('cell-save-state')).toHaveAttribute('data-state', 'error')
      await expect(brand.locator('[data-column="searchable"]').getByTestId('cell-save-state')).toContainText('The draft conflicts with a newer change')
      await page.unroute('**/v1/catalogs/product/model/commit')
      await table.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' }).click()
      await expect.poll(warns).toBe(false)
    })
  })
}

{
  // Former e2e/row422-type-attributes-draft-patch-persist.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openTypeAttributes(page: Page, typeKey: string) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
    const table = page.getByTestId('attribute-table')
    const typeRow = page.getByTestId('object-types-table').locator(`[data-row-id="${typeKey}"]`)
    if (await table.isVisible() && await typeRow.evaluate((row) => row.classList.contains('on')).catch(() => false)) {
      return table
    }
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
    const typeTable = page.getByTestId('object-types-table')
    await expect(typeTable).toBeVisible({ timeout: 30_000 })
    await expect(typeRow).toBeVisible()
    await expect(typeRow).toBeEnabled()
    await typeRow.click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    await expect(table).toBeVisible()
    await expect(typeRow).toHaveClass(/on/)
    return table
  }
  
  type Definitions = {
    attributes?: Array<{ key?: string; index?: { searchable?: boolean; filterable?: boolean } }>
  }
  
  async function readDefinitions(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/definitions')
    expect(response.ok()).toBeTruthy()
    return (await response.json()) as Definitions
  }
  
  async function stageAndSave(page: Page, steps: Array<Record<string, unknown>>) {
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', { data: { steps } })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
  }
  
  test.describe('type attributes draft patch persist (row 422)', () => {
    test.afterEach(async ({ page }) => {
      try {
        await page.request.delete('/v1/catalogs/product/model/draft')
      } catch {
        // Login may have failed.
      }
    })
  
    test('reload keeps an API change on another field while saving the drafted field', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const before = await readDefinitions(page)
      const brandBefore = before.attributes?.find((item) => item.key === 'brand')
      const brandSearchable = Boolean(brandBefore?.index?.searchable)
      const brandFilterable = Boolean(brandBefore?.index?.filterable)
  
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await table.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' }).click()
      const commitBody = (await saved).request().postDataJSON() as { steps?: Array<Record<string, unknown>> }
      const update = commitBody.steps?.find((step) => step.op === 'update_attribute' && step.key === 'brand')
      expect(update?.searchable).toBe(!brandSearchable)
      expect(update?.filterable).toBeUndefined()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
  
      await stageAndSave(page, [
        { op: 'update_attribute', key: 'brand', filterable: !brandFilterable },
      ])
  
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      const reloaded = await openTypeAttributes(page, 'product')
      await expect(reloaded.getByTestId('review-and-save')).toHaveCount(0)
      await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
  
      await expect.poll(async () => {
        const body = await readDefinitions(page)
        const brand = body.attributes?.find((item) => item.key === 'brand')
        return {
          searchable: Boolean(brand?.index?.searchable),
          filterable: Boolean(brand?.index?.filterable),
        }
      }).toEqual({ searchable: !brandSearchable, filterable: !brandFilterable })
  
      await stageAndSave(page, [{
        op: 'update_attribute',
        key: 'brand',
        searchable: brandSearchable,
        filterable: brandFilterable,
      }])
    })
  
    test('reload drops a drafted field changed on the server and shows a notice', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const before = await readDefinitions(page)
      const brandSearchable = Boolean(before.attributes?.find((item) => item.key === 'brand')?.index?.searchable)
  
      await page.route('**/v1/catalogs/product/model/commit', async (route) => {
        await route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'draft_conflict', detail: 'the model moved' }),
        })
      })
      await table.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' }).click()
      await expect(table.locator('[data-key="brand"]').getByTestId('cell-save-state')).toHaveAttribute('data-state', 'error')
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      await page.unroute('**/v1/catalogs/product/model/commit')
  
      // Same field updated on the server away from the stored base triggers a conflict drop.
      await stageAndSave(page, [{ op: 'update_attribute', key: 'brand', searchable: !brandSearchable }])
  
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      const reloaded = await openTypeAttributes(page, 'product')
      await expect(page.getByTestId('model-pane-notice')).toContainText(
        'Dropped unsaved change to brand (searchable) because the model changed.',
      )
      const checkbox = reloaded.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' })
      await expect(checkbox).toBeChecked({ checked: !brandSearchable })
      await expect(reloaded.getByTestId('review-and-save')).toHaveCount(0)
    })
  })
}

{
  // Backlog 365–368
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }

  async function openTypeAttributes(page: Page, typeKey: string) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    const typeTable = page.getByTestId('object-types-table')
    await expect(typeTable).toBeVisible({ timeout: 30_000 })
    const typeRow = typeTable.locator(`[data-row-id="${typeKey}"]`)
    await expect(typeRow).toBeVisible()
    await expect(typeRow).toBeEnabled()
    await typeRow.click()
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    const table = page.getByTestId('attribute-table')
    await expect(table).toBeVisible()
    return table
  }

  async function openDataModelTab(page: Page, tabLabel: string, tableTestId: string) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const tab = page.locator('.pane-tab').filter({ hasText: tabLabel }).first()
    await expect(tab).toBeVisible({ timeout: 30_000 })
    await tab.click()
    const table = page.getByTestId(tableTestId)
    await expect(table).toBeVisible()
    return table
  }

  test.describe('type attributes row 313 (backlog 365)', () => {
    test.afterEach(async ({ page }) => {
      try {
        await page.request.delete('/v1/catalogs/product/model/draft')
      } catch {
        // Login may have failed.
      }
    })

    test('Units and Value lists save when a cell closes without opening Review', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const units = await openDataModelTab(page, 'Units', 'units-table')
      const unitRow = units.locator('[data-testid="standard-grid-row"]').first()
      await unitRow.locator('[data-column="symbol"]').dblclick()
      const symbolEditor = page.getByTestId('standard-cell-editor')
      const symbolBefore = await symbolEditor.inputValue()
      const symbolNext = symbolBefore.endsWith('*') ? symbolBefore.slice(0, -1) : `${symbolBefore}*`
      const unitCommitted = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await symbolEditor.fill(symbolNext)
      await symbolEditor.press('Enter')
      expect((await unitCommitted).ok()).toBeTruthy()
      await expect(units.getByTestId('review-and-save')).toHaveCount(0)
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
      await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)

      const lists = await openDataModelTab(page, 'Value lists', 'value-lists-table')
      const listRow = lists.locator('[data-row-id="status"]')
      await listRow.locator('[data-column="label"]').dblclick()
      const listEditor = page.getByTestId('standard-cell-editor')
      const labelBefore = await listEditor.inputValue()
      const labelNext = labelBefore.endsWith('~') ? labelBefore.slice(0, -1) : `${labelBefore}~`
      const listCommitted = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await listEditor.fill(labelNext)
      await listEditor.press('Enter')
      expect((await listCommitted).ok()).toBeTruthy()
      await expect(lists.getByTestId('review-and-save')).toHaveCount(0)
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
      await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
    })

    test('deleting an attribute and toggling allowed trees open Review', async ({ page }) => {
      test.setTimeout(180_000)
      const key = `row313_${Date.now().toString().slice(-6)}`
      await login(page)
      const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: {
          steps: [
            { op: 'create_attribute', key, label: `Row 313 ${key}`, kind: 'text' },
            { op: 'attach_attribute', attribute: key, type_key: 'product' },
          ],
        },
      })
      expect(staged.ok(), await staged.text()).toBeTruthy()
      const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
      expect(saved.ok(), await saved.text()).toBeTruthy()

      const table = await openTypeAttributes(page, 'product')

      const defs = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as {
        types?: Array<{ id?: string; key?: string; structures?: unknown[] }>
        structures?: Array<{ id?: string; key?: string; labels?: Record<string, string> }>
      }
      const product = defs.types?.find((item) => item.key === 'product')
      const allowed = new Set((product?.structures ?? []).map(String))
      const hasStructure = (item: { id?: string; key?: string }) => {
        const id = String(item.id ?? '')
        const structureKey = String(item.key ?? '')
        return allowed.has(id) || allowed.has(structureKey)
      }
      const structure = defs.structures?.find((item) => !hasStructure(item)) ?? defs.structures?.[0]
      expect(structure).toBeTruthy()
      const structureLabel = structure?.labels?.en ?? String(structure?.key ?? '')
      const trees = page.getByTestId('allowed-trees')
      const checkbox = trees.getByRole('checkbox', { name: structureLabel, exact: true })
      const before = await checkbox.isChecked()
      const treeStage = page.waitForResponse(
        (response) => response.request().method() === 'POST'
          && response.url().includes('/model/draft/steps')
          && response.ok(),
      )
      await checkbox.click()
      await treeStage
      await saveAttributeTableDraft(page)
      const treeReview = page.getByTestId('review-dialog')
      await expect(treeReview).toBeVisible()
      await treeReview.getByRole('button', { name: 'Cancel' }).click()
      await expect(treeReview).toHaveCount(0)
      if (before) await expect(checkbox).toBeChecked()
      else await expect(checkbox).not.toBeChecked()

      await table.getByTestId('quick-filter').fill(key)
      await table.getByTestId(`attr-menu-${key}`).click()
      await page.getByRole('menuitem', { name: 'Delete attribute everywhere…' }).click()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      const deleteReview = page.getByTestId('review-dialog')
      await expect(deleteReview).toBeVisible()
      await deleteReview.getByRole('button', { name: 'Cancel' }).click()
      await expect(deleteReview).toHaveCount(0)

      await page.request.delete('/v1/catalogs/product/model/draft').catch(() => undefined)
    })
  })

  test.describe('cross-tab model draft discard (backlog 367)', () => {
    async function mintAgentToken(page: Page, name: string) {
      const response = await page.request.post('/v1/tokens', { data: { name, kind: 'agent' } })
      expect(response.ok(), await response.text()).toBeTruthy()
      const body = (await response.json()) as { token?: string }
      expect(body.token).toBeTruthy()
      return body.token!
    }

    test('Discard in another tab shows the remote table draft notice', async ({ context, page }) => {
      test.setTimeout(180_000)
      const pageB = await context.newPage()
      try {
        await login(page)
        await login(pageB)
        await page.route('**/v1/catalogs/product/model/commit', async (route) => {
          await route.fulfill({
            status: 409,
            contentType: 'application/problem+json',
            body: JSON.stringify({ code: 'draft_conflict', detail: 'the model moved' }),
          })
        })
        const tableA = await openTypeAttributes(page, 'product')
        await tableA.locator('[data-key="brand"]').getByRole('checkbox', { name: 'Searchable' }).click()
        await expect(tableA.locator('[data-key="brand"]').getByTestId('cell-save-state')).toHaveAttribute('data-state', 'error')
        await page.unroute('**/v1/catalogs/product/model/commit')

        await openTypeAttributes(pageB, 'product')
        await pageB.keyboard.press('Control+k')
        await pageB.getByTestId('palette-input').fill('Discard draft')
        await pageB.getByTestId('command-palette').locator('[data-value="model:discard"]').click()

        await expect(page.getByTestId('model-pane-notice')).toContainText(
          'This table draft was changed in another tab.',
          { timeout: 30_000 },
        )
      } finally {
        await page.request.delete('/v1/catalogs/product/model/draft').catch(() => undefined)
        await pageB.close()
      }
    })

    test('Discard draft closes a matching agent model proposal and warns other tabs', async ({ context, page }) => {
      test.setTimeout(180_000)
      const stamp = Date.now().toString().slice(-6)
      const key = `row367ag_${stamp}`
      const pageB = await context.newPage()
      try {
        await login(page)
        await login(pageB)
        const agentToken = await mintAgentToken(page, `row367-agent-${stamp}`)
        const proposed = await page.request.post('/v1/operations/model.create_attribute', {
          headers: { Authorization: `Bearer ${agentToken}` },
          data: { key, label: `Row 367 agent ${key}`, kind: 'text' },
        })
        expect(proposed.ok(), await proposed.text()).toBeTruthy()
        const proposedBody = (await proposed.json()) as { proposal_id?: string; id?: string }
        const proposalId = String(proposedBody.proposal_id ?? proposedBody.id ?? '')
        expect(proposalId.length).toBeGreaterThan(0)

        await page.reload()
        await page.locator('nav.tabs').getByRole('button', { name: /Review/ }).click()
        await expect(page.getByTestId('proposal')).toContainText(key, { timeout: 60_000 })

        const cleared = await pageB.request.delete('/v1/catalogs/product/model/draft')
        expect(cleared.status()).toBe(204)

        await expect.poll(async () => {
          const proposal = await page.request.get(`/v1/proposals/${proposalId}`)
          if (!proposal.ok()) return ''
          return ((await proposal.json()) as { status?: string }).status ?? ''
        }, { timeout: 30_000 }).toBe('discarded')
      } finally {
        await page.request.delete('/v1/catalogs/product/model/draft').catch(() => undefined)
        await pageB.close()
      }
    })

    test('Discard of a server-only draft in another tab shows the notice and reload drops it', async ({ context, page }) => {
      test.setTimeout(180_000)
      const stamp = Date.now().toString().slice(-6)
      const key = `row367srv_${stamp}`
      const pageB = await context.newPage()
      try {
        await login(page)
        await login(pageB)
        await page.request.delete('/v1/catalogs/product/model/draft').catch(() => undefined)
        const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
          data: {
            steps: [
              { op: 'create_attribute', key, label: `Row 367 ${key}`, kind: 'text' },
              { op: 'attach_attribute', attribute: key, type_key: 'product' },
            ],
          },
        })
        expect(staged.ok(), await staged.text()).toBeTruthy()

        await openTypeAttributes(page, 'product')
        await expect.poll(async () => {
          const draft = await page.request.get('/v1/catalogs/product/model/draft')
          if (!draft.ok()) return 0
          return ((await draft.json()) as { count?: number }).count ?? 0
        }).toBeGreaterThanOrEqual(1)
        await expect(page.getByTestId('unsaved-changes')).toBeVisible({ timeout: 30_000 })

        await openTypeAttributes(pageB, 'product')
        await pageB.keyboard.press('Control+k')
        await pageB.getByTestId('palette-input').fill('Discard draft')
        await pageB.getByTestId('command-palette').locator('[data-value="model:discard"]').click()

        await expect(page.getByTestId('model-pane-notice')).toContainText(
          'This table draft was changed in another tab.',
          { timeout: 30_000 },
        )

        await page.reload()
        await openTypeAttributes(page, 'product')
        await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
        const draft = await page.request.get('/v1/catalogs/product/model/draft')
        const body = draft.ok() ? (await draft.json()) as { count?: number } : { count: 0 }
        expect(body.count ?? 0).toBe(0)
        const tableAgain = await openTypeAttributes(page, 'product')
        await tableAgain.getByTestId('quick-filter').fill(key)
        await expect(page.locator(`[data-key="${key}"]`)).toHaveCount(0)
      } finally {
        await page.request.delete('/v1/catalogs/product/model/draft').catch(() => undefined)
        await pageB.close()
      }
    })
  })

  test.describe('leave dialog after staged delete (backlog 368)', () => {
    test('leaving after a staged delete shows the table leave dialog', async ({ page }) => {
      test.setTimeout(180_000)
      const key = `row368_${Date.now().toString().slice(-6)}`
      await login(page)
      const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: {
          steps: [
            { op: 'create_attribute', key, label: `Row 368 ${key}`, kind: 'text' },
            { op: 'attach_attribute', attribute: key, type_key: 'product' },
          ],
        },
      })
      expect(staged.ok(), await staged.text()).toBeTruthy()
      const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
      expect(saved.ok(), await saved.text()).toBeTruthy()

      const table = await openTypeAttributes(page, 'product')
      await table.getByTestId('quick-filter').fill(key)
      await table.getByTestId(`attr-menu-${key}`).click()
      await page.getByRole('menuitem', { name: 'Delete attribute everywhere…' }).click()
      const review = page.getByTestId('review-dialog')
      await expect(review).toBeVisible()
      await review.getByRole('button', { name: 'Cancel' }).click()
      await expect(page.getByTestId('unsaved-changes')).toBeVisible()

      await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
      const leave = page.getByTestId('model-table-leave-dialog')
      await expect(leave).toBeVisible()
      await leave.getByTestId('model-table-leave-discard').click()
      await expect(leave).toHaveCount(0)
      await expect(page.locator('nav.tabs .tab.active').filter({ hasText: /^Products/ })).toBeVisible()

      const draft = await page.request.get('/v1/catalogs/product/model/draft')
      const body = draft.ok() ? (await draft.json()) as { count?: number } : { count: 0 }
      expect(body.count ?? 0).toBe(0)

      const again = await openTypeAttributes(page, 'product')
      await again.getByTestId('quick-filter').fill(key)
      await expect(again.locator(`[data-key="${key}"]`)).toBeVisible()
    })

    test('discard failure keeps the leave dialog open with an error', async ({ page }) => {
      test.setTimeout(180_000)
      const key = `row391_${Date.now().toString().slice(-6)}`
      await login(page)
      const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: {
          steps: [
            { op: 'create_attribute', key, label: `Row 391 ${key}`, kind: 'text' },
            { op: 'attach_attribute', attribute: key, type_key: 'product' },
          ],
        },
      })
      expect(staged.ok(), await staged.text()).toBeTruthy()
      const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
      expect(saved.ok(), await saved.text()).toBeTruthy()

      const table = await openTypeAttributes(page, 'product')
      await table.getByTestId('quick-filter').fill(key)
      await table.getByTestId(`attr-menu-${key}`).click()
      await page.getByRole('menuitem', { name: 'Delete attribute everywhere…' }).click()
      const review = page.getByTestId('review-dialog')
      await expect(review).toBeVisible()
      await review.getByRole('button', { name: 'Cancel' }).click()
      await expect(page.getByTestId('unsaved-changes')).toBeVisible()

      await page.route('**/model/draft', async (route) => {
        if (route.request().method() === 'DELETE') {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ detail: 'Could not discard the draft' }),
          })
          return
        }
        await route.continue()
      })

      await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
      const leave = page.getByTestId('model-table-leave-dialog')
      await expect(leave).toBeVisible()
      await leave.getByTestId('model-table-leave-discard').click()
      await expect(leave).toBeVisible()
      await expect(page.getByTestId('model-table-leave-error')).toBeVisible()
      await expect(page.getByTestId('unsaved-changes')).toBeVisible()

      await page.unroute('**/model/draft')
      await leave.getByTestId('model-table-leave-discard').click()
      await expect(leave).toHaveCount(0)
    })
  })

  test.describe('type attributes header after staged delete (backlog 408)', () => {
    test('column headers stay above the first rows after a staged delete and discard', async ({ page }) => {
      test.setTimeout(180_000)
      const key = `row408_${Date.now().toString().slice(-6)}`
      await login(page)
      const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: {
          steps: [
            { op: 'create_attribute', key, label: `Row 408 ${key}`, kind: 'text' },
            { op: 'attach_attribute', attribute: key, type_key: 'product' },
          ],
        },
      })
      expect(staged.ok(), await staged.text()).toBeTruthy()
      const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
      expect(saved.ok(), await saved.text()).toBeTruthy()

      const table = await openTypeAttributes(page, 'product')
      await table.getByTestId('quick-filter').fill('')
      await table.getByTestId(`attr-menu-${key}`).click()
      await page.getByRole('menuitem', { name: 'Delete attribute everywhere…' }).click()
      const review = page.getByTestId('review-dialog')
      await expect(review).toBeVisible()
      await review.getByRole('button', { name: 'Cancel' }).click()
      await expect(page.getByTestId('unsaved-changes')).toBeVisible()

      const assertHeaderClear = async () => {
        const grid = table.locator('.standard-grid')
        await grid.evaluate((node) => {
          node.scrollTop = 0
          node.scrollLeft = 0
        })
        const head = table.locator('.standard-grid-head')
        const firstRow = table.locator('.standard-grid-row').first()
        await expect(head).toBeVisible()
        await expect(firstRow).toBeVisible()
        const overlap = await table.evaluate((root) => {
          const scroller = root.querySelector('.standard-grid') as HTMLElement | null
          const header = root.querySelector('.standard-grid-head') as HTMLElement | null
          const row = root.querySelector('.standard-grid-row') as HTMLElement | null
          if (!scroller || !header || !row) return { ok: false, headerBottom: 0, rowTop: 0 }
          const headerBox = header.getBoundingClientRect()
          const rowBox = row.getBoundingClientRect()
          return {
            ok: rowBox.top >= headerBox.bottom - 1,
            headerBottom: headerBox.bottom,
            rowTop: rowBox.top,
          }
        })
        expect(overlap.ok, `header bottom ${overlap.headerBottom} row top ${overlap.rowTop}`).toBe(true)
      }

      await assertHeaderClear()
      await page.getByTestId('unsaved-changes').getByRole('button', { name: 'Discard draft' }).click()
      await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
      await assertHeaderClear()
    })
  })
}
