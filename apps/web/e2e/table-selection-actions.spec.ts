// Selection actions: delete, copy, set field, group, link, and Ask agent.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, waitDetailReady } from './ui'

{
  // Former e2e/row327b-delete-copy-tsv.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  }
  
  function products(page: Page) {
    return mainTable(page)
  }
  
  function rows(page: Page) {
    return products(page).getByTestId('object-row')
  }
  
  async function openProducts(page: Page) {
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    return products(page)
  }
  
  type Created = { id: string }
  
  async function createProduct(page: Page, number: string): Promise<Created> {
    const response = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: 'product',
        groups: { food: 'bread' },
        values: { number, name: { en: number }, status: 'draft' },
      },
    })
    expect(response.ok(), `create product ${response.status()} ${await response.text()}`).toBeTruthy()
    return await response.json() as Created
  }
  
  async function visibleColumns(table: Locator) {
    return table.locator('.head [data-testid^="col-"]').evaluateAll((nodes) =>
      nodes.map((node) => ({
        id: (node.getAttribute('data-testid') ?? '').slice('col-'.length),
        label: (node.textContent ?? '').trim().replace(/\s*↑\s*$/, '').replace(/\s*↓\s*$/, ''),
      })),
    )
  }
  
  async function expectedTsv(table: Locator, list: Locator, indexes: number[]) {
    const columns = await visibleColumns(table)
    const header = columns.map((column) => column.label).join('\t')
    const lines = [header]
    for (const index of indexes) {
      const cells = await Promise.all(columns.map(async (column) =>
        (await list.nth(index).locator(`[data-column="${column.id}"]`).innerText()).trim(),
      ))
      lines.push(cells.join('\t'))
    }
    return `${lines.join('\n')}\n`
  }
  
  test('multi-delete from the bar can cancel or confirm and clears the selection', async ({ page }) => {
    test.setTimeout(180_000)
    await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const first = await createProduct(page, `R327B-A-${stamp}`)
    const second = await createProduct(page, `R327B-B-${stamp}`)
    const table = products(page)
    const filter = table.getByTestId('quick-filter')
    await filter.fill(`R327B-`)
    await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
  
    const list = rows(page)
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-bar')).toBeVisible()
    await table.getByTestId('table-selection-delete').click()
    await expect(page.getByTestId('delete-object-dialog')).toBeVisible()
    await expect(page.getByTestId('delete-object-counts')).toContainText('2 objects')
    await page.getByTestId('cancel-delete-object').click()
    await expect(page.getByTestId('delete-object-dialog')).toHaveCount(0)
    await expect(list.nth(0)).toHaveAttribute('aria-selected', 'true')
    await expect(list.nth(1)).toHaveAttribute('aria-selected', 'true')
  
    await table.getByTestId('table-selection-delete').click()
    await expect(page.getByTestId('delete-object-dialog')).toBeVisible()
    await page.getByTestId('confirm-delete-object').click()
    await expect(page.getByTestId('delete-object-dialog')).toHaveCount(0, { timeout: 60_000 })
    await expect(table.getByTestId('table-selection-bar')).toHaveCount(0)
    await expect(page.locator(`#object-row-${first.id}`)).toHaveCount(0)
    await expect(page.locator(`#object-row-${second.id}`)).toHaveCount(0)
  })
  
  test('copy as table text from the bar and row menu writes TSV', async ({ page }) => {
    test.setTimeout(120_000)
    const table = await openProducts(page)
    const list = rows(page)
    await list.nth(0).click()
    await list.nth(2).click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-bar')).toBeVisible()
  
    const expected = await expectedTsv(table, list, [0, 1, 2])
  
    await table.getByTestId('table-selection-copy').click()
    const barCopy = await page.evaluate(() => navigator.clipboard.readText())
    expect(barCopy).toBe(expected)
  
    await list.nth(1).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Copy as table text' }).click()
    const menuCopy = await page.evaluate(() => navigator.clipboard.readText())
    expect(menuCopy).toBe(expected)
  })
}

{
  // Former e2e/row327c-set-field.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  }
  
  function products(page: Page) {
    return mainTable(page)
  }
  
  function rows(page: Page) {
    return products(page).getByTestId('object-row')
  }
  
  async function openProducts(page: Page) {
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    return products(page)
  }
  
  async function openProposalIds(page: Page) {
    const response = await page.request.get('/v1/proposals?status=open&limit=200')
    expect(response.ok(), await response.text()).toBeTruthy()
    const body = await response.json() as { proposals?: Array<{ id?: string }> }
    return (body.proposals ?? []).map((item) => String(item.id ?? '')).filter(Boolean).sort()
  }
  
  async function objectBrand(page: Page, id: string) {
    const response = await page.request.get(`/v1/objects/${id}`)
    expect(response.ok(), await response.text()).toBeTruthy()
    const body = await response.json() as { values?: { brand?: string } }
    return body.values?.brand ?? ''
  }

  async function openDetailPane(page: Page) {
    const detailTab = page.locator('.pane-tab[data-view-type="object_detail"]').first()
    await expect(detailTab).toBeVisible()
    await detailTab.click()
    await expect(detailTab).toHaveClass(/\bactive\b/)
    await waitDetailReady(page)
  }
  
  test('set a field on the selection, confirm, and undo it from History', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const prefix = `R327C-${stamp}`
    const next = `SetBrand-${stamp}`
    const created: string[] = []
    for (const suffix of ['A', 'B']) {
      const response = await page.request.post('/v1/catalogs/product/objects', {
        data: {
          type: 'product',
          groups: { food: 'bread' },
          values: { number: `${prefix}-${suffix}`, name: { en: `${prefix}-${suffix}` }, status: 'draft', brand: 'Before' },
        },
      })
      expect(response.ok(), await response.text()).toBeTruthy()
      const body = await response.json() as { id: string }
      created.push(body.id)
    }
  
    const beforeProposals = await openProposalIds(page)
    const filter = table.getByTestId('quick-filter')
    await filter.fill(prefix)
    await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
    const list = rows(page)
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-bar')).toBeVisible()
    await expect(table.getByTestId('table-selection-set-field')).toBeVisible()
  
    await list.nth(0).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Set field' }).click()
    await expect(page.getByTestId('set-field-dialog')).toBeVisible()
    await page.getByTestId('set-field-attribute').selectOption({ label: 'Brand' })
    await page.getByTestId('set-field-value').fill(next)
    await page.getByTestId('set-field-apply').click()
    await expect(page.getByTestId('bulk-write-impact')).toHaveText(`Set Brand on 2 products?`)
  
    const cancel = page.getByTestId('bulk-write-confirm').getByRole('button', { name: 'Cancel' })
    await cancel.click()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await expect(objectBrand(page, created[0]!)).resolves.toBe('Before')
    await expect(objectBrand(page, created[1]!)).resolves.toBe('Before')
  
    await page.getByTestId('set-field-apply').click()
    await expect(page.getByTestId('bulk-write-impact')).toHaveText(`Set Brand on 2 products?`)
    await page.getByTestId('bulk-write-confirm-button').click()
    await expect(page.getByTestId('set-field-dialog')).toHaveCount(0, { timeout: 60_000 })
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  
    await expect.poll(async () => openProposalIds(page)).toEqual(beforeProposals)
    for (const id of created) {
      await expect.poll(async () => objectBrand(page, id)).toBe(next)
      await expect(page.locator(`#object-row-${id} [data-column="brand"]`)).toHaveText(next, { timeout: 60_000 })
    }
  
    const detailRow = page.locator(`#object-row-${created[0]}`)
    await expect(detailRow).toBeVisible()
    await detailRow.click()
    await expect(detailRow).toHaveAttribute('aria-selected', 'true')
    await openDetailPane(page)
    const detailBrand = page.locator('[data-testid=object-detail] .field', { hasText: 'Brand' }).locator('input')
    await expect(detailBrand).toHaveValue(next)
  
    await page.reload()
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    await products(page).getByTestId('quick-filter').fill(prefix)
    await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
    await expect.poll(async () => objectBrand(page, created[0]!)).toBe(next)
    await expect(page.locator(`#object-row-${created[0]} [data-column="brand"]`)).toHaveText(next)
  
    await page.locator(`#object-row-${created[0]}`).click()
    await page.getByRole('button', { name: 'History' }).click()
    const history = page.getByTestId('history')
    const changed = history.locator('article').filter({ has: page.getByTestId('field-diff') }).first()
    await expect(changed).toBeVisible({ timeout: 60_000 })
    await expect(changed.getByTestId('field-diff')).toContainText('Brand')
    await expect(changed.locator('.diff-new')).toHaveText(next)
    await changed.getByTestId('rollback').click()
    await expect.poll(async () => objectBrand(page, created[0]!)).toBe('Before')
  
    await page.locator('.pane-tab[data-view-type="object_table"]').first().click()
    await products(page).getByTestId('quick-filter').fill(prefix)
    await expect(page.locator(`#object-row-${created[0]} [data-column="brand"]`)).toHaveText('Before', { timeout: 60_000 })
    await expect.poll(async () => objectBrand(page, created[1]!)).toBe(next)
  })

  test('an invalid Set field value shows a field error and saves nothing on a multi-selection', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const prefix = `R352-${stamp}`
    const created: string[] = []
    for (const suffix of ['A', 'B']) {
      const response = await page.request.post('/v1/catalogs/product/objects', {
        data: {
          type: 'product',
          groups: { food: 'bread' },
          values: { number: `${prefix}-${suffix}`, name: { en: `${prefix}-${suffix}` }, status: 'draft' },
        },
      })
      expect(response.ok(), await response.text()).toBeTruthy()
      const body = await response.json() as { id: string }
      created.push(body.id)
    }

    const patches: string[] = []
    await page.route('**/v1/objects/**', async (route) => {
      if (route.request().method() === 'PATCH') patches.push(route.request().url())
      await route.continue()
    })

    const filter = table.getByTestId('quick-filter')
    await filter.fill(prefix)
    await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
    const list = rows(page)
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })

    try {
      await table.getByTestId('table-selection-set-field').click()
      await expect(page.getByTestId('set-field-dialog')).toBeVisible()
      await page.getByTestId('set-field-attribute').selectOption({ label: 'Energy' })
      await page.getByTestId('set-field-value').fill('nope')
      await page.getByTestId('set-field-apply').click()
      await expect(page.getByTestId('set-field-error')).toHaveText('Enter a number')
      await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
      expect(patches).toHaveLength(0)
      for (const id of created) {
        const response = await page.request.get(`/v1/objects/${id}`)
        expect(response.ok(), await response.text()).toBeTruthy()
        const body = await response.json() as { values?: { energy?: unknown } }
        expect(body.values?.energy).toBeUndefined()
      }
      await page.getByTestId('set-field-dialog').getByRole('button', { name: 'Cancel' }).click()
      await expect(page.getByTestId('set-field-dialog')).toHaveCount(0)
    } finally {
      await page.unroute('**/v1/objects/**').catch(() => undefined)
    }
  })
}

{
  // Former e2e/row327e-group-link.spec.ts
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  }
  
  function products(page: Page) {
    return mainTable(page)
  }
  
  function rows(page: Page) {
    return products(page).getByTestId('object-row')
  }
  
  async function openProducts(page: Page) {
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    return products(page)
  }
  
  async function openProposalIds(page: Page) {
    const response = await page.request.get('/v1/proposals?status=open&limit=200')
    expect(response.ok(), await response.text()).toBeTruthy()
    const body = await response.json() as { proposals?: Array<{ id?: string }> }
    return (body.proposals ?? []).map((item) => String(item.id ?? '')).filter(Boolean).sort()
  }
  
  async function objectGroups(page: Page, id: string) {
    const response = await page.request.get(`/v1/objects/${id}`)
    expect(response.ok(), await response.text()).toBeTruthy()
    const body = await response.json() as { groups?: Record<string, string | string[]> }
    return body.groups ?? {}
  }
  
  test('add to group from the selection bar and menu, with confirm, cancel, and History undo', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const prefix = `R327E-${stamp}`
    const created: string[] = []
    for (const suffix of ['A', 'B']) {
      const response = await page.request.post('/v1/catalogs/product/objects', {
        data: {
          type: 'product',
          groups: { food: 'bread' },
          values: { number: `${prefix}-${suffix}`, name: { en: `${prefix}-${suffix}` }, status: 'draft' },
        },
      })
      expect(response.ok(), await response.text()).toBeTruthy()
      const body = await response.json() as { id: string }
      created.push(body.id)
    }
  
    const beforeProposals = await openProposalIds(page)
    const filter = table.getByTestId('quick-filter')
    await filter.fill(prefix)
    await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
    const list = rows(page)
  
    await list.nth(0).click()
    await list.nth(0).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Also add to a group…' }).click()
    await expect(page.getByTestId('add-to-group-dialog')).toBeVisible()
    await page.getByTestId('add-to-group-choice').selectOption('food:cheese')
    await page.getByTestId('add-to-group-apply').click()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await expect.poll(async () => objectGroups(page, created[0]!)).toEqual({ food: ['bread', 'cheese'] })
  
    await list.nth(1).click({ modifiers: ['Shift'] })
    await expect(table.getByTestId('table-selection-add-to-group')).toBeVisible()
    await table.getByTestId('table-selection-add-to-group').click()
    await page.getByTestId('add-to-group-choice').selectOption('food:cheese')
    const addDialog = page.getByTestId('add-to-group-dialog')
    await expect(addDialog).toContainText('Add 2 products to Cheese?')
    await addDialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(addDialog).toHaveCount(0)
    await expect.poll(async () => objectGroups(page, created[1]!)).toEqual({ food: 'bread' })

    await table.getByTestId('table-selection-add-to-group').click()
    await page.getByTestId('add-to-group-choice').selectOption('food:cheese')
    await expect(addDialog).toContainText('Add 2 products to Cheese?')
    await page.getByTestId('add-to-group-apply').click()
    await expect(page.getByTestId('add-to-group-dialog')).toHaveCount(0, { timeout: 60_000 })
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
    await expect.poll(() => openProposalIds(page)).toEqual(beforeProposals)
    for (const id of created) {
      await expect.poll(async () => objectGroups(page, id)).toEqual({ food: ['bread', 'cheese'] })
    }
  
    await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
    const historyRow = page.locator(`#object-row-${created[0]}`)
    await expect(historyRow).toBeVisible()
    await historyRow.scrollIntoViewIfNeeded()
    await historyRow.click()
    await expect(historyRow).toHaveAttribute('aria-selected', 'true')
    const detailTab = page.locator('.pane-tab[data-view-type="object_detail"]').first()
    await expect(detailTab).toBeVisible()
    await detailTab.click()
    await expect(detailTab).toHaveClass(/\bactive\b/)
    await waitDetailReady(page)
    await page.getByRole('button', { name: 'History' }).click()
    const history = page.getByTestId('history')
    const changed = history.locator('article').filter({ has: page.getByTestId('field-diff') }).first()
    await expect(changed).toBeVisible({ timeout: 60_000 })
    await expect(changed.getByTestId('field-diff')).toContainText('Group')
    await expect(changed.locator('.diff-new')).toHaveText('Bread, Cheese')
    await changed.getByTestId('rollback').click()
    await expect.poll(async () => objectGroups(page, created[0]!)).toEqual({ food: 'bread' })
  })
  
  test('link selected rows from the bar and menu with bulk confirm and cancel', async ({ page }) => {
    test.setTimeout(180_000)
    const table = await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const prefix = `R327E-L-${stamp}`
    const created: string[] = []
    for (const suffix of ['A', 'B']) {
      const response = await page.request.post('/v1/catalogs/product/objects', {
        data: {
          type: 'product',
          groups: { food: 'bread' },
          values: { number: `${prefix}-${suffix}`, name: { en: `${prefix}-${suffix}` }, status: 'draft' },
        },
      })
      expect(response.ok(), await response.text()).toBeTruthy()
      const body = await response.json() as { id: string }
      created.push(body.id)
    }
  
    const filter = table.getByTestId('quick-filter')
    await filter.fill(prefix)
    await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
    const list = rows(page)
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
  
    await table.getByTestId('table-selection-link').click()
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    await picker.getByPlaceholder('Search name or number…').fill('SUP-NORTH')
    await expect(picker.getByRole('option').filter({ hasText: 'SUP-NORTH' })).toBeVisible({ timeout: 60_000 })
    await picker.getByRole('option').filter({ hasText: 'SUP-NORTH' }).first().click()
    await expect(page.getByTestId('link-create-dialog')).toBeVisible()
    await page.getByTestId('link-create-confirm').click()
    await expect(page.getByTestId('bulk-write-impact')).toContainText('2 products')
    await page.getByTestId('bulk-write-confirm').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByTestId('link-create-dialog')).toBeVisible()
    await page.getByTestId('link-create-dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByTestId('link-create-dialog')).toHaveCount(0)
  
    await list.nth(0).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Link selected to…' }).click()
    await expect(picker).toBeVisible()
    await picker.getByPlaceholder('Search name or number…').fill('SUP-NORTH')
    await picker.getByRole('option').filter({ hasText: 'SUP-NORTH' }).first().click()
    await page.getByTestId('link-create-confirm').click()
    await page.getByTestId('bulk-write-confirm-button').click()
    await expect(page.getByTestId('link-create-dialog')).toHaveCount(0, { timeout: 60_000 })
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  })
}

{
  // Former e2e/row327g-ask-agent.spec.ts
  const RUN_COMPOSE_A = '018f3000-0000-7000-8000-0000000000ab'
  const RUN_COMPOSE_B = '018f3000-0000-7000-8000-0000000000ac'
  
  function runDetail(id: string) {
    return {
      id,
      title: 'Agent',
      status: 'waiting',
      mode: 'foreground',
      session_kind: 'own',
      hidden: false,
      tab_open: true,
      workspace_id: null,
      created_at: '2026-11-29T18:00:00Z',
      updated_at: '2026-11-29T18:00:00Z',
      messages: [],
      proposals: [],
    }
  }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  }
  
  function products(page: Page) {
    return mainTable(page)
  }
  
  function rows(page: Page) {
    return products(page).getByTestId('object-row')
  }
  
  async function openProducts(page: Page) {
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    return products(page)
  }
  
  async function rowUuid(row: Locator) {
    const id = await row.getAttribute('id')
    expect(id).toMatch(/^object-row-/)
    return id!.slice('object-row-'.length)
  }
  
  test('Ask agent from the selection bar opens compose with every selected id', async ({ page }) => {
    test.setTimeout(120_000)
    const table = await openProducts(page)
    const list = rows(page)
  
    let captured: { messages: unknown[]; context: { focused?: string; selection?: Array<{ id: string }> } } | null = null
    const detail = runDetail(RUN_COMPOSE_A)
    await page.route('**/v1/agent/runs**', async (route) => {
      const url = new URL(route.request().url())
      if (route.request().method() === 'POST' && url.pathname === '/v1/agent/runs') {
        captured = route.request().postDataJSON() as {
          messages: unknown[]
          context: { focused?: string; selection?: Array<{ id: string }> }
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(detail),
        })
        return
      }
      const match = url.pathname.match(/^\/v1\/agent\/runs\/([0-9a-f-]{36})$/)
      if (route.request().method() === 'GET' && match?.[1] === RUN_COMPOSE_A) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(detail),
        })
        return
      }
      await route.continue()
    })
  
    try {
      await list.nth(0).click()
      await list.nth(2).click({ modifiers: ['Shift'] })
      const unique = [await rowUuid(list.nth(0)), await rowUuid(list.nth(1)), await rowUuid(list.nth(2))]
      expect(new Set(unique).size).toBe(3)
  
      await expect(table.getByTestId('table-selection-bar')).toBeVisible()
      await table.getByTestId('table-selection-ask-agent').click()
  
      const agent = page.getByTestId('agent-view').last()
      await expect(agent).toBeVisible({ timeout: 30_000 })
      await expect(agent.getByTestId('agent-follow-up')).toBeVisible({ timeout: 15_000 })
      expect(captured).toBeTruthy()
      expect(captured!.messages).toEqual([])
      expect(captured!.context.selection?.map((row) => row.id).sort()).toEqual(unique.sort())
      expect(captured!.context.focused).toBeTruthy()
      await expect(page.getByTestId('agent-chat-user')).toHaveCount(0)
    } finally {
      await page.unroute('**/v1/agent/runs**').catch(() => undefined)
    }
  })
  
  test('Ask the agent from the row menu works for one selected row', async ({ page }) => {
    test.setTimeout(120_000)
    await openProducts(page)
    const list = rows(page)
  
    let captured: { messages: unknown[]; context: { selection?: Array<{ id: string }> } } | null = null
    const detail = runDetail(RUN_COMPOSE_B)
    await page.route('**/v1/agent/runs**', async (route) => {
      const url = new URL(route.request().url())
      if (route.request().method() === 'POST' && url.pathname === '/v1/agent/runs') {
        captured = route.request().postDataJSON() as {
          messages: unknown[]
          context: { selection?: Array<{ id: string }> }
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(detail),
        })
        return
      }
      const match = url.pathname.match(/^\/v1\/agent\/runs\/([0-9a-f-]{36})$/)
      if (route.request().method() === 'GET' && match?.[1] === RUN_COMPOSE_B) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(detail),
        })
        return
      }
      await route.continue()
    })
  
    try {
      await list.nth(4).click()
      const rowId = await rowUuid(list.nth(4))
      await list.nth(4).click({ button: 'right' })
      await expect(page.getByTestId('context-menu')).toBeVisible()
      await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Ask the agent' }).click()
      const agent = page.getByTestId('agent-view').last()
      await expect(agent).toBeVisible({ timeout: 30_000 })
      await expect(agent.getByTestId('agent-follow-up')).toBeVisible({ timeout: 15_000 })
      expect(captured).toBeTruthy()
      expect(captured!.messages).toEqual([])
      expect(captured!.context.selection?.map((row) => row.id)).toEqual([rowId])
      await expect(page.getByTestId('agent-chat-user')).toHaveCount(0)
    } finally {
      await page.unroute('**/v1/agent/runs**').catch(() => undefined)
    }
  })
}

{
  // Former e2e/row350-copy-all-matching-tsv.spec.ts
  const PAGE_SIZE = 100
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  }
  
  function products(page: Page) {
    return mainTable(page)
  }
  
  function rows(page: Page) {
    return products(page).getByTestId('object-row')
  }
  
  function grid(page: Page) {
    return products(page).locator('.grid').first()
  }
  
  async function rowTotal(table: Locator) {
    const text = await table.getByTestId('row-count').innerText()
    const total = Number(text.replace(/[^\d]/g, ''))
    expect(total).toBeGreaterThan(1)
    return total
  }
  
  async function ensureAtLeast(page: Page, table: Locator, minimum: number) {
    let total = await rowTotal(table)
    if (total >= minimum) return total
    const stamp = Date.now()
    const extra = minimum - total
    for (let index = 0; index < extra; index += 1) {
      const number = `SYN-R350-${stamp}-${index}`
      const response = await page.request.post('/v1/catalogs/product/objects', {
        data: {
          type: 'product',
          groups: { food: 'bread' },
          values: { number, name: { en: number }, status: 'draft' },
        },
      })
      expect(response.ok(), await response.text()).toBeTruthy()
    }
    await page.reload()
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    await expect.poll(async () => {
      const text = await table.getByTestId('row-count').innerText()
      return Number(text.replace(/[^\d]/g, ''))
    }).toBeGreaterThanOrEqual(minimum)
    return rowTotal(table)
  }
  
  async function selectAllMatching(page: Page, table: Locator) {
    const total = await rowTotal(table)
    expect(total).toBeGreaterThan(PAGE_SIZE)
    await rows(page).first().click()
    await grid(page).focus()
    await page.keyboard.press('Control+a')
    const banner = table.getByTestId('select-all-matching')
    await expect(banner).toHaveText(`Select all ${total} matching`, { timeout: 60_000 })
    await banner.click()
    await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`, { timeout: 60_000 })
    return total
  }
  
  function searchPage(url: string): number {
    const parsed = new URL(url)
    const raw = parsed.searchParams.get('page') ?? parsed.searchParams.get('query[page]')
    if (raw) return Number(raw) || 1
    const match = url.match(/page=(\d+)/)
    return match ? Number(match[1]) : 1
  }

  test('copy as table text after Select all matching with more than 200 rows confirms or cancels', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])

    const table = products(page)
    const total = await ensureAtLeast(page, table, 201)
    expect(total).toBeGreaterThan(200)
    await selectAllMatching(page, table)
    const marker = `copy-marker-${Date.now()}`
    await page.evaluate((text) => navigator.clipboard.writeText(text), marker)
    await page.evaluate(() => {
      const state = window as Window & { __copyWrites?: string[] }
      state.__copyWrites = []
      const original = navigator.clipboard.writeText.bind(navigator.clipboard)
      navigator.clipboard.writeText = async (value: string) => {
        state.__copyWrites!.push(value)
        return original(value)
      }
    })
    await table.getByTestId('table-selection-copy').click()
    const confirm = page.getByTestId('bulk-write-confirm')
    await expect(confirm).toBeVisible({ timeout: 30_000 })
    await expect(confirm.getByTestId('bulk-write-impact')).toContainText(`${total}`)
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`)
    await expect(table.getByTestId('table-selection-copy')).toBeEnabled()
    // Cancel must not start the all-matching copy walk or replace the marker
    // with TSV. Re-open the confirm dialog: that round trip is the idle
    // barrier a poll that only waits for the marker can miss.
    await table.getByTestId('table-selection-copy').click()
    await expect(confirm).toBeVisible({ timeout: 30_000 })
    await expect.poll(async () => {
      const text = await page.evaluate(() => navigator.clipboard.readText())
      const writes = await page.evaluate(() => (window as Window & { __copyWrites?: string[] }).__copyWrites ?? [])
      const lines = text.trimEnd().split('\n')
      return {
        unchanged: text === marker,
        leakedTableText: text.includes('\t') || lines.length > 1,
        clipboardWrites: writes.length,
      }
    }).toEqual({ unchanged: true, leakedTableText: false, clipboardWrites: 0 })

    await confirm.getByTestId('bulk-write-confirm-button').click()
    await expect(confirm).toHaveCount(0, { timeout: 120_000 })
    await expect.poll(async () => {
      const text = await page.evaluate(() => navigator.clipboard.readText())
      return text.trimEnd().split('\n').length
    }, { timeout: 120_000 }).toBe(total + 1)
    await expect.poll(async () => {
      const writes = await page.evaluate(() => (window as Window & { __copyWrites?: string[] }).__copyWrites ?? [])
      return writes.length
    }).toBe(1)
  })

  test('a failed page load shows the localized copy error and copies nothing', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])

    const table = products(page)
    const total = await ensureAtLeast(page, table, 201)
    expect(total).toBeGreaterThan(200)
    await selectAllMatching(page, table)
    const marker = `copy-error-${Date.now()}`
    await page.evaluate((text) => navigator.clipboard.writeText(text), marker)

    await page.route('**/v1/catalogs/**/search**', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue()
        return
      }
      if (searchPage(route.request().url()) >= 2) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'forced copy range failure' }),
        })
        return
      }
      await route.continue()
    })

    try {
      await table.getByTestId('table-selection-copy').click()
      const confirm = page.getByTestId('bulk-write-confirm')
      await expect(confirm).toBeVisible({ timeout: 30_000 })
      await confirm.getByTestId('bulk-write-confirm-button').click()
      const status = page.getByTestId('status-bar')
      await expect(status).toHaveAttribute('data-kind', 'error', { timeout: 60_000 })
      await expect(status).toContainText('Could not load every selected row. Nothing was copied.')
      await expect.poll(async () => page.evaluate(() => navigator.clipboard.readText())).toBe(marker)
    } finally {
      await page.unroute('**/v1/catalogs/**/search**').catch(() => undefined)
    }
  })
}
