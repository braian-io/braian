// Dragging a selection onto the tree, including every match, and the linked-view union.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable, waitDetailReady } from './ui'

{
  // Former e2e/row327d-drag-to-tree.spec.ts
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
  
  function tree(page: Page) {
    return page.getByTestId('structure-tree')
  }
  
  function cheese(page: Page) {
    return tree(page).getByRole('treeitem', { name: 'Cheese' })
  }
  
  /** The structure title lists every group, so a row stays visible after it moves. */
  async function showWholeTree(page: Page) {
    await tree(page).getByTestId('structure-root').click()
  }
  
  async function openProducts(page: Page) {
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    await expect(cheese(page)).toBeVisible()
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
  
  async function createProduct(page: Page, number: string) {
    const response = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: 'product',
        groups: { food: 'bread' },
        values: { number, name: { en: number }, status: 'draft' },
      },
    })
    expect(response.ok(), await response.text()).toBeTruthy()
    const body = await response.json() as { id: string }
    return body.id
  }
  
  async function showProducts(page: Page, prefix: string, count: number) {
    const filter = products(page).getByTestId('quick-filter')
    await filter.fill(prefix)
    await expect(rows(page)).toHaveCount(count, { timeout: 60_000 })
  }
  
  async function dragOver(page: Page, source: Locator, target: Locator) {
    const label = target.locator('.tree-label')
    const spot = (await label.count()) > 0 ? label.first() : target
    // Both ends are already on screen. Scrolling here detaches virtualized rows.
    const end = await visiblePoint(spot, 0.5)
    const start = await visiblePoint(source, 0.15)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    // A single jump across the window does not deliver dragover on the tree row.
    await page.mouse.move(start.x + 24, start.y, { steps: 6 })
    await page.mouse.move(end.x, end.y, { steps: 30 })
    await page.mouse.move(end.x + 1, end.y + 1)
  }
  
  async function visiblePoint(locator: Locator, across: number) {
    const point = await locator.evaluate((el, across) => {
      const box = el.getBoundingClientRect()
      const rawX = box.left + box.width * across
      const midX = Math.min(Math.max(rawX, box.left + 8), Math.min(box.right - 4, window.innerWidth - 2))
      const midY = Math.min(Math.max(box.top + box.height / 2, 2), window.innerHeight - 2)
      const mid = document.elementFromPoint(midX, midY)
      if (mid && el.contains(mid)) return { x: midX, y: midY }
      const right = Math.min(box.right - 2, window.innerWidth - 2)
      const bottom = Math.min(box.bottom - 2, window.innerHeight - 2)
      for (let y = box.top + 4; y <= bottom; y += 6) {
        for (let x = box.left + 8; x <= right; x += 16) {
          const hit = document.elementFromPoint(x, y)
          if (hit && el.contains(hit)) return { x, y }
        }
      }
      return null
    }, across)
    if (!point) throw new Error('missing drag point')
    return point
  }
  
  test('one product drops onto a tree node immediately and can be undone', async ({ page }) => {
    test.setTimeout(180_000)
    await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const number = `R327D-${stamp}`
    const id = await createProduct(page, number)
    const beforeProposals = await openProposalIds(page)
    await showProducts(page, number, 1)
    const row = page.locator(`#object-row-${id}`)
    await dragOver(page, row, cheese(page))
    await expect(cheese(page)).toHaveAttribute('data-tree-drop', 'add')
    await expect(page.getByTestId('link-drag-ghost')).toHaveText('Add to Cheese')
    await page.mouse.up()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
    await expect.poll(async () => objectGroups(page, id)).toEqual({ food: ['bread', 'cheese'] })
    await expect.poll(async () => openProposalIds(page)).toEqual(beforeProposals)
  
    await showWholeTree(page)
    await expect(row).toBeVisible({ timeout: 60_000 })
    await row.click()
    await waitDetailReady(page)
    await page.getByRole('button', { name: 'History' }).click()
    const history = page.getByTestId('history')
    const changed = history.locator('article').filter({ has: page.getByTestId('field-diff') }).first()
    await expect(changed).toBeVisible({ timeout: 60_000 })
    await expect(changed.getByTestId('field-diff')).toContainText('Group')
    await expect(changed.locator('.diff-new')).toHaveText('Bread, Cheese')
    await changed.getByTestId('rollback').click()
    await expect.poll(async () => objectGroups(page, id)).toEqual({ food: 'bread' })
  })
  
  test('several selected products confirm before they are placed, and cancel writes nothing', async ({ page }) => {
    test.setTimeout(180_000)
    await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const prefix = `R327D-M-${stamp}`
    const created: string[] = []
    for (const suffix of ['A', 'B']) {
      created.push(await createProduct(page, `${prefix}-${suffix}`))
    }
    await showProducts(page, prefix, 2)
    const list = rows(page)
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await dragOver(page, page.locator(`#object-row-${created[0]}`), cheese(page))
    await expect(page.getByTestId('link-drag-ghost')).toHaveText('Add 2 products to Cheese')
    await page.mouse.up()
    await expect(page.getByTestId('bulk-write-impact')).toHaveText('Add 2 products to Cheese?')
    await page.getByTestId('bulk-write-confirm').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    for (const id of created) {
      await expect.poll(async () => objectGroups(page, id)).toEqual({ food: 'bread' })
    }
  
    await showWholeTree(page)
    await showProducts(page, prefix, 2)
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await dragOver(page, page.locator(`#object-row-${created[0]}`), cheese(page))
    await page.mouse.up()
    await expect(page.getByTestId('bulk-write-impact')).toHaveText('Add 2 products to Cheese?')
    await page.getByTestId('bulk-write-confirm-button').click()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
    for (const id of created) {
      await expect.poll(async () => objectGroups(page, id)).toEqual({ food: ['bread', 'cheese'] })
    }
  })
  
  async function holdShift(page: Page) {
    await page.keyboard.down('Shift')
    // Shift before mousedown is a selection gesture and never starts the row drag.
    // Press it once the pointer is already over the node, then nudge so dragover
    // sees the modifier if the key event itself was swallowed.
    const box = await cheese(page).boundingBox()
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 8) + 3, { steps: 2 })
  }
  
  test('shift shows Move and replaces the groups in that tree', async ({ page }) => {
    test.setTimeout(180_000)
    await openProducts(page)
    const stamp = Date.now().toString().slice(-7)
    const alone = await createProduct(page, `R327D-S-${stamp}`)
    const many = [
      await createProduct(page, `R327D-SM-${stamp}-A`),
      await createProduct(page, `R327D-SM-${stamp}-B`),
    ]
    await showProducts(page, `R327D-S-${stamp}`, 1)
    await dragOver(page, page.locator(`#object-row-${alone}`), cheese(page))
    await expect(cheese(page)).toHaveAttribute('data-tree-drop', 'add')
    await expect(page.getByTestId('link-drag-ghost')).toHaveText('Add to Cheese')
    await holdShift(page)
    await expect(cheese(page)).toHaveAttribute('data-tree-drop', 'move')
    await expect(page.getByTestId('link-drag-ghost')).toHaveText('Move to Cheese')
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await expect.poll(async () => objectGroups(page, alone)).toEqual({ food: 'cheese' })
  
    await showWholeTree(page)
    await showProducts(page, `R327D-SM-${stamp}`, 2)
    const list = rows(page)
    await list.nth(0).click()
    await list.nth(1).click({ modifiers: ['Shift'] })
    await dragOver(page, page.locator(`#object-row-${many[0]}`), cheese(page))
    await expect(page.getByTestId('link-drag-ghost')).toHaveText('Add 2 products to Cheese')
    await holdShift(page)
    await expect(page.getByTestId('link-drag-ghost')).toHaveText('Move 2 products to Cheese')
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await expect(page.getByTestId('bulk-write-impact')).toHaveText('Move 2 products to Cheese?')
    await page.getByTestId('bulk-write-confirm-button').click()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    for (const id of many) {
      await expect.poll(async () => objectGroups(page, id)).toEqual({ food: 'cheese' })
    }
  })
  
  test('dragging a group onto another group still reparents it', async ({ page }) => {
    test.setTimeout(120_000)
    await openProducts(page)
    const yoghurt = tree(page).getByRole('treeitem', { name: 'Yoghurt' })
    const beverages = tree(page).getByRole('treeitem', { name: 'Beverages' })
    await yoghurt.dragTo(beverages)
    await expect(page.getByTestId('unsaved-changes')).toBeVisible()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await page.getByTestId('discard-draft').click()
    await expect.poll(() => page.getByTestId('unsaved-changes').count(), { timeout: 30_000 }).toBe(0)
  })
}

{
  // Former e2e/row351-drag-all-matching-to-tree.spec.ts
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
  
  function tree(page: Page) {
    return page.getByTestId('structure-tree')
  }
  
  function cheese(page: Page) {
    return tree(page).getByRole('treeitem', { name: 'Cheese' })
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
      const number = `SYN-R351-${stamp}-${index}`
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
    }, { timeout: 120_000 }).toBeGreaterThanOrEqual(minimum)
    return rowTotal(table)
  }
  
  async function waitIndexed(page: Page, table: Locator, total: number) {
    await expect.poll(async () => rowTotal(table), { timeout: 120_000 }).toBe(total)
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
  
  async function objectGroups(page: Page, id: string) {
    const response = await page.request.get(`/v1/objects/${id}`)
    expect(response.ok(), await response.text()).toBeTruthy()
    const body = await response.json() as { groups?: Record<string, string | string[]> }
    return body.groups ?? {}
  }
  
  async function createProduct(page: Page, number: string) {
    const response = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: 'product',
        groups: { food: 'bread' },
        values: { number, name: { en: number }, status: 'draft' },
      },
    })
    expect(response.ok(), await response.text()).toBeTruthy()
    const body = await response.json() as { id: string }
    return body.id
  }
  
  async function dragOver(page: Page, source: Locator, target: Locator) {
    const label = target.locator('.tree-label')
    const spot = (await label.count()) > 0 ? label.first() : target
    const end = await visiblePoint(spot, 0.5)
    const start = await visiblePoint(source, 0.15)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + 24, start.y, { steps: 6 })
    await page.mouse.move(end.x, end.y, { steps: 30 })
    await page.mouse.move(end.x + 1, end.y + 1)
  }
  
  async function visiblePoint(locator: Locator, across: number) {
    const point = await locator.evaluate((el, across) => {
      const box = el.getBoundingClientRect()
      const rawX = box.left + box.width * across
      const midX = Math.min(Math.max(rawX, box.left + 8), Math.min(box.right - 4, window.innerWidth - 2))
      const midY = Math.min(Math.max(box.top + box.height / 2, 2), window.innerHeight - 2)
      const mid = document.elementFromPoint(midX, midY)
      if (mid && el.contains(mid)) return { x: midX, y: midY }
      const right = Math.min(box.right - 2, window.innerWidth - 2)
      const bottom = Math.min(box.bottom - 2, window.innerHeight - 2)
      for (let y = box.top + 4; y <= bottom; y += 6) {
        for (let x = box.left + 8; x <= right; x += 16) {
          const hit = document.elementFromPoint(x, y)
          if (hit && el.contains(hit)) return { x, y }
        }
      }
      return null
    }, across)
    if (!point) throw new Error('missing drag point')
    return point
  }
  
  test('drag after Select all matching links every match, not only the loaded page', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
  
    const table = products(page)
    let total = await ensureAtLeast(page, table, PAGE_SIZE + 1)
    const stamp = Date.now()
    const tracked = await createProduct(page, `SYN-R351-T-${stamp}`)
    await page.reload()
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
    total += 1
    await waitIndexed(page, table, total)
  
    const matchTotal = await selectAllMatching(page, table)
    expect(matchTotal).toBe(total)
  
    await dragOver(page, rows(page).first(), cheese(page))
    await expect(page.getByTestId('link-drag-ghost')).toHaveText(`Add ${matchTotal} products to Cheese`)
    await page.mouse.up()
    await expect(page.getByTestId('bulk-write-impact')).toHaveText(`Add ${matchTotal} products to Cheese?`)
    await page.getByTestId('bulk-write-confirm-button').click()
    await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  
    await expect.poll(async () => objectGroups(page, tracked), { timeout: 120_000 }).toEqual({ food: ['bread', 'cheese'] })
  })
}

{
  // Former e2e/row327f-union.spec.ts
  const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
  const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'
  
  async function login(page: Page) {
    await openSignedIn(page)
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
}
