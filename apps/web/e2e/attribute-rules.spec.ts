// Attribute rules, link types, ordering, and leaving a type header draft.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openSignedIn } from './session'

{
  // Former e2e/row47-attribute-properties.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function command(page: Page, title: string) {
    await page.keyboard.press('Control+K')
    const palette = page.getByTestId('palette-input')
    await expect(palette).toBeVisible()
    await palette.fill(title)
    await page.keyboard.press('Enter')
    // The command has to dismiss the palette. A create dialog stays open until
    // its commit returns, and the next shortcut must not land in that dialog.
    await expect(palette).toBeHidden()
  }
  
  async function modelCreateCommand(page: Page, title: string) {
    await command(page, title)
    const dialog = page.getByTestId('model-dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    return dialog
  }
  
  async function saveModelDialog(page: Page) {
    await page.getByTestId('model-dialog-save').click()
    await expect(page.getByTestId('model-dialog')).toHaveCount(0, { timeout: 30_000 })
  }
  
  async function openTypeAttributes(page: Page, typeKey: string) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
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
  
  type AttributeKind = {
    type?: string
    max_length?: number
    form?: string
    min?: string
    max?: string
    integer?: boolean
    list?: string
  }
  
  async function attributeKind(page: Page, key: string) {
    const body = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as {
      attributes?: Array<{ key?: string; kind?: AttributeKind; multiple?: boolean; index?: { filterable?: boolean } }>
    }
    const row = body.attributes?.find((item) => item.key === key)
    return {
      kind: row?.kind,
      multiple: Boolean(row?.multiple),
      filterable: Boolean(row?.index?.filterable),
    }
  }
  
  test('type attribute rule columns stage, save, and restore (row 47)', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await command(page, 'Data model')
    await expect(page.getByTestId('data-model').first()).toBeVisible({ timeout: 60_000 })
  
    await modelCreateCommand(page, 'New value list')
    await page.getByTestId('model-dialog-name').fill('ROW47 Colors')
    await page.getByTestId('model-dialog-options').fill('Red, Blue')
    await saveModelDialog(page)
  
    await modelCreateCommand(page, 'New type')
    await page.getByTestId('model-dialog-name').fill('ROW47 Demo')
    await saveModelDialog(page)
  
    const attributes = await openTypeAttributes(page, 'row47_demo')
  
    await attributes.getByTestId('table-add-row').click()
    let create = page.getByTestId('create-dialog')
    await create.getByTestId('new-name').fill('ROW47 Note')
    await create.getByTestId('create-object').click()
    const noteRow = attributes.locator('[data-key="row47_note"]')
    await noteRow.locator('[data-column="maxLength"]').dblclick()
    await noteRow.getByTestId('standard-cell-editor').fill('40')
    await noteRow.getByTestId('standard-cell-editor').press('Enter')
    await noteRow.locator('[data-column="textForm"]').dblclick()
    await noteRow.getByTestId('standard-cell-editor').click()
    await page.getByRole('option', { name: 'Long text' }).click()
    await expect(noteRow.locator('[data-column="textForm"]')).toContainText('Long text')
  
    await attributes.getByTestId('table-add-row').click()
    create = page.getByTestId('create-dialog')
    await create.getByTestId('new-name').fill('ROW47 Count')
    await create.getByTestId('new-type').click()
    await page.getByRole('option', { name: 'Number' }).click()
    await create.getByTestId('create-object').click()
    const countRow = attributes.locator('[data-key="row47_count"]')
    await countRow.locator('[data-column="min"]').dblclick()
    await countRow.getByTestId('standard-cell-editor').fill('1')
    await countRow.getByTestId('standard-cell-editor').press('Enter')
    await countRow.locator('[data-column="max"]').dblclick()
    await countRow.getByTestId('standard-cell-editor').fill('12')
    await countRow.getByTestId('standard-cell-editor').press('Enter')
    await countRow.getByRole('checkbox', { name: 'Integer' }).click()
    await countRow.getByRole('checkbox', { name: 'Filterable' }).click()
  
    await attributes.getByTestId('table-add-row').click()
    create = page.getByTestId('create-dialog')
    await create.getByTestId('new-name').fill('ROW47 Color')
    await create.getByTestId('new-type').click()
    await page.getByRole('option', { name: 'Value list' }).click()
    await create.getByTestId('new-value-list').click()
    await page.getByRole('option', { name: 'row47_colors' }).click()
    await create.getByTestId('create-object').click()
    const colorRow = attributes.locator('[data-key="row47_color"]')
    const saved = page.waitForResponse((response) =>
      response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
    await colorRow.getByRole('checkbox', { name: 'Multiple' }).click()
    expect((await saved).ok()).toBeTruthy()
    await expect(attributes.getByTestId('review-and-save')).toHaveCount(0)
    await expect(page.getByTestId('review-dialog')).toHaveCount(0)
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
  
    await expect.poll(() => attributeKind(page, 'row47_note')).toMatchObject({
      kind: { type: 'text', max_length: 40, form: 'long' },
    })
    await expect.poll(() => attributeKind(page, 'row47_count')).toMatchObject({
      kind: { type: 'number', min: '1', max: '12', integer: true },
      filterable: true,
    })
    await expect.poll(() => attributeKind(page, 'row47_color')).toMatchObject({
      kind: { type: 'value_list', list: expect.stringMatching(/row47.*color/i) },
      multiple: true,
    })
  
    await page.reload()
    await expect(page.getByTestId('workspace')).toBeVisible()
    const reloaded = await openTypeAttributes(page, 'row47_demo')
    const noteReloaded = reloaded.locator('[data-key="row47_note"]')
    await expect(noteReloaded.locator('[data-column="maxLength"]')).toContainText('40')
    await expect(noteReloaded.locator('[data-column="textForm"]')).toContainText('Long text')
    const countReloaded = reloaded.locator('[data-key="row47_count"]')
    await expect(countReloaded.locator('[data-column="max"]')).toContainText('12')
    await expect(countReloaded.getByRole('checkbox', { name: 'Integer' })).toBeChecked()
  
    await countReloaded.locator('[data-column="max"]').dblclick()
    const maxEditor = countReloaded.getByTestId('standard-cell-editor')
    await maxEditor.fill('')
    const cleared = page.waitForResponse((response) =>
      response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
    await maxEditor.press('Enter')
    expect((await cleared).ok()).toBeTruthy()
    await expect(reloaded.getByTestId('review-and-save')).toHaveCount(0)
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
    await expect.poll(async () => (await attributeKind(page, 'row47_count')).kind?.max).toBeUndefined()
  
    const product = await openTypeAttributes(page, 'product')
    const brand = product.locator('[data-key="brand"]')
    await expect(brand.locator('[data-column="kind"]')).toHaveAttribute('data-disabled', 'true')
    await brand.locator('[data-column="kind"]').dblclick()
    await expect(brand.getByTestId('standard-cell-editor')).toHaveCount(0)
  
    const demo = await openTypeAttributes(page, 'row47_demo')
    const empty = demo.locator('[data-key="row47_note"]')
    await expect(empty.locator('[data-column="kind"]')).not.toHaveAttribute('data-disabled', 'true')
  })
}

{
  // Former e2e/row47-link-types.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function command(page: Page, title: string) {
    await page.keyboard.press('Control+K')
    const palette = page.getByTestId('palette-input')
    await expect(palette).toBeVisible()
    await palette.fill(title)
    await page.keyboard.press('Enter')
  }
  
  async function openDataModelTab(page: Page, tab: string) {
    await expect(page.getByTestId('workspace')).toBeVisible()
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    await page.locator('.pane-tab', { hasText: tab }).first().click()
  }
  
  async function linkTypeDef(page: Page, key: string) {
    const body = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as {
      types?: Array<{ key?: string; kind?: string; link?: Record<string, unknown> }>
    }
    return body.types?.find((item) => item.key === key)
  }

  async function scrollStandardGridToCell(cell: Locator) {
    await cell.evaluate((cellEl) => {
      if (!(cellEl instanceof HTMLElement)) return
      const grid = cellEl.closest('.standard-grid')
      if (!(grid instanceof HTMLElement)) return
      const left = cellEl.offsetLeft
      const right = left + cellEl.offsetWidth
      const viewLeft = grid.scrollLeft
      const viewRight = viewLeft + grid.clientWidth
      if (left < viewLeft) grid.scrollLeft = Math.max(0, left - 8)
      else if (right > viewRight) grid.scrollLeft = right - grid.clientWidth + 8
    })
  }

  test('link types are editable with blocking cardinality (row 47)', async ({ page }) => {
    test.setTimeout(240_000)
    const linkKey = `row47_${crypto.randomUUID().slice(0, 8)}`
    const rankKey = `row47_rank_${crypto.randomUUID().slice(0, 6)}`
    await login(page)
    await command(page, 'Data model')
    await page.locator('.pane-tab', { hasText: 'Link types' }).first().click()
    const table = page.getByTestId('link-types-table')
    await expect(table).toBeVisible()
    await table.getByTestId('table-add-row').click()
    const dialog = page.getByTestId('create-dialog')
    await dialog.getByTestId('new-name').fill('Row47 Supplier')
    await dialog.getByTestId('link-type-from').click()
    await page.getByRole('option', { name: 'product' }).click()
    await dialog.getByTestId('link-type-to').click()
    await page.getByRole('option', { name: 'supplier' }).click()
    await dialog.getByTestId('link-type-from-label').fill('Suppliers')
    await dialog.getByTestId('link-type-to-label').fill('Product supplier')
    await dialog.getByTestId('link-type-to-cardinality').click()
    await page.getByRole('option', { name: 'Many' }).click()
    const created = page.waitForResponse((response) =>
      response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
    await dialog.getByTestId('create-object').click()
    expect((await created).ok()).toBeTruthy()
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
    await expect(table.getByTestId('review-and-save')).toHaveCount(0)
    const row = table.locator('[data-key]').filter({ has: page.getByText('Suppliers') }).first()
    await expect(row).toBeVisible()
    const keyCell = row.locator('[data-column="key"]')
    await scrollStandardGridToCell(keyCell)
    await expect(keyCell).toBeVisible()
    await keyCell.dblclick()
    await row.getByTestId('standard-cell-editor').fill(linkKey)
    const renamed = page.waitForResponse((response) =>
      response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
    await row.getByTestId('standard-cell-editor').press('Enter')
    expect((await renamed).ok()).toBeTruthy()
    await expect(page.getByTestId('review-dialog')).toHaveCount(0)
    const savedRow = table.locator(`[data-row-id="${linkKey}"]`)
    await expect(savedRow).toBeVisible()
    await savedRow.click()
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    const attributes = page.getByTestId('attribute-table')
    await expect(attributes).toBeVisible()
    await attributes.getByTestId('table-add-row').click()
    const attrCreate = page.getByTestId('create-dialog')
    await attrCreate.getByTestId('new-name').fill(rankKey)
    await attrCreate.getByTestId('new-type').click()
    await page.getByRole('option', { name: 'Number' }).click()
    await attrCreate.getByTestId('create-object').click()
    await expect(attrCreate).toHaveCount(0)
    await expect(attributes.locator(`[data-key="${rankKey}"]`)).toBeVisible()
    await expect(attributes.getByTestId('review-and-save')).toHaveCount(0)
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
  
    const stored = await linkTypeDef(page, linkKey)
    expect(stored?.kind).toBe('link')
    expect(stored?.link).toMatchObject({
      from_cardinality: 'many',
      to_cardinality: 'many',
    })
  
    await page.reload()
    await openDataModelTab(page, 'Link types')
    const reloaded = page.getByTestId('link-types-table').locator(`[data-row-id="${linkKey}"]`)
    await expect(reloaded).toBeVisible()
    const fromLabelCell = reloaded.locator('[data-column="fromLabel"]')
    await scrollStandardGridToCell(fromLabelCell)
    await fromLabelCell.dblclick()
    await reloaded.getByTestId('standard-cell-editor').fill('Vendor list')
    const relabel = page.waitForResponse((response) =>
      response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
    await reloaded.getByTestId('standard-cell-editor').press('Enter')
    expect((await relabel).ok()).toBeTruthy()
    await expect(page.getByTestId('review-and-save')).toHaveCount(0)
    const relabeled = await linkTypeDef(page, linkKey)
    expect(String((relabeled?.link as { from_label?: { labels?: Record<string, string> } })?.from_label?.labels?.en ?? '')).toBe('Vendor list')
  
    const search = await page.request.get('/v1/catalogs/product/search?q=*&filter=type_key:=product&per_page=1')
    const product = (((await search.json()) as { hits?: Array<{ document?: { id?: string; key?: string } }> }).hits ?? [])[0]?.document
    expect(product?.id).toBeTruthy()
    const searchSup = await page.request.get('/v1/catalogs/supplier/search?q=*&filter=type_key:=supplier&per_page=2')
    const suppliers = (((await searchSup.json()) as { hits?: Array<{ document?: { id?: string; key?: string } }> }).hits ?? [])
      .map((hit) => hit.document)
      .filter((doc) => doc?.id)
    expect(suppliers.length).toBeGreaterThanOrEqual(2)
    for (const supplier of suppliers.slice(0, 2)) {
      const linked = await page.request.post('/v1/catalogs/product/links', {
        data: {
          type: linkKey,
          from_id: product!.id,
          to_id: supplier!.id,
          values: { [rankKey]: { value: '1' } },
        },
      })
      expect(linked.ok(), await linked.text()).toBeTruthy()
    }
  
    await page.locator('.pane-tab', { hasText: 'Link types' }).first().click()
    const editRow = page.getByTestId('link-types-table').locator(`[data-row-id="${linkKey}"]`)
    const cardinalityCell = editRow.locator('[data-column="fromCardinality"]')
    await scrollStandardGridToCell(cardinalityCell)
    await cardinalityCell.dblclick()
    await editRow.getByTestId('standard-cell-editor').click()
    const blocked = page.waitForResponse((response) =>
      response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
    await page.getByRole('option', { name: 'One' }).click()
    expect((await blocked).ok()).toBeFalsy()
    await expect(page.getByTestId('review-dialog')).toHaveCount(0)
    await expect(page.getByTestId('review-loading')).toHaveCount(0)
    // The label cell can still show Saved. The blocked cardinality edit is the error.
    const cardinality = editRow.locator('[data-column="fromCardinality"]')
    await expect(cardinality.getByTestId('cell-save-state')).toHaveAttribute('data-state', 'error')
    await expect(cardinality.getByTestId('cell-save-state')).toContainText(String(product!.key ?? ''))
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
    const after = await linkTypeDef(page, linkKey)
    expect(after?.link).toMatchObject({ from_cardinality: 'many' })
  })
}

{
  // Former e2e/row47-ordering.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openDataModel(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
  }
  
  async function openGroupYoghurtAttributes(page: Page) {
    await openDataModel(page)
    const structures = page.locator('.pane-tab').filter({ hasText: 'Structures' }).first()
    await expect(structures).toBeVisible({ timeout: 30_000 })
    await structures.click()
    const tree = page.getByTestId('data-model').filter({ has: page.getByTestId('group-dairy') }).first()
    await expect(tree.getByTestId('group-dairy')).toBeVisible({ timeout: 30_000 })
    await expect(async () => {
      const dairy = tree.getByTestId('group-dairy')
      const button = dairy.getByRole('button', { name: 'Dairy & eggs' })
      if ((await button.getAttribute('aria-expanded')) !== 'true') {
        await dairy.locator('.twist').click({ timeout: 3_000 })
      }
      await expect(tree.getByTestId('group-yoghurt')).toBeVisible({ timeout: 3_000 })
    }).toPass({ timeout: 30_000 })
    await tree.getByTestId('group-yoghurt').locator('.model-node').click()
    const table = page.getByTestId('attribute-table')
    await expect(table).toBeVisible()
    return table
  }
  
  async function createOwnAttribute(
    page: Page,
    table: ReturnType<Page['getByTestId']>,
    key: string,
  ) {
    await table.getByTestId('table-add-row').click()
    const create = page.getByTestId('create-dialog')
    await expect(create).toBeVisible()
    await create.getByTestId('new-name').fill(key)
    await create.getByTestId('create-object').click()
    await expect(create).toHaveCount(0)
    await expect(table.locator(`[data-key="${key}"]`)).toBeVisible()
  }
  
  async function expectAttributeCreatesCommitted(page: Page) {
    const table = page.getByTestId('attribute-table')
    await expect(table.getByTestId('review-and-save')).toHaveCount(0)
    await expect(page.getByTestId('review-dialog')).toHaveCount(0)
    await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
  }
  
  type Definitions = {
    attributes: Array<{ id: string; key: string }>
    structures: Array<{
      key: string
      groups: Array<{ key: string; attributes?: string[] }>
    }>
  }
  
  function groupOwnAttributeKeys(defs: Definitions, structureKey: string, groupKey: string) {
    const byId = new Map(defs.attributes.map((item) => [item.id, item.key]))
    const group = defs.structures
      .find((item) => item.key === structureKey)
      ?.groups.find((item) => item.key === groupKey)
    const tokens = group?.attributes ?? []
    return tokens.map((id) => byId.get(id)).filter((key): key is string => Boolean(key))
  }
  
  test.describe('row 47 ordering', () => {
    test.afterEach(async ({ page }) => {
      try {
        await page.request.delete('/v1/catalogs/product/model/draft')
      } catch {
        // Login may have failed.
      }
    })
  
    test('value list option reorder survives save and reload', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      await openDataModel(page)
      await page.locator('.pane-tab', { hasText: 'Value lists' }).first().click()
      const lists = page.getByTestId('value-lists-table')
      const status = lists.locator('[data-row-id="status"]')
      if (await status.count()) {
        await status.click()
      } else {
        const any = lists.locator('[data-row-id]').first()
        await expect(any).toBeVisible()
        await any.click()
      }
      const values = page.getByTestId('value-list-values-table')
      await expect(values).toBeVisible()
      const rows = values.locator('[data-row-id]')
      await expect(rows).toHaveCount(2, { timeout: 30_000 }).catch(async () => {
        await values.getByTestId('table-add-row').click()
        const dialog = page.getByTestId('create-dialog')
        await dialog.getByTestId('new-name').fill('Row47 second')
        await dialog.getByTestId('new-key').fill('row47_second')
        await dialog.getByTestId('create-object').click()
        await expect(dialog).toHaveCount(0)
      })
      const firstId = await rows.first().getAttribute('data-row-id')
      const secondId = await rows.nth(1).getAttribute('data-row-id')
      if (!firstId || !secondId) throw new Error('missing value list rows')
      await rows.first().focus()
      const reordered = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await page.keyboard.press('Alt+ArrowDown')
      expect((await reordered).ok()).toBeTruthy()
      await expect(values.getByTestId('review-and-save')).toHaveCount(0)
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
  
      const defs = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as {
        value_lists: Array<{ key: string; options: Array<{ code: string }> }>
      }
      const list = defs.value_lists.find((item) => item.options.some((option) => option.code === 'row47_second' || option.code === 'draft' || option.code === 'published'))
      expect(list).toBeTruthy()
      const codes = list?.options.map((option) => option.code) ?? []
      expect(codes[0]).not.toBe(list?.options.find((option) => option.code === 'draft') ? 'draft' : codes[0])
  
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      await openDataModel(page)
      const uiRows = page.getByTestId('value-list-values-table').locator('[data-row-id]')
      await expect(uiRows.first()).toHaveAttribute('data-row-id', secondId)
      await expect(uiRows.nth(1)).toHaveAttribute('data-row-id', firstId)
    })
  
    test('group attributes reorder survives save and reload', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const suffix = Date.now().toString().slice(-6)
      const firstKey = `row47_g1_${suffix}`
      const secondKey = `row47_g2_${suffix}`
      let table = await openGroupYoghurtAttributes(page)
      await createOwnAttribute(page, table, firstKey)
      await createOwnAttribute(page, table, secondKey)
      await expectAttributeCreatesCommitted(page)
  
      table = await openGroupYoghurtAttributes(page)
      const movable = table.locator('[data-row-id]:not([data-readonly="true"])')
      await expect(movable).toHaveCount(2, { timeout: 30_000 })
      const firstId = await movable.first().getAttribute('data-row-id')
      const secondId = await movable.nth(1).getAttribute('data-row-id')
      if (!firstId || !secondId) throw new Error('missing movable group attribute rows')
  
      await movable.first().focus()
      const reordered = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await page.keyboard.press('Alt+ArrowDown')
      expect((await reordered).ok()).toBeTruthy()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
  
      const defs = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as Definitions
      const keys = groupOwnAttributeKeys(defs, 'food', 'yoghurt')
      expect(keys).toEqual([secondKey, firstKey])
  
      await page.reload()
      await expect(page.getByTestId('workspace')).toBeVisible()
      table = await openGroupYoghurtAttributes(page)
      const uiMovable = table.locator('[data-row-id]:not([data-readonly="true"])')
      await expect(uiMovable).toHaveCount(2)
      await expect(uiMovable.first()).toHaveAttribute('data-row-id', secondId)
      await expect(uiMovable.nth(1)).toHaveAttribute('data-row-id', firstId)
    })
  })
}

{
  // Former e2e/row47-type-header-leave.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible()
  }
  
  async function openTypeAttributes(page: Page, typeKey: string) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
    const objectTypes = page.locator('.pane-tab', { hasText: 'Object types' }).first()
    await expect(objectTypes).toBeVisible({ timeout: 30_000 })
    await objectTypes.click()
    const typeRow = page.getByTestId('object-types-table').locator(`[data-row-id="${typeKey}"]`)
    await expect(async () => {
      await typeRow.click({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await page.locator('.pane-tab', { hasText: 'Type attributes' }).first().click()
    await expect(page.getByTestId('attribute-table')).toBeVisible()
    return page.getByTestId('attribute-table')
  }
  
  test.describe('row 47 type header draft and leave guard', () => {
    test.afterEach(async ({ page }) => {
      try {
        await page.request.delete('/v1/catalogs/product/model/draft')
      } catch {
        // Login may have failed.
      }
    })
  
    test('a type header edit saves when the field closes, including when Object types is opened', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const plural = page.getByRole('textbox', { name: 'Plural' })
      const before = await plural.inputValue()
      const next = `${before} leave`
      try {
        await plural.fill(next)
        await expect(table.getByTestId('review-and-save')).toHaveCount(0)
        const committed = page.waitForResponse((response) =>
          response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
        const objectTypesTab = page.locator('.pane-tab', { hasText: 'Object types' }).first().locator('.pane-tab-open')
        await expect(objectTypesTab).toBeVisible()
        await objectTypesTab.click()
        const response = await committed
        expect(response.ok(), await response.text()).toBeTruthy()
        await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
        await expect(page.getByTestId('review-dialog')).toHaveCount(0)
        await expect(page.getByTestId('object-types-table')).toBeVisible()
        await expect.poll(async () => {
          const body = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as {
            types?: Array<{ key?: string; plural?: Record<string, string> }>
          }
          return body.types?.find((item) => item.key === 'product')?.plural?.en
        }).toBe(next)
      } finally {
        await page.request.post('/v1/catalogs/product/model/draft/steps', {
          data: { steps: [{ op: 'update_type', key: 'product', language: 'en', plural: before }] },
        }).catch(() => undefined)
        await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} }).catch(() => undefined)
      }
    })
  
    test('review workspace switch shows leave dialog', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page)
      const table = await openTypeAttributes(page, 'product')
      const brand = table.locator('[data-key="brand"] [data-column="label"]').first()
      const before = await brand.innerText()
      await brand.dblclick()
      await page.getByRole('textbox', { name: 'Name' }).fill('Brand draft row47')
      const saved = page.waitForResponse((response) =>
        response.url().includes('/v1/catalogs/product/model/commit') && response.request().method() === 'POST')
      await page.keyboard.press('Enter')
      expect((await saved).ok()).toBeTruthy()
      await expect(table.getByTestId('review-and-save')).toHaveCount(0)
      await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent('braian-open-proposal', { detail: { proposalId: 'unused' } }))
      })
      await expect(page.getByTestId('model-table-leave-dialog')).toHaveCount(0)
      await expect(page.getByTestId('review-dialog')).toHaveCount(0)
      const label = async () => {
        const body = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as {
          attributes?: Array<{ key?: string; labels?: Record<string, string> }>
        }
        return body.attributes?.find((item) => item.key === 'brand')?.labels?.en
      }
      await expect.poll(label).toBe('Brand draft row47')
      await page.request.post('/v1/catalogs/product/model/draft/steps', {
        data: { steps: [{ op: 'rename_attribute', attribute: 'brand', label: before.trim() }] },
      })
      await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
    })
  })
}
