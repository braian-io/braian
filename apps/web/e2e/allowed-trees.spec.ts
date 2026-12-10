// Allowed trees: review, save, and the state lock.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type APIResponse, type Locator, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { saveAttributeTableDraft } from './allowed-trees-table-draft'
import { openSignedIn } from './session'

{
  // Former e2e/row129-allowed-trees.spec.ts
  const shots = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row129-allowed-trees')
  mkdirSync(shots, { recursive: true })
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openProductAttributes(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    const typeRow = page.getByTestId('object-types-table').locator('[data-row-id="product"]')
    await expect(async () => {
      await typeRow.click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    const table = page.getByTestId('attribute-table')
    await expect(table).toBeVisible()
    return table
  }
  
  async function draft(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/model/draft')
    return (await response.json()) as { count?: number; steps?: Array<{ op?: string; key?: string }> }
  }
  
  async function definitions(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/definitions')
    return (await response.json()) as {
      types?: Array<{ key?: string; structures?: string[] }>
      structures?: Array<{ id?: string; key?: string; groups?: Array<{ key?: string }> }>
    }
  }
  
  async function productStructures(page: Page) {
    const body = await definitions(page)
    return body.types?.find((type) => type.key === 'product')?.structures ?? []
  }
  
  async function body(response: APIResponse) {
    const text = await response.text()
    try {
      return JSON.parse(text)
    } catch {
      return { raw: text.slice(0, 500) }
    }
  }
  
  async function createFixture(page: Page) {
    const stamp = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
    const structureKey = `row129_${stamp}`
    const groupKey = `group_${stamp}`
    const label = `Row129 ${stamp}`
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
      data: {
        steps: [
          { op: 'create_structure', key: structureKey, label },
          { op: 'create_group', structure: structureKey, group: groupKey, label: `${label} group` },
        ],
      },
    })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
    const afterSetup = await definitions(page)
    const fixture = afterSetup.structures?.find((item) => item.key === structureKey)
    expect(fixture?.groups?.some((group) => group.key === groupKey)).toBe(true)
    const baseline = await productStructures(page)
    return { structureKey, groupKey, label, id: String(fixture?.id ?? ''), baseline }
  }
  
  async function removeFixture(page: Page, structureKey: string, baseline: string[]) {
    const current = await definitions(page)
    const ownedId = current.structures?.find((item) => item.key === structureKey)?.id
    if (ownedId && (await productStructures(page)).includes(ownedId)) {
      await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { operation: 'model.set_structures', args: { type_key: 'product', structures: baseline } },
      })
      await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    }
    const removed = await page.request.post('/v1/operations/model.delete_structure', {
      data: { structure: structureKey },
    })
    const removedBody = await body(removed)
    const proposalId = removedBody.proposal_id ?? removedBody.id
    if (proposalId) {
      await page.request.post(`/v1/proposals/${proposalId}/accept`, { data: {} })
    }
    if (((await draft(page)).count ?? 0) > 0) {
      await page.request.delete('/v1/catalogs/product/model/draft')
    }
  }
  
  type Fixture = Awaited<ReturnType<typeof createFixture>>
  
  test('an allowed-tree toggle reviews before it saves, and Cancel discards only that change', async ({ page }) => {
    test.setTimeout(240_000)
    let savePosts = 0
    let directPut = 0
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/v1/catalogs/product/model/draft/save')) savePosts += 1
      if (request.method() === 'PUT' && /\/v1\/(types|structures)/.test(request.url())) directPut += 1
    })
  
    let fixture: Fixture | undefined
    let loggedIn = false
    try {
      await login(page)
      loggedIn = true
      expect((await draft(page)).count ?? 0).toBe(0)
  
      fixture = await createFixture(page)
      const table = await openProductAttributes(page)
      const tree = page.getByTestId('allowed-trees')
      const checkbox = tree.getByRole('checkbox', { name: fixture.label })
      await expect(checkbox).not.toBeChecked()
  
      const layout = await checkbox.evaluate((input) => {
        const label = input.closest('label') as HTMLLabelElement | null
        const box = (element: Element | null) => {
          const rect = element?.getBoundingClientRect()
          return rect
            ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height }
            : null
        }
        const text = label?.lastChild
        let textBox = null
        if (text) {
          const range = document.createRange()
          range.selectNodeContents(text)
          const rect = range.getBoundingClientRect()
          textBox = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height }
        }
        return { input: box(input), label: box(label), text: textBox }
      })
      const tableBox = await table.getByRole('checkbox').first().boundingBox()
      expect(tableBox).toBeTruthy()
      expect(layout.input).toBeTruthy()
      expect(layout.label).toBeTruthy()
      expect(layout.text).toBeTruthy()
      expect(Math.abs((layout.input?.width ?? 0) - (tableBox?.width ?? 0))).toBeLessThanOrEqual(0.5)
      expect(Math.abs((layout.input?.height ?? 0) - (tableBox?.height ?? 0))).toBeLessThanOrEqual(0.5)
      expect(layout.text?.left ?? 0).toBeGreaterThanOrEqual((layout.input?.right ?? 0) - 0.5)
      expect(layout.text?.top ?? 0).toBeLessThan(layout.input?.bottom ?? 0)
      expect(layout.label?.height ?? 999).toBeLessThan((layout.input?.height ?? 0) + 10)
      await page.screenshot({ path: `${shots}/row129-00-allowed-trees-layout.png` })
  
      let delayDraft = true
      await page.route('**/v1/catalogs/product/model/draft', async (route) => {
        if (delayDraft && route.request().method() === 'GET') {
          await new Promise((resolve) => setTimeout(resolve, 1_200))
        }
        await route.continue()
      })
      await checkbox.click()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      await expect(page.getByTestId('review-loading')).toBeVisible({ timeout: 5_000 })
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
      expect(savePosts).toBe(0)
      expect(await productStructures(page)).toEqual(fixture.baseline)
      await page.screenshot({ path: `${shots}/row129-05-review-loading.png` })
  
      const dialog = page.getByTestId('review-dialog')
      await expect(dialog).toBeVisible({ timeout: 20_000 })
      delayDraft = false
      await page.unroute('**/v1/catalogs/product/model/draft')
      const review = await dialog.evaluate((element) => {
        const text = (id: string | null) => id ? document.getElementById(id)?.textContent ?? '' : ''
        return {
          title: text(element.getAttribute('aria-labelledby')),
          description: text(element.getAttribute('aria-describedby')),
        }
      })
      expect(review.title).toBe('Review change')
      // The highlighted step already names the trees. The description is neutral.
      expect(review.description).toBe('Review the change before it is saved.')
      await expect(dialog.getByTestId('review-steps').getByText(/Allowed trees for Product:/)).toHaveCount(1)
      expect(review.description).not.toContain(fixture.structureKey)
      expect(review.description).not.toContain('product')
      await expect(dialog.getByTestId('confirm-review')).toHaveText('Save')
      await expect(dialog.getByTestId('confirm-review')).not.toHaveClass(/btn-danger/)
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible()
      await expect(page.getByTestId('review-save')).toBeDisabled()
      await expect(page.getByTestId('discard-draft')).toBeDisabled()
      expect(savePosts).toBe(0)
      expect(directPut).toBe(0)
      expect(await productStructures(page)).toEqual(fixture.baseline)
      await page.screenshot({ path: `${shots}/row129-01-review-dialog.png` })
  
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect.poll(async () => (await draft(page)).count ?? 0, { timeout: 10_000 }).toBe(0)
      expect(savePosts).toBe(0)
      expect(await productStructures(page)).toEqual(fixture.baseline)
      const readFocus = () => page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null
        if (!element) return null
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        const outlineWidth = Number.parseFloat(style.outlineWidth) || 0
        const outlineOffset = Number.parseFloat(style.outlineOffset) || 0
        return {
          tag: element.tagName,
          type: (element as HTMLInputElement).type,
          inAllowedTrees: Boolean(element.closest('[data-testid="allowed-trees"]')),
          ringWidth: rect.width + 2 * outlineWidth + 2 * outlineOffset,
          ringHeight: rect.height + 2 * outlineWidth + 2 * outlineOffset,
          outlineWidth,
          outlineOffset,
        }
      })
      await expect.poll(async () => (await readFocus())?.inAllowedTrees, { timeout: 5_000 }).toBe(true)
      const focus = await readFocus()
      expect(focus?.inAllowedTrees, JSON.stringify(focus)).toBe(true)
      expect(focus?.tag).toBe('INPUT')
      expect(focus?.type).toBe('checkbox')
      expect(focus?.ringWidth ?? 999).toBeLessThan(40)
      expect(focus?.ringHeight ?? 999).toBeLessThan(40)
      await page.screenshot({ path: `${shots}/row129-03-focus-after-esc.png` })
  
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      const reloadedTable = await openProductAttributes(page)
      const cancelCheckbox = page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })
      if (await cancelCheckbox.isChecked()) {
        await cancelCheckbox.click()
      }
      await expect(cancelCheckbox).not.toBeChecked()
      await cancelCheckbox.click()
      await expect(reloadedTable.getByTestId('review-and-save')).toHaveCount(0)
      const cancelDialog = page.getByTestId('review-dialog')
      await expect(cancelDialog).toBeVisible({ timeout: 15_000 })
      await cancelDialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(cancelDialog).toHaveCount(0)
      await expect.poll(async () => (await draft(page)).count ?? 0, { timeout: 10_000 }).toBe(0)
      expect(savePosts).toBe(0)
      expect(await productStructures(page)).toEqual(fixture.baseline)
  
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      await openProductAttributes(page)
      const saveCheckbox = page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })
      await expect(saveCheckbox).not.toBeChecked()
      await saveCheckbox.click()
      const saveTable = page.getByTestId('attribute-table')
      await expect(saveTable.getByTestId('review-and-save')).toHaveCount(0)
      const again = page.getByTestId('review-dialog')
      await expect(again).toBeVisible({ timeout: 15_000 })
      const save = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/draft/save') && response.request().method() === 'POST')
      await again.getByTestId('confirm-review').click()
      expect((await save).ok()).toBeTruthy()
      expect(savePosts).toBe(1)
      await expect(again).toHaveCount(0)
      await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
  
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      await openProductAttributes(page)
      const keptCheckbox = page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })
      await expect(keptCheckbox).toBeChecked()
      expect(await productStructures(page)).toContain(fixture.id)
      await page.screenshot({ path: `${shots}/row129-04-after-save-reload.png` })
  
      await keptCheckbox.click()
      const restoreTable = page.getByTestId('attribute-table')
      await expect(restoreTable.getByTestId('review-and-save')).toHaveCount(0)
      const restore = page.getByTestId('review-dialog')
      await expect(restore).toBeVisible({ timeout: 15_000 })
      const restoreSave = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/draft/save') && response.request().method() === 'POST')
      await restore.getByTestId('confirm-review').click()
      expect((await restoreSave).ok()).toBeTruthy()
      await expect(restore).toHaveCount(0)
  
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      await openProductAttributes(page)
      await expect(page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })).not.toBeChecked()
      expect(await productStructures(page)).toEqual(fixture.baseline)
      await page.screenshot({ path: `${shots}/row129-07-restored.png` })
  
      await removeFixture(page, fixture.structureKey, fixture.baseline)
      expect((await draft(page)).count ?? 0).toBe(0)
      expect(await productStructures(page)).toEqual(fixture.baseline)
      expect((await definitions(page)).structures?.some((item) => item.key === fixture?.structureKey)).toBe(false)
    } finally {
      if (loggedIn && fixture) {
        try {
          await removeFixture(page, fixture.structureKey, fixture.baseline)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
  
  test('Cancel reverts only the allowed-tree step and keeps unrelated draft work', async ({ page }) => {
    test.setTimeout(180_000)
    const unrelatedKey = `unrelated_${Date.now().toString().slice(-6)}`
    let fixture: Fixture | undefined
    let loggedIn = false
    try {
      await login(page)
      loggedIn = true
      expect((await draft(page)).count ?? 0).toBe(0)
  
      fixture = await createFixture(page)
      const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { operation: 'model.create_type', args: { key: unrelatedKey, label: 'Unrelated row129' } },
      })
      expect(staged.ok(), await staged.text()).toBeTruthy()
  
      await openProductAttributes(page)
      const checkbox = page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })
      const unrelatedTable = page.getByTestId('attribute-table')
      await checkbox.click()
      await expect(unrelatedTable.getByTestId('review-and-save')).toHaveCount(0)
      const dialog = page.getByTestId('review-dialog')
      await expect(dialog).toBeVisible({ timeout: 15_000 })
      await expect(page.getByTestId('review-save')).toBeDisabled()
      await expect(page.getByTestId('discard-draft')).toBeDisabled()
  
      // Row 129f: the allowed-tree review ignores outside clicks while the
      // structure step is pending. It is decided with Cancel, Save, X or Escape.
      await page.locator('.overlay').click({ position: { x: 10, y: 10 } })
      await expect(dialog).toBeVisible()
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toHaveCount(0)
      await expect.poll(async () => (await draft(page)).count ?? 0, { timeout: 10_000 }).toBe(1)
      const remaining = await draft(page)
      expect(remaining.steps).toHaveLength(1)
      expect(remaining.steps?.[0]?.op).toBe('create_type')
      expect(remaining.steps?.[0]?.key).toBe(unrelatedKey)
      expect(await productStructures(page)).toEqual(fixture.baseline)
      await expect(page.getByTestId('unsaved-changes')).toBeVisible()
      await page.screenshot({ path: `${shots}/row129-06-cancel-revert-kept-draft.png` })
    } finally {
      if (loggedIn && fixture) {
        try {
          await removeFixture(page, fixture.structureKey, fixture.baseline)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
}

{
  // Former e2e/row129c-allowed-trees-review.spec.ts
  const shots = process.env.BRAIAN_ROW129C_SHOTS
    ?? resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row129c-allowed-trees')
  mkdirSync(shots, { recursive: true })
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openProductAttributes(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    const typeRow = page.getByTestId('object-types-table').locator('[data-row-id="product"]')
    await expect(async () => {
      await typeRow.click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    const table = page.getByTestId('attribute-table')
    await expect(table).toBeVisible()
    return table
  }
  
  async function openDataModel(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const structures = page.locator('.pane-tab').filter({ hasText: 'Structures' }).first()
    await expect(structures).toBeVisible({ timeout: 30_000 })
    await structures.click()
    await expect(page.getByTestId('structure-food')).toBeVisible({ timeout: 30_000 })
  }
  
  async function draft(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/model/draft')
    return (await response.json()) as {
      count?: number
      steps?: Array<{ op?: string; type_key?: string; structures?: string[] }>
    }
  }
  
  async function definitions(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/definitions')
    return (await response.json()) as {
      types?: Array<{ key?: string; singular?: { en?: string }; plural?: { en?: string }; structures?: string[] }>
      structures?: Array<{ id?: string; key?: string; labels?: { en?: string }; groups?: Array<{ key?: string }> }>
    }
  }
  
  async function productStructures(page: Page) {
    const body = await definitions(page)
    return body.types?.find((type) => type.key === 'product')?.structures ?? []
  }
  
  function pluralOf(page: Page) {
    return definitions(page).then((body) => {
      const article = body.types?.find((type) => type.key === 'article') ?? body.types?.find((type) => type.singular?.en === 'Article')
      return article?.plural?.en ?? ''
    })
  }
  
  function articleName(page: Page) {
    return definitions(page).then((body) => {
      const article = body.types?.find((type) => type.key === 'article') ?? body.types?.find((type) => type.singular?.en === 'Article')
      return article?.singular?.en ?? 'Article'
    })
  }
  
  function articleKey(page: Page) {
    return definitions(page).then((body) => {
      const article = body.types?.find((type) => type.key === 'article') ?? body.types?.find((type) => type.singular?.en === 'Article')
      return article?.key ?? 'article'
    })
  }
  
  async function body(response: APIResponse) {
    const text = await response.text()
    try {
      return JSON.parse(text)
    } catch {
      return { raw: text.slice(0, 500) }
    }
  }
  
  async function createFixture(page: Page) {
    const stamp = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
    const structureKey = `row129c_${stamp}`
    const groupKey = `group_${stamp}`
    const label = `Row129c ${stamp}`
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
      data: {
        steps: [
          { op: 'create_structure', key: structureKey, label },
          { op: 'create_group', structure: structureKey, group: groupKey, label: `${label} group` },
        ],
      },
    })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
    const afterSetup = await definitions(page)
    const fixture = afterSetup.structures?.find((item) => item.key === structureKey)
    expect(fixture?.groups?.some((group) => group.key === groupKey)).toBe(true)
    return { structureKey, groupKey, label, id: String(fixture?.id ?? ''), baseline: await productStructures(page) }
  }
  
  async function createStructure(page: Page, label: string) {
    const stamp = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
    const structureKey = `row129c_del_${stamp}`
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
      data: { steps: [{ op: 'create_structure', key: structureKey, label }] },
    })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
    const body = await definitions(page)
    const fixture = body.structures?.find((item) => item.key === structureKey)
    return { structureKey, label, id: String(fixture?.id ?? '') }
  }
  
  async function deleteStructure(page: Page, structureKey: string) {
    const current = await definitions(page)
    if (!current.structures?.some((item) => item.key === structureKey)) return
    const removed = await page.request.post('/v1/operations/model.delete_structure', {
      data: { structure: structureKey },
    })
    const removedBody = await body(removed)
    const proposalId = removedBody.proposal_id ?? removedBody.id
    if (proposalId) {
      await page.request.post(`/v1/proposals/${proposalId}/accept`, { data: {} })
    }
  }
  
  async function restoreArticle(page: Page, plural: string) {
    if (!plural || (await pluralOf(page)) === plural) return
    const key = await articleKey(page)
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
      data: { operation: 'model.update_type', args: { key, language: 'en', plural } },
    })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
  }
  
  async function removeFixture(page: Page, structureKey: string, baseline: string[]) {
    const current = await definitions(page)
    const ownedId = current.structures?.find((item) => item.key === structureKey)?.id
    if (ownedId && (await productStructures(page)).includes(ownedId)) {
      await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { operation: 'model.set_structures', args: { type_key: 'product', structures: baseline } },
      })
      await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    }
    await deleteStructure(page, structureKey)
    if (((await draft(page)).count ?? 0) > 0) {
      await page.request.delete('/v1/catalogs/product/model/draft')
    }
  }
  
  async function discardDraft(page: Page) {
    if (((await draft(page)).count ?? 0) > 0) {
      await page.request.delete('/v1/catalogs/product/model/draft')
    }
  }
  
  type Fixture = Awaited<ReturnType<typeof createFixture>>
  
  test('the review lists an earlier unsaved step and saves only after one approval', async ({ page }) => {
    test.setTimeout(240_000)
    let savePosts = 0
    let directPut = 0
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/v1/catalogs/product/model/draft/save')) savePosts += 1
      if (request.method() === 'PUT' && /\/v1\/(types|structures)/.test(request.url())) directPut += 1
    })
  
    let fixture: Fixture | undefined
    let originalPlural = ''
    let loggedIn = false
    try {
      await login(page)
      loggedIn = true
      expect((await draft(page)).count ?? 0).toBe(0)
      originalPlural = await pluralOf(page)
      const article = await articleName(page)
      const articleKeyValue = await articleKey(page)
  
      fixture = await createFixture(page)
      const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { operation: 'model.update_type', args: { key: articleKeyValue, language: 'en', plural: 'ArticlesX' } },
      })
      expect(staged.ok(), await staged.text()).toBeTruthy()
  
      await openProductAttributes(page)
      const checkbox = page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })
      await expect(checkbox).not.toBeChecked()
      await checkbox.click()
      await saveAttributeTableDraft(page)
  
      const dialog = page.getByTestId('review-dialog')
      await expect(dialog).toBeVisible({ timeout: 20_000 })
      const steps = dialog.getByTestId('review-step')
      await expect(steps).toHaveCount(2)
      await expect(dialog.getByTestId('review-steps')).toContainText(`Set the plural name of ${article} to ArticlesX`)
      await expect(dialog.getByTestId('review-steps')).toContainText('Allowed trees for Product:')
      await expect(dialog.getByTestId('review-steps')).toContainText(fixture.label)
      await expect(steps.nth(1)).toHaveAttribute('data-highlight', 'true')
      await expect(dialog.getByTestId('review-steps')).not.toContainText(fixture.structureKey)
      expect(savePosts).toBe(0)
      expect(directPut).toBe(0)
      expect(await pluralOf(page)).toBe(originalPlural)
      expect(await productStructures(page)).toEqual(fixture.baseline)
      await page.screenshot({ path: `${shots}/row129c-01-all-steps.png` })
  
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/draft/save') && response.request().method() === 'POST')
      await dialog.getByTestId('confirm-review').click()
      expect((await saved).ok()).toBeTruthy()
      await expect(dialog).toHaveCount(0)
  
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      await openProductAttributes(page)
      await expect(page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })).toBeChecked()
      expect(await pluralOf(page)).toBe('ArticlesX')
      expect(await productStructures(page)).toContain(fixture.id)
      await page.screenshot({ path: `${shots}/row129c-02-both-saved.png` })
    } finally {
      if (loggedIn) {
        try {
          await discardDraft(page)
          if (fixture) await removeFixture(page, fixture.structureKey, fixture.baseline)
          await restoreArticle(page, originalPlural)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
  
  test('Cancel reverts the checkbox and the unsaved count before the remove request settles', async ({ page }) => {
    test.setTimeout(240_000)
    let fixture: Fixture | undefined
    let loggedIn = false
    let removeWaiting = false
    try {
      await login(page)
      loggedIn = true
      expect((await draft(page)).count ?? 0).toBe(0)
      fixture = await createFixture(page)
      await openProductAttributes(page)
  
      await page.route('**/v1/catalogs/product/model/draft/steps', async (route) => {
        let requestBody: { remove?: number } | undefined
        try {
          requestBody = route.request().postDataJSON() as { remove?: number }
        } catch {
          requestBody = undefined
        }
        if (typeof requestBody?.remove !== 'number') {
          await route.continue()
          return
        }
        removeWaiting = true
        await new Promise((resolve) => setTimeout(resolve, 2_000))
        removeWaiting = false
        await route.continue()
      })
  
      const checkbox = page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })
      await checkbox.click()
      await saveAttributeTableDraft(page)
      const dialog = page.getByTestId('review-dialog')
      await expect(dialog).toBeVisible({ timeout: 20_000 })
      await dialog.getByRole('button', { name: 'Cancel' }).click()
  
      await expect(checkbox).not.toBeChecked({ timeout: 1_000 })
      await expect(page.getByTestId('unsaved-changes')).toHaveCount(0, { timeout: 1_000 })
      expect(removeWaiting).toBe(true)
      await page.screenshot({ path: `${shots}/row129c-03-immediate-cancel.png` })
  
      await expect.poll(async () => (await draft(page)).count ?? 0, { timeout: 15_000 }).toBe(0)
      expect(await productStructures(page)).toEqual(fixture.baseline)
    } finally {
      if (loggedIn && fixture) {
        try {
          await removeFixture(page, fixture.structureKey, fixture.baseline)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
  
  test('Cancel keeps an earlier set_structures step on the same type', async ({ page }) => {
    test.setTimeout(240_000)
    let fixture: Fixture | undefined
    let loggedIn = false
    let deletes = 0
    page.on('request', (request) => {
      if (request.method() === 'DELETE' && request.url().includes('/v1/catalogs/product/model/draft')) deletes += 1
    })
    try {
      await login(page)
      loggedIn = true
      expect((await draft(page)).count ?? 0).toBe(0)
      fixture = await createFixture(page)
      const foreign = await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { operation: 'model.set_structures', args: { type_key: 'product', structures: fixture.baseline } },
      })
      expect(foreign.ok(), await foreign.text()).toBeTruthy()
  
      await openProductAttributes(page)
      const checkbox = page.getByTestId('allowed-trees').getByRole('checkbox', { name: fixture.label })
      await expect(checkbox).not.toBeChecked()
      await checkbox.click()
      await saveAttributeTableDraft(page)
      const dialog = page.getByTestId('review-dialog')
      await expect(dialog).toBeVisible({ timeout: 20_000 })
      await dialog.getByRole('button', { name: 'Cancel' }).click()
  
      await expect(dialog).toHaveCount(0)
      await expect.poll(async () => (await draft(page)).count ?? 0, { timeout: 15_000 }).toBe(1)
      const remaining = await draft(page)
      expect(remaining.steps).toHaveLength(1)
      expect(remaining.steps?.[0]?.op).toBe('set_structures')
      expect(remaining.steps?.[0]?.type_key).toBe('product')
      expect(remaining.steps?.[0]?.structures).toEqual(fixture.baseline)
      expect(deletes).toBe(0)
      expect(await productStructures(page)).toEqual(fixture.baseline)
      await page.screenshot({ path: `${shots}/row129c-04-earlier-step-kept.png` })
    } finally {
      if (loggedIn && fixture) {
        try {
          await discardDraft(page)
          await removeFixture(page, fixture.structureKey, fixture.baseline)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
  
  test('the attribute table fits Show by default and a long attribute name', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    const table = await openProductAttributes(page)
    const header = table.locator('[data-column="showByDefault"]').first()
    await expect(header).toHaveAttribute('title', 'Show by default')
    expect(await header.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    const label = table.locator('[data-column="label"]').filter({ hasText: 'Country of origin' }).first()
    await expect(label).toHaveAttribute('title', 'Country of origin')
    expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: `${shots}/row129c-06-columns-fit.png` })
  })
  
  test('deleting a structure shows its label in one confirmation and never its key', async ({ page }) => {
    test.setTimeout(240_000)
    let fixture: Awaited<ReturnType<typeof createStructure>> | undefined
    let loggedIn = false
    try {
      await login(page)
      loggedIn = true
      expect((await draft(page)).count ?? 0).toBe(0)
      const label = `Row129c delete ${Date.now().toString().slice(-6)}`
      fixture = await createStructure(page, label)
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      await openDataModel(page)
  
      const structure = page.getByTestId(`structure-${fixture.structureKey}`)
      await expect(structure).toBeVisible({ timeout: 20_000 })
      await page.getByTestId(`structure-menu-${fixture.structureKey}`).click()
      await page.getByRole('menuitem', { name: 'Delete…' }).click()
  
      const dialogs = page.getByRole('dialog')
      await expect(dialogs).toHaveCount(1, { timeout: 20_000 })
      const dialog = dialogs.first()
      await expect(dialog).toContainText(`Delete structure ${label}`)
      // A single step is already the title, so there is no duplicate Model diff line.
      await expect(dialog.getByTestId('model-diff')).toHaveCount(0)
      await expect(dialog).not.toContainText(fixture.structureKey)
      await expect(page.getByTestId('structure-confirm')).toHaveCount(0)
      await expect(dialog.getByTestId('confirm-delete')).toBeVisible()
      await page.screenshot({ path: `${shots}/row129c-05-delete-label.png` })
  
      const accepted = page.waitForResponse((response) =>
        response.url().includes('/accept') && response.request().method() === 'POST')
      await dialog.getByTestId('confirm-delete').click()
      expect((await accepted).ok()).toBeTruthy()
      await expect(dialog).toHaveCount(0)
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      await openDataModel(page)
      await expect(page.getByTestId(`structure-${fixture.structureKey}`)).toHaveCount(0)
    } finally {
      if (loggedIn && fixture) {
        try {
          await discardDraft(page)
          await deleteStructure(page, fixture.structureKey)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
}

{
  // Former e2e/row129f-allowed-trees-state-lock.spec.ts
  const shots =
    process.env.BRAIAN_ROW129F_SHOTS
    ?? resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row129f-allowed-trees')
  
  type DraftStep = { op?: string; type_key?: string; structures?: string[]; key?: string }
  type Draft = { count?: number; steps?: DraftStep[] }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openObjectTypes(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    return page.getByTestId('object-types-table')
  }
  
  async function openProductAttributes(page: Page) {
    const table = await openObjectTypes(page)
    const typeRow = table.locator('[data-row-id="product"]')
    await expect(async () => {
      await typeRow.click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    const attributes = page.getByTestId('attribute-table')
    await expect(attributes).toBeVisible()
    return attributes
  }
  
  async function openDataModel(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const structures = page.locator('.pane-tab').filter({ hasText: 'Structures' }).first()
    await expect(structures).toBeVisible({ timeout: 30_000 })
    await structures.click()
    await expect(page.getByTestId('structure-food')).toBeVisible({ timeout: 30_000 })
  }
  
  async function draft(page: Page): Promise<Draft> {
    const response = await page.request.get('/v1/catalogs/product/model/draft')
    return (await response.json()) as Draft
  }
  
  async function definitions(page: Page) {
    const response = await page.request.get('/v1/catalogs/product/definitions')
    return (await response.json()) as {
      types?: Array<{ key?: string; structures?: string[] }>
      structures?: Array<{ id?: string; key?: string; labels?: { en?: string }; groups?: Array<{ key?: string }> }>
    }
  }
  
  async function productStructures(page: Page) {
    const body = await definitions(page)
    return body.types?.find((type) => type.key === 'product')?.structures ?? []
  }
  
  async function body(response: APIResponse) {
    const text = await response.text()
    try {
      return JSON.parse(text)
    } catch {
      return { raw: text.slice(0, 500) }
    }
  }
  
  async function createFixture(page: Page) {
    const stamp = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
    const structureKey = `row129f_${stamp}`
    const groupKey = `group_${stamp}`
    const label = `Row129f ${stamp}`
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
      data: {
        steps: [
          { op: 'create_structure', key: structureKey, label },
          { op: 'create_group', structure: structureKey, group: groupKey, label: `${label} group` },
        ],
      },
    })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
    const afterSetup = await definitions(page)
    const fixture = afterSetup.structures?.find((item) => item.key === structureKey)
    expect(fixture?.groups?.some((group) => group.key === groupKey)).toBe(true)
    return { structureKey, groupKey, label, id: String(fixture?.id ?? ''), baseline: await productStructures(page) }
  }
  
  type Fixture = Awaited<ReturnType<typeof createFixture>>
  
  async function setProductStructures(page: Page, structures: string[]) {
    const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', {
      data: { operation: 'model.set_structures', args: { type_key: 'product', structures } },
    })
    expect(staged.ok(), await staged.text()).toBeTruthy()
    const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    expect(saved.ok(), await saved.text()).toBeTruthy()
  }
  
  async function deleteStructure(page: Page, structureKey: string) {
    const current = await definitions(page)
    if (!current.structures?.some((item) => item.key === structureKey)) return
    const removed = await page.request.post('/v1/operations/model.delete_structure', {
      data: { structure: structureKey },
    })
    const removedBody = await body(removed)
    const proposalId = removedBody.proposal_id ?? removedBody.id
    if (proposalId) {
      await page.request.post(`/v1/proposals/${proposalId}/accept`, { data: {} })
    }
  }
  
  async function discardDraft(page: Page) {
    if (((await draft(page)).count ?? 0) > 0) await page.request.delete('/v1/catalogs/product/model/draft')
  }
  
  async function discardOpenProposals(page: Page) {
    const listed = await page.request.get('/v1/proposals?status=open&limit=200')
    if (!listed.ok()) return
    const body = (await listed.json()) as { proposals?: Array<{ id?: string }> }
    for (const proposal of body.proposals ?? []) {
      if (proposal.id) await page.request.post(`/v1/proposals/${proposal.id}/discard`).catch(() => undefined)
    }
  }
  
  async function removeFixture(page: Page, fixture: Fixture) {
    const current = await definitions(page)
    const ownedId = current.structures?.find((item) => item.key === fixture.structureKey)?.id
    if (ownedId && (await productStructures(page)).includes(ownedId)) {
      await setProductStructures(page, fixture.baseline)
    }
    await deleteStructure(page, fixture.structureKey)
    await discardDraft(page)
  }
  
  async function cancelReview(page: Page) {
    // The loading shell can give way to the loaded dialog between the check and
    // the click. Resolve the Cancel button in whichever surface is on screen.
    const cancel = page.getByTestId('review-loading').getByRole('button', { name: 'Cancel' })
      .or(page.getByTestId('review-dialog').getByRole('button', { name: 'Cancel' }))
    await cancel.click({ timeout: 20_000 })
    await expect(page.getByTestId('review-loading')).toHaveCount(0)
    await expect(page.getByTestId('review-dialog')).toHaveCount(0)
  }
  
  async function expectSingleReviewThenCancel(page: Page, checkbox: Locator, baseline: string[]) {
    await saveAttributeTableDraft(page)
    const dialog = page.getByTestId('review-dialog')
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(checkbox).toBeChecked()
    const after = await draft(page)
    expect(after.count).toBe(1)
    const steps = (after.steps ?? []).filter((step) => step.op === 'set_structures' && step.type_key === 'product')
    expect(steps).toHaveLength(1)
  
    await cancelReview(page)
    await expect(checkbox).not.toBeChecked({ timeout: 2_000 })
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0, { timeout: 2_000 })
    await expect.poll(async () => (await draft(page)).count ?? 0, { timeout: 15_000 }).toBe(0)
    expect(await productStructures(page)).toEqual(baseline)
  }
  
  async function boxCentre(checkbox: Locator) {
    const box = await checkbox.boundingBox()
    expect(box).toBeTruthy()
    return { x: box!.x, y: box!.y, width: box!.width, height: box!.height }
  }
  
  test('state lock ignores centre, corner, label and keyboard toggles and Cancel reverts', async ({ page }) => {
    test.setTimeout(420_000)
    let fixture: Fixture | undefined
    let loggedIn = false
    try {
      await login(page)
      loggedIn = true
      await discardDraft(page)
      expect((await draft(page)).count ?? 0).toBe(0)
      fixture = await createFixture(page)
      await openProductAttributes(page)
      const tree = page.getByTestId('allowed-trees')
      const label = tree.locator('label').filter({ hasText: fixture.label })
      const checkbox = label.locator("input[type='checkbox']")
      await expect(checkbox).not.toBeChecked()
  
      const expectBaseline = async () => {
        await expect(checkbox).not.toBeChecked()
        await expect(page.getByTestId('attribute-table').getByTestId('review-and-save')).toHaveCount(0)
        expect((await draft(page)).count ?? 0).toBe(0)
        expect(await productStructures(page)).toEqual(fixture?.baseline)
      }
      const expectEven = async () => {
        await expect(checkbox).not.toBeChecked()
        await expect(page.getByTestId('attribute-table').getByTestId('review-and-save')).toHaveCount(0)
        await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
        expect((await draft(page)).count ?? 0).toBe(0)
        expect(await productStructures(page)).toEqual(fixture?.baseline)
      }
  
      // Two real clicks at the box centre.
      await expectBaseline()
      let box = await boxCentre(checkbox)
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await expectEven()
  
      // Three clicks in a row at the centre.
      await expectBaseline()
      box = await boxCentre(checkbox)
      for (let index = 0; index < 3; index += 1) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      }
      await expectSingleReviewThenCancel(page, checkbox, fixture.baseline)
  
      // Opposite corners of the same 16px box.
      await expectBaseline()
      box = await boxCentre(checkbox)
      await page.mouse.click(box.x + 1, box.y + 1)
      await page.mouse.click(box.x + box.width - 1, box.y + box.height - 1)
      await expectEven()
  
      // The label, then the box.
      await expectBaseline()
      box = await boxCentre(checkbox)
      await label.click()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await expectEven()
  
      // The box, then the label.
      await expectBaseline()
      box = await boxCentre(checkbox)
      const labelBox = await label.boundingBox()
      expect(labelBox).toBeTruthy()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.click(labelBox!.x + labelBox!.width / 2, labelBox!.y + labelBox!.height / 2)
      await expectEven()
  
      // Keyboard Space twice, then Space followed by Enter, on the focused box.
      await expectBaseline()
      await checkbox.focus()
      await page.keyboard.press('Space')
      await page.keyboard.press('Space')
      await expectEven()
      await expectBaseline()
      await checkbox.focus()
      await page.keyboard.press('Space')
      await page.keyboard.press('Enter')
      await expectSingleReviewThenCancel(page, checkbox, fixture.baseline)
  
      // One Space still opens exactly one review.
      await expectBaseline()
      await checkbox.focus()
      await page.keyboard.press('Space')
      await expectSingleReviewThenCancel(page, checkbox, fixture.baseline)
    } finally {
      if (loggedIn && fixture) {
        try {
          await discardOpenProposals(page)
          await removeFixture(page, fixture)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
  
  test('delete-structure dialog says No values once, names Product, keeps the URL and leaves no Confirm footer', async ({ page }) => {
    test.setTimeout(300_000)
    let fixture: Fixture | undefined
    let loggedIn = false
    try {
      await login(page)
      loggedIn = true
      await discardDraft(page)
      expect((await draft(page)).count ?? 0).toBe(0)
      fixture = await createFixture(page)
      // Product uses the fixture tree, so deleting it should mention the link.
      await setProductStructures(page, [...fixture.baseline, fixture.id])
      await page.reload()
      await expect(page.getByTestId('dock')).toBeVisible()
      await openDataModel(page)
  
      await page.getByTestId(`structure-menu-${fixture.structureKey}`).click()
      const urlBefore = page.url()
      await page.getByRole('menuitem', { name: 'Delete…' }).click()
      const dialog = page.getByTestId('consequence')
      await expect(dialog).toBeVisible({ timeout: 20_000 })
  
      await expect(page).toHaveURL(urlBefore)
      await expect(dialog.getByTestId('delete-counts')).toHaveText('No values will be deleted')
      await expect(dialog).not.toContainText('0 values on 0 objects')
      await expect(dialog).not.toContainText('Affected objects: 0')
      await expect(dialog.getByTestId('allowed-trees-unlink')).toHaveText(
        'The Allowed trees link on Product is removed too.',
      )
      mkdirSync(shots, { recursive: true })
      await page.screenshot({ path: `${shots}/row129f-01-delete-dialog.png` })
  
      await expect(page.getByTestId('activity-log')).not.toContainText('Confirm')
      await page.getByTestId('confirm-delete').click()
      await expect(dialog).toHaveCount(0)
      await expect.poll(async () => {
        const current = await definitions(page)
        return current.structures?.some((item) => item.key === fixture?.structureKey) ?? false
      }, { timeout: 20_000 }).toBe(false)
      await expect(page.getByTestId('activity-log')).not.toContainText('Confirm')
      await expect(page.getByTestId('activity-log')).not.toContainText(/\d{1,2}:\d{2}\s+Confirm/)
    } finally {
      if (loggedIn && fixture) {
        try {
          await discardOpenProposals(page)
          await setProductStructures(page, fixture.baseline).catch(() => undefined)
          await removeFixture(page, fixture)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
  
  test('focus ring after Esc is a double high-contrast ring', async ({ page }) => {
    test.setTimeout(300_000)
    let fixture: Fixture | undefined
    let loggedIn = false
    try {
      await login(page)
      loggedIn = true
      await discardDraft(page)
      expect((await draft(page)).count ?? 0).toBe(0)
      fixture = await createFixture(page)
      await openProductAttributes(page)
      const checkbox = page.getByTestId('allowed-trees').locator('label').filter({ hasText: fixture.label }).locator("input[type='checkbox']")
      await checkbox.click()
      await saveAttributeTableDraft(page)
      await expect(page.getByTestId('review-dialog')).toBeVisible({ timeout: 20_000 })
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
      await expect(checkbox).not.toBeChecked({ timeout: 2_000 })
      await expect.poll(() => checkbox.evaluate((element) => element === document.activeElement)).toBe(true)
  
      const paint = await checkbox.evaluate((element) => {
        const style = getComputedStyle(element)
        return {
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          outlineColor: style.outlineColor,
          outlineOffset: style.outlineOffset,
          boxShadow: style.boxShadow,
        }
      })
      expect(paint.outlineStyle).toBe('solid')
      expect(paint.outlineWidth).toBe('2px')
      expect(paint.outlineOffset).toBe('3px')
      expect(paint.boxShadow).toContain('3px')
      expect(paint.boxShadow).toContain('rgb(154, 77, 255)')
      mkdirSync(shots, { recursive: true })
      await page.screenshot({ path: `${shots}/row129f-02-focus-ring.png` })
    } finally {
      if (loggedIn && fixture) {
        try {
          await discardOpenProposals(page)
          await removeFixture(page, fixture)
        } catch (error) {
          console.error('cleanup failed:', error)
        }
      }
    }
  })
}
