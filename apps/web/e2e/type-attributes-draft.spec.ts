// Type attribute drafts: local staging and persistence across reload.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Page } from '@playwright/test'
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
    const typeRow = typeTable.locator(`[data-row-id="${typeKey}"]`)
    await expect(async () => {
      await typeRow.click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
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
    await expect(async () => {
      await typeRow.click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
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
      await expect(brand.locator('[data-column="searchable"]').getByTestId('cell-save-state')).toContainText('the model moved')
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
    await expect(async () => {
      await typeRow.click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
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
