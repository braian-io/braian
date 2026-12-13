// Graph menus, object-node link actions, and the shared link picker.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openSignedIn } from './session'
import { closeAllAgentTabs, ensureNoAgentTabs, mainTable, openDemoWorkspace, paneWithTab, waitDetailReady } from './ui'

{
  // Former e2e/row128-type-menu.spec.ts
  const shots = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row128-type-menu')
  
  const forbiddenGlobals = ['Search', 'Sign out', 'Light mode', 'Send feedback', 'Open agent', 'Switch catalog', 'Export']
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(mainTable(page)).toBeVisible()
  }
  
  async function openModelGraph(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const graphTab = page.locator('.pane-tab', { hasText: 'Model graph' }).first()
    await expect(graphTab).toBeVisible({ timeout: 60_000 })
    await graphTab.click()
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
  }
  
  function graphNodes(page: Page) {
    return page.getByTestId('graph-nodes')
  }
  
  async function nodeMarker(page: Page, id: string) {
    const node = graphNodes(page).locator(`[data-node-id="${id}"]`)
    await expect(node).toHaveCount(1)
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-x', /^\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-y', /^\d+$/, { timeout: 30_000 })
    const x = Number(await node.getAttribute('data-x'))
    const y = Number(await node.getAttribute('data-y'))
    expect(Number.isFinite(x), `${id} published x`).toBe(true)
    expect(Number.isFinite(y), `${id} published y`).toBe(true)
    return { node, x, y }
  }
  
  async function menuEntries(menu: Locator) {
    await expect(menu).toBeVisible()
    return (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim())
  }
  
  async function expectNoGlobals(menu: Locator) {
    const text = (await menu.innerText()) ?? ''
    for (const label of forbiddenGlobals) {
      expect(text.includes(label), `menu must not contain "${label}"`).toBe(false)
    }
  }
  
  async function expectNearNode(menu: Locator, x: number, y: number) {
    const box = await menu.boundingBox()
    expect(box, 'menu box').toBeTruthy()
    const distance = Math.hypot(box!.x + box!.width / 2 - x, box!.y + box!.height / 2 - y)
    expect(distance, 'menu opens at the node, not the viewport corner').toBeLessThan(300)
  }
  
  async function shot(page: Page, name: string) {
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: join(shots, `${name}.png`) })
  }
  
  async function openObjectTypes(page: Page) {
    await expect(page.getByTestId('object-types-table')).toBeVisible({ timeout: 30_000 })
  }
  
  async function activeTypeRow(page: Page, key: string) {
    const row = page.getByTestId('object-types-table').locator(`[data-testid="standard-grid-row"][data-key="${key}"]`)
    await expect(row).toHaveCount(1)
    return row
  }
  
  test('type nodes show exact type actions and Product, Supplier and Article differ', async ({ page }) => {
    test.setTimeout(150_000)
    await login(page)
    await openModelGraph(page)
  
    const cases = [
      { id: 'type:product', label: 'Open Product', shot: 'product-right-click' },
      { id: 'type:supplier', label: 'Open Supplier', shot: 'supplier-right-click' },
      { id: 'type:article', label: 'Open Article', shot: 'article-right-click' },
    ]
    for (const item of cases) {
      const { x, y } = await nodeMarker(page, item.id)
      await page.mouse.click(x, y, { button: 'right' })
      const menu = page.getByTestId('context-menu')
      expect(await menuEntries(menu)).toEqual([item.label])
      await expectNoGlobals(menu)
      await expectNearNode(menu, x, y)
      await shot(page, item.shot)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
  })
  
  test('keyboard shortcuts open the same menu at the node and the focus ring is visible', async ({ page }) => {
    test.setTimeout(150_000)
    await login(page)
    await openModelGraph(page)
  
    const { node, x, y } = await nodeMarker(page, 'type:product')
    await page.mouse.click(x, y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    const rightClickEntries = await menuEntries(menu)
    await expectNearNode(menu, x, y)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  
    await node.focus()
    const ring = page.getByTestId('graph-focus-ring')
    await expect(ring).toBeVisible()
    const ringBox = await ring.boundingBox()
    expect(ringBox, 'focus ring box').toBeTruthy()
    const ringDistance = Math.hypot(ringBox!.x + ringBox!.width / 2 - x, ringBox!.y + ringBox!.height / 2 - y)
    expect(ringDistance, 'focus ring sits on the visible node').toBeLessThan(6)
    expect(await ring.evaluate((element) => getComputedStyle(element).borderTopWidth)).not.toBe('0px')
    await shot(page, 'product-focus-ring')
  
    await page.keyboard.press('Shift+F10')
    expect(await menuEntries(menu)).toEqual(rightClickEntries)
    await expectNearNode(menu, x, y)
    await shot(page, 'product-keyboard-shift-f10')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  
    await node.focus()
    await page.keyboard.press('Control+Enter')
    expect(await menuEntries(menu)).toEqual(rightClickEntries)
    await expectNearNode(menu, x, y)
    await shot(page, 'product-keyboard-ctrl-enter')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  
    await node.focus()
    await page.keyboard.press('ContextMenu')
    expect(await menuEntries(menu)).toEqual(rightClickEntries)
    await expectNearNode(menu, x, y)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  
    const supplier = await nodeMarker(page, 'type:supplier')
    await supplier.node.focus()
    await expect(page.getByTestId('graph-focus-ring')).toBeVisible()
    await shot(page, 'supplier-focus-ring')
    await page.keyboard.press('Shift+F10')
    expect(await menuEntries(menu)).toEqual(['Open Supplier'])
    await expectNearNode(menu, supplier.x, supplier.y)
    await shot(page, 'supplier-keyboard-shift-f10')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  })
  
  test('Open Product and Open Supplier select that type in Object types', async ({ page }) => {
    test.setTimeout(150_000)
    await login(page)
    await openModelGraph(page)
  
    const product = await nodeMarker(page, 'type:product')
    await page.mouse.click(product.x, product.y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    expect(await menuEntries(menu)).toEqual(['Open Product'])
    await menu.getByRole('menuitem', { name: 'Open Product' }).click()
    await openObjectTypes(page)
    const productRow = await activeTypeRow(page, 'product')
    await expect(productRow).toHaveClass(/\bon\b/)
    await shot(page, 'product-open-effect')
  
    await openModelGraph(page)
    const supplier = await nodeMarker(page, 'type:supplier')
    await page.mouse.click(supplier.x, supplier.y, { button: 'right' })
    expect(await menuEntries(menu)).toEqual(['Open Supplier'])
    await menu.getByRole('menuitem', { name: 'Open Supplier' }).click()
    await openObjectTypes(page)
    const supplierRow = await activeTypeRow(page, 'supplier')
    await expect(supplierRow).toHaveClass(/\bon\b/)
    await shot(page, 'supplier-open-effect')
  })
  
  test('empty canvas right-click opens only our Fit / Re-layout menu', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    await openModelGraph(page)
  
    const stage = page.getByTestId('graph-stage')
    const box = await stage.boundingBox()
    expect(box, 'graph stage box').toBeTruthy()
    // Bottom-left is canvas: the compact legend sits at the top in this pane.
    await page.mouse.click(box!.x + 24, box!.y + box!.height - 24, { button: 'right' })
    // 128g tightened this: the empty canvas may show Fit / Re-layout, never
    // Chrome's menu. It never shows a node menu.
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    expect(await menuEntries(menu)).toEqual(['Fit', 'Re-layout', 'Reset zoom'])
    await shot(page, 'empty-canvas-right-click')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  })
  
  test('object graph node menu still opens without globals', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
  
    const tab = page.locator('nav.tabs').getByRole('button', { name: /^Items/ })
    await tab.click()
    await expect(tab).toHaveClass(/active/)
    const articles = page.locator('section.pane').filter({
      has: page.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Articles' }),
    })
    await articles.getByTestId('quick-filter').fill('ART-CHED-200')
    const row = articles.getByTestId('object-row').filter({ hasText: 'ART-CHED-200' }).first()
    await expect(row).toBeVisible()
    const objectId = (await row.getAttribute('id'))?.replace(/^object-row-/, '') ?? ''
    expect(objectId, 'article row id').not.toBe('')
    await row.click()
    await page.locator('.pane-tab', { hasText: 'Graph' }).first().click()
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
  
    const { x, y } = await nodeMarker(page, `object:${objectId}`)
    await page.mouse.click(x, y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    expect((await menuEntries(menu)).length).toBeGreaterThan(0)
    await expectNoGlobals(menu)
    await shot(page, 'object-node-menu')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  })
}

{
  // Former e2e/row128b-object-node-links.spec.ts
  const shots = process.env.BRAIAN_ROW128B_SHOTS
    ? resolve(process.env.BRAIAN_ROW128B_SHOTS)
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row128b-object-node-links')
  
  const ARTICLE_ENTRIES = ['Link Product…', 'Link Supplier…', 'Link Replaced by…', 'Link Replaces…']
  const PRODUCT_ENTRIES = ['Link Articles…', 'Link Suppliers…']
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(mainTable(page)).toBeVisible()
  }
  
  async function openObjectGraph(page: Page, title: 'Articles' | 'Products', key: string) {
    await openDemoWorkspace(page, title)
    await closeAllAgentTabs(page)
    const pane = page.locator('section.pane').filter({
      has: page.locator('.pane-tab[data-view-type="object_table"]', { hasText: title }),
    })
    await pane.getByTestId('quick-filter').fill(key)
    const row = pane.getByTestId('object-row').filter({ hasText: key }).first()
    await expect(row).toBeVisible()
    const objectId = (await row.getAttribute('id'))?.replace(/^object-row-/, '') ?? ''
    expect(objectId, `${key} object id`).not.toBe('')
    await row.click()
    await page.locator('.pane-tab', { hasText: 'Graph' }).first().click()
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await ensureNoAgentTabs(page)
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    return objectId
  }
  
  async function nodeMarker(page: Page, id: string) {
    const node = page.getByTestId('graph-nodes').locator(`[data-node-id="${id}"]`)
    await expect(node).toHaveCount(1)
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-x', /^-?\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-y', /^-?\d+$/, { timeout: 30_000 })
    const x = Number(await node.getAttribute('data-x'))
    const y = Number(await node.getAttribute('data-y'))
    expect(Number.isFinite(x), `${id} published x`).toBe(true)
    expect(Number.isFinite(y), `${id} published y`).toBe(true)
    return { node, x, y }
  }
  
  async function menuEntries(menu: Locator) {
    await expect(menu).toBeVisible()
    return (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim())
  }
  
  async function openNodeMenu(page: Page, id: string) {
    const { x, y } = await nodeMarker(page, id)
    await page.mouse.click(x, y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    return { menu, x, y }
  }
  
  async function expectNearNode(menu: Locator, x: number, y: number) {
    const box = await menu.boundingBox()
    expect(box, 'menu box').toBeTruthy()
    const distance = Math.hypot(box!.x + box!.width / 2 - x, box!.y + box!.height / 2 - y)
    expect(distance, 'menu opens at the node, not the viewport corner').toBeLessThan(300)
  }
  
  async function shot(page: Page, name: string) {
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: join(shots, `${name}.png`) })
  }
  
  test('article node menu entries open the link picker for the right relation and direction', async ({ page }) => {
    test.setTimeout(150_000)
    await login(page)
    const objectId = await openObjectGraph(page, 'Articles', 'ART-CHED-200')
    const nodeId = `object:${objectId}`
  
    const { menu, x, y } = await openNodeMenu(page, nodeId)
    expect(await menuEntries(menu)).toEqual(ARTICLE_ENTRIES)
    await expectNearNode(menu, x, y)
    await shot(page, 'article-node-menu')
  
    await menu.getByRole('menuitem', { name: 'Link Supplier…', exact: true }).click()
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    await expect(page.getByTestId('link-picker-relation')).toHaveText('Supplier · To this object')
    await shot(page, 'article-supplier-picker')
  
    await picker.getByTestId('link-search').fill('SUP-')
    const peer = picker.getByRole('option').first()
    await expect(peer).toBeVisible()
    await peer.click()
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('link-type-single')).toHaveAttribute('data-choice', 'supplier_articles:in')
    await expect(page.getByTestId('link-type-single')).toHaveText('Supplier')
    await shot(page, 'article-supplier-create-direction')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
  
    const product = await openNodeMenu(page, nodeId)
    expect(await menuEntries(product.menu)).toEqual(ARTICLE_ENTRIES)
    await product.menu.getByRole('menuitem', { name: 'Link Product…', exact: true }).click()
    await expect(page.getByTestId('link-picker-relation')).toHaveText('Product · To this object')
    await shot(page, 'article-product-picker')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('link-picker')).toHaveCount(0)
  
    const replaced = await openNodeMenu(page, nodeId)
    await replaced.menu.getByRole('menuitem', { name: 'Link Replaced by…', exact: true }).click()
    await expect(page.getByTestId('link-picker-relation')).toHaveText('Replaced by · From this object')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('link-picker')).toHaveCount(0)
  })
  
  test('product node menu entries open the link picker for the right relation and direction', async ({ page }) => {
    test.setTimeout(150_000)
    await login(page)
    const objectId = await openObjectGraph(page, 'Products', 'PROD-CHEDDAR')
    const nodeId = `object:${objectId}`
  
    const { menu, x, y } = await openNodeMenu(page, nodeId)
    expect(await menuEntries(menu)).toEqual(PRODUCT_ENTRIES)
    await expectNearNode(menu, x, y)
    await shot(page, 'product-node-menu')
  
    await menu.getByRole('menuitem', { name: 'Link Articles…', exact: true }).click()
    await expect(page.getByTestId('link-picker')).toBeVisible()
    await expect(page.getByTestId('link-picker-relation')).toHaveText('Articles · From this object')
    await shot(page, 'product-articles-picker')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('link-picker')).toHaveCount(0)
  
    const suppliers = await openNodeMenu(page, nodeId)
    await suppliers.menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await expect(page.getByTestId('link-picker-relation')).toHaveText('Suppliers · From this object')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('link-picker')).toHaveCount(0)
  })
  
  test('right-click works while hovering and after clicks, and the keyboard opens the same menu', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    const objectId = await openObjectGraph(page, 'Articles', 'ART-CHED-200')
    const nodeId = `object:${objectId}`
    const canvas = page.locator('canvas[data-testid=graph]')
  
    let marker = await nodeMarker(page, nodeId)
    await page.mouse.move(marker.x, marker.y)
    await expect(canvas).toHaveAttribute('data-settled', 'true')
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    let menu = page.getByTestId('context-menu')
    expect(await menuEntries(menu)).toEqual(ARTICLE_ENTRIES)
    await expectNearNode(menu, marker.x, marker.y)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  
    await page.mouse.click(marker.x, marker.y)
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    for (let attempt = 0; attempt < 4; attempt += 1) {
      marker = await nodeMarker(page, nodeId)
      await page.mouse.move(marker.x, marker.y)
      await page.mouse.click(marker.x, marker.y, { button: 'right' })
      menu = page.getByTestId('context-menu')
      expect(await menuEntries(menu), `right-click ${attempt + 1} after click`).toEqual(ARTICLE_ENTRIES)
      await expectNearNode(menu, marker.x, marker.y)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
    await shot(page, 'article-after-click-right-clicks')
  
    const node = (await nodeMarker(page, nodeId)).node
    for (const shortcut of ['Control+Enter', 'Shift+F10', 'ContextMenu']) {
      await node.focus()
      await page.keyboard.press(shortcut)
      menu = page.getByTestId('context-menu')
      expect(await menuEntries(menu), `${shortcut} opens the object menu`).toEqual(ARTICLE_ENTRIES)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
  
    const productNode = page.getByTestId('graph-nodes').locator('[data-subtitle="Product"]').first()
    await expect(productNode).toHaveCount(1)
    const productMarker = {
      x: Number(await productNode.getAttribute('data-x')),
      y: Number(await productNode.getAttribute('data-y')),
    }
    await page.mouse.move(marker.x, marker.y)
    await page.mouse.click(productMarker.x, productMarker.y, { button: 'right' })
    expect(await menuEntries(page.getByTestId('context-menu'))).toEqual([...PRODUCT_ENTRIES, 'Remove link'])
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('context-menu')).toHaveCount(0)
  })
}

{
  // Former e2e/row128c-graph-link-flow.spec.ts
  const shots = process.env.BRAIAN_ROW128C_SHOTS
    ? resolve(process.env.BRAIAN_ROW128C_SHOTS)
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row128c-graph-link-flow')
  
  const ARTICLE = { title: 'Articles', key: 'ART-CHOC-100', id: '018f1000-0000-7000-8000-000000000025' }
  const PRODUCT = { title: 'Products', key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014' }
  const SUPPLIER = { title: 'Suppliers', key: 'SUP-COAST', id: '018f1000-0000-7000-8000-000000000002' }
  const NORTHMILL = { id: '018f1000-0000-7000-8000-000000000001', key: 'SUP-NORTH', name: 'Northmill Foods' }
  
  const ARTICLE_MENU = ['Link Product…', 'Link Supplier…', 'Link Replaced by…', 'Link Replaces…']
  const PRODUCT_MENU = ['Link Articles…', 'Link Suppliers…']
  const SUPPLIER_MENU = ['Link Articles…', 'Link Product…']
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  
  type Box = { x: number; y: number; width: number; height: number }
  type Rect = { left: number; top: number; right: number; bottom: number }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(mainTable(page)).toBeVisible()
  }
  
  /** Put one supplier in the same Recent store Ctrl+K and the picker read. */
  async function seedRecent(page: Page) {
    await page.addInitScript((item) => {
      const id = `hit:${item.id}`
      const now = Date.now()
      localStorage.setItem('braian.palette.rows', JSON.stringify({
        [id]: { id, group: 'search', title: item.name, subtitle: item.key, typeKey: 'supplier' },
      }))
      localStorage.setItem('braian.frecency', JSON.stringify({ [id]: { uses: 3, last: now } }))
    }, NORTHMILL)
  }
  
  async function openObjectGraph(page: Page, item: { title: string; key: string }) {
    await openDemoWorkspace(page, item.title)
    await closeAllAgentTabs(page)
    const pane = paneWithTab(page, item.title)
    await pane.getByTestId('quick-filter').fill(item.key)
    const row = pane.getByTestId('object-row').filter({ hasText: item.key }).first()
    await expect(row).toBeVisible()
    await row.click()
    await page.locator('.pane-tab', { hasText: 'Graph' }).first().click()
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await ensureNoAgentTabs(page)
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
  }
  
  async function openObjectDetail(page: Page, item: { title: string; key: string }) {
    await openDemoWorkspace(page, item.title)
    const pane = paneWithTab(page, item.title)
    await pane.getByTestId('quick-filter').fill(item.key)
    const row = pane.getByTestId('object-row').filter({ hasText: item.key }).first()
    await expect(row).toBeVisible()
    await row.click()
    const detail = page.getByTestId('object-detail')
    if (!(await detail.isVisible().catch(() => false))) {
      const detailTab = page.locator('.pane-tab[data-view-type="object_detail"]:visible').first()
      if ((await detailTab.count()) > 0) await detailTab.click()
    }
    await expect(detail).toBeVisible()
    await expect(detail).toContainText(item.key)
  }
  
  async function nodeMarker(page: Page, id: string) {
    const node = page.getByTestId('graph-nodes').locator(`[data-node-id="object:${id}"]`)
    await expect(node).toHaveCount(1)
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-x', /^-?\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-y', /^-?\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-r', /^\d+$/, { timeout: 30_000 })
    return node
  }
  
  async function nodeAvoid(page: Page, id: string) {
    const node = await nodeMarker(page, id)
    const x = Number(await node.getAttribute('data-x'))
    const y = Number(await node.getAttribute('data-y'))
    const r = Number(await node.getAttribute('data-r'))
    const caption = (await node.innerText()).trim()
    const width = Math.max(r * 2, caption.length * 7 + 16)
    return {
      left: x - width / 2,
      top: y - r,
      right: x + width / 2,
      bottom: y + r + 22,
      x,
      y,
      r,
    }
  }
  
  async function openNodeMenu(page: Page, id: string) {
    const avoid = await nodeAvoid(page, id)
    await page.mouse.click(avoid.x, avoid.y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    return { menu, avoid }
  }
  
  async function menuEntries(menu: Locator) {
    return (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim())
  }
  
  async function sectionLabels(page: Page) {
    const labels = await page.getByTestId('link-section').locator('h3').allInnerTexts()
    return labels.map((text) => text.replace(/\s*\(\d+\)$/, '').trim())
  }
  
  function menuSectionLabels(entries: string[]) {
    return entries.map((text) => text.replace(/^Link /, '').replace(/…$/, ''))
  }
  
  async function pickerSnapshot(page: Page) {
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    return {
      heading: (await picker.locator('.palette-heading').allInnerTexts()).map((text) => text.trim()).join('|'),
      source: await picker.getByTestId('link-picker-source').innerText(),
      relation: await picker.getByTestId('link-picker-relation').innerText(),
      rows: (await picker.getByRole('option').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()),
      text: await picker.innerText(),
    }
  }
  
  async function openSectionPicker(page: Page, section: string) {
    const card = page.getByTestId('link-section').filter({ has: page.locator('h3', { hasText: section }) })
    await card.getByTestId('add-link').click()
    return page.getByTestId('link-picker')
  }
  
  function overlaps(a: Box, b: Rect) {
    return a.x < b.right - 1 && a.x + a.width > b.left + 1 && a.y < b.bottom - 1 && a.y + a.height > b.top + 1
  }
  
  async function shot(page: Page, name: string) {
    if (!shots) return
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: join(shots, `${name}.png`) })
  }
  
  test('object node menus come from each node type and match the Detail sections', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await openObjectGraph(page, ARTICLE)
  
    const article = await openNodeMenu(page, ARTICLE.id)
    expect(await menuEntries(article.menu)).toEqual(ARTICLE_MENU)
    await shot(page, 'article-menu')
    await page.keyboard.press('Escape')
  
    const product = await openNodeMenu(page, PRODUCT.id)
    expect(await menuEntries(product.menu)).toEqual([...PRODUCT_MENU, 'Remove link'])
    await shot(page, 'product-menu')
    await page.keyboard.press('Escape')
  
    const supplier = await openNodeMenu(page, SUPPLIER.id)
    expect(await menuEntries(supplier.menu)).toEqual([...SUPPLIER_MENU, 'Remove link'])
    await shot(page, 'supplier-menu')
    await page.keyboard.press('Escape')
  
    expect(ARTICLE_MENU).not.toEqual(PRODUCT_MENU)
    expect(PRODUCT_MENU).not.toEqual(SUPPLIER_MENU)
    expect(ARTICLE_MENU).not.toEqual(SUPPLIER_MENU)
    for (const menu of [ARTICLE_MENU, PRODUCT_MENU, SUPPLIER_MENU]) {
      expect(menu.some((entry) => /supplier of product/i.test(entry))).toBe(false)
    }
  
    for (const item of [ARTICLE, PRODUCT, SUPPLIER]) {
      await openObjectDetail(page, item)
      const detailSections = await sectionLabels(page)
      const menu = item === ARTICLE ? ARTICLE_MENU : item === PRODUCT ? PRODUCT_MENU : SUPPLIER_MENU
      expect(menuSectionLabels(menu), `${item.key} menu mirrors its Detail sections`).toEqual(detailSections)
    }
  })
  
  test('Detail and Graph open the same picker; filtering, exclusion and the write stay shared', async ({ page }) => {
    test.setTimeout(240_000)
    await seedRecent(page)
    await login(page)
  
    await openObjectDetail(page, PRODUCT)
    await openSectionPicker(page, 'Suppliers')
    await expect(page.getByTestId('link-picker').locator('.palette-heading')).toHaveText('Recent')
    const detailRecent = await pickerSnapshot(page)
    expect(detailRecent.source).toBe('PROD-CHOC · Dark chocolate 70%')
    expect(detailRecent.relation).toBe('Suppliers · From this object')
    expect(detailRecent.rows.some((row) => row.includes('SUP-NORTH'))).toBe(true)
    expect(detailRecent.text).not.toMatch(UUID)
    await page.getByTestId('link-search').fill('SUP-N')
    await expect(page.getByTestId('link-picker').locator('.palette-heading')).toHaveText('Objects')
    await expect(page.getByTestId('link-picker').getByRole('option').filter({ hasText: 'SUP-NORTH' })).toBeVisible()
    const detailTyped = await pickerSnapshot(page)
    expect(detailTyped.text).not.toMatch(UUID)
    await page.getByTestId('link-picker').getByRole('option').filter({ hasText: 'SUP-NORTH' }).click()
    const detailDialog = page.getByTestId('link-create-dialog')
    await expect(detailDialog).toBeVisible()
    const detailEnds = await detailDialog.getByTestId('link-ends').innerText()
    expect(detailEnds).toContain('PROD-CHOC')
    expect(detailEnds).toContain('Dark chocolate 70%')
    expect(detailEnds).toContain('SUP-NORTH')
    expect(detailEnds).toContain('Northmill Foods')
    expect(detailEnds).toContain('— Suppliers —')
    expect(detailEnds).not.toMatch(UUID)
    await detailDialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(detailDialog).toHaveCount(0)
  
    await openObjectGraph(page, PRODUCT)
    const { menu } = await openNodeMenu(page, PRODUCT.id)
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await expect(page.getByTestId('link-picker').locator('.palette-heading')).toHaveText('Recent')
    const graphRecent = await pickerSnapshot(page)
    expect(graphRecent.source).toBe('PROD-CHOC · Dark chocolate 70%')
    expect(graphRecent.relation).toBe('Suppliers · From this object')
    expect(graphRecent.rows.some((row) => row.includes('SUP-NORTH'))).toBe(true)
    expect(graphRecent.text).not.toMatch(UUID)
    await shot(page, 'graph-picker-recent')
    await page.getByTestId('link-search').fill('SUP-N')
    await expect(page.getByTestId('link-picker').locator('.palette-heading')).toHaveText('Objects')
    await expect(page.getByTestId('link-picker').getByRole('option').filter({ hasText: 'SUP-NORTH' })).toBeVisible()
    const graphTyped = await pickerSnapshot(page)
    expect(graphTyped.text).not.toMatch(UUID)
    expect(graphRecent.heading).toBe(detailRecent.heading)
    expect(graphRecent.rows).toEqual(detailRecent.rows)
    expect(graphTyped.heading).toBe(detailTyped.heading)
    expect(graphTyped.rows).toEqual(detailTyped.rows)
  
    // Candidate types come only from the relation, never from products or articles.
    await page.getByTestId('link-search').fill('PROD')
    await expect(page.getByTestId('link-picker-empty')).toBeVisible()
    await page.getByTestId('link-search').fill('ART')
    await expect(page.getByTestId('link-picker-empty')).toBeVisible()
    await page.getByTestId('link-search').fill('SUP-')
    await expect(page.getByTestId('link-picker').getByRole('option').first()).toBeVisible()
    const supplierRows = await page.getByTestId('link-picker').getByRole('option').allInnerTexts()
    expect(supplierRows.length).toBeGreaterThan(0)
    for (const row of supplierRows) expect(row).toMatch(/SUP-/)
  
    await page.getByTestId('link-search').fill('SUP-NORTH')
    await expect(page.getByTestId('link-picker').locator('.palette-heading')).toHaveText('Objects')
    const choice = page.getByTestId('link-picker').getByRole('option').filter({ hasText: 'SUP-NORTH' })
    await expect(choice).toBeVisible()
    await choice.click()
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    const ends = await dialog.getByTestId('link-ends').innerText()
    expect(ends).toContain('PROD-CHOC')
    expect(ends).toContain('Dark chocolate 70%')
    expect(ends).toContain('SUP-NORTH')
    expect(ends).toContain('Northmill Foods')
    expect(ends).toContain('— Suppliers —')
    expect(ends).not.toMatch(UUID)
    expect(await dialog.innerText()).not.toMatch(UUID)
    await shot(page, 'graph-create-dialog')
  
    const created = page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/links') && response.request().method() === 'POST',
    )
    await page.getByTestId('link-create-confirm').click()
    const body = (await (await created).json()) as { id?: string }
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('graph-edges')).toContainText('Suppliers')
    for (const label of await page.getByTestId('graph-edges').locator('[data-edge-id]').allInnerTexts()) {
      expect(label.trim(), 'all edge labels use sentence case').toMatch(/^[A-Z]/)
    }
    await shot(page, 'graph-edge-created')
  
    // The new peer is linked now; it must not be offered again.
    const again = await openNodeMenu(page, PRODUCT.id)
    await again.menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await page.getByTestId('link-search').fill('SUP-NORTH')
    await expect(page.getByTestId('link-picker-empty')).toHaveText('Already linked.')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('link-picker')).toHaveCount(0)
  
    expect(body.id, 'created link id').toBeTruthy()
    const removed = await page.request.delete(`/v1/catalogs/product/links/${body.id}`)
    expect(removed.ok()).toBe(true)
  })
  
  test('menu and graph dialog stay clear of a node at the right edge', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await openObjectGraph(page, ARTICLE)
  
    const avoid = await nodeAvoid(page, PRODUCT.id)
    expect(avoid.x, 'product node sits near the right edge').toBeGreaterThan(1100)
    const { menu } = await openNodeMenu(page, PRODUCT.id)
    const menuBox = await menu.boundingBox()
    expect(menuBox, 'menu box').toBeTruthy()
    expect(overlaps(menuBox! as Box, avoid), 'menu must not cover the node circle or label').toBe(false)
    expect(menuBox!.x).toBeGreaterThanOrEqual(0)
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(1440)
    expect(menuBox!.y).toBeGreaterThanOrEqual(0)
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(900)
    await shot(page, 'right-edge-menu')
  
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await page.getByTestId('link-search').fill('SUP-N')
    const choice = page.getByTestId('link-picker').getByRole('option').first()
    await expect(choice).toBeVisible()
    await choice.click()
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    const dialogBox = await dialog.boundingBox()
    const current = await nodeAvoid(page, PRODUCT.id)
    expect(dialogBox, 'dialog box').toBeTruthy()
    expect(overlaps(dialogBox! as Box, current), 'graph dialog must not cover the clicked node').toBe(false)
    expect(dialogBox!.x).toBeGreaterThanOrEqual(0)
    expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(1440)
    expect(dialogBox!.y).toBeGreaterThanOrEqual(0)
    expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(900)
    await shot(page, 'right-edge-dialog')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })
}

{
  // Former e2e/row128d-link-flow-polish.spec.ts
  const shots = process.env.BRAIAN_ROW128D_SHOTS
    ? resolve(process.env.BRAIAN_ROW128D_SHOTS)
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row128d-link-flow-polish')
  
  const ARTICLE = { title: 'Articles', key: 'ART-CHOC-100', id: '018f1000-0000-7000-8000-000000000025' }
  const PRODUCT = { title: 'Products', key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014' }
  const NORTHMILL = { key: 'SUP-NORTH', name: 'Northmill Foods' }
  
  type Box = { x: number; y: number; width: number; height: number }
  type Rect = { left: number; top: number; right: number; bottom: number }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(mainTable(page)).toBeVisible()
  }
  
  async function openObjectGraph(page: Page, item: { title: string; key: string }) {
    await openDemoWorkspace(page, item.title)
    await closeAllAgentTabs(page)
    const pane = paneWithTab(page, item.title)
    await pane.getByTestId('quick-filter').fill(item.key)
    const row = pane.getByTestId('object-row').filter({ hasText: item.key }).first()
    await expect(row).toBeVisible()
    await row.click()
    await page.locator('.pane-tab', { hasText: 'Graph' }).first().click()
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await ensureNoAgentTabs(page)
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
  }
  
  async function openObjectDetail(page: Page, item: { title: string; key: string }) {
    await openDemoWorkspace(page, item.title)
    const pane = paneWithTab(page, item.title)
    await pane.getByTestId('quick-filter').fill(item.key)
    const row = pane.getByTestId('object-row').filter({ hasText: item.key }).first()
    await expect(row).toBeVisible()
    await row.click()
    const detail = page.getByTestId('object-detail')
    if (!(await detail.isVisible().catch(() => false))) {
      const detailTab = page.locator('.pane-tab[data-view-type="object_detail"]:visible').first()
      if ((await detailTab.count()) > 0) await detailTab.click()
    }
    await expect(detail).toContainText(item.key)
    await waitDetailReady(page, detail)
  }
  
  async function nodeMarker(page: Page, id: string) {
    const node = page.getByTestId('graph-nodes').locator(`[data-node-id="object:${id}"]`)
    await expect(node).toHaveCount(1)
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-x', /^-?\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-y', /^-?\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-r', /^\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-label-left', /^-?\d+$/, { timeout: 30_000 })
    return node
  }
  
  async function nodeAvoid(page: Page, id: string) {
    const node = await nodeMarker(page, id)
    const x = Number(await node.getAttribute('data-x'))
    const y = Number(await node.getAttribute('data-y'))
    const r = Number(await node.getAttribute('data-r'))
    const label = await labelRect(node)
    return {
      left: Math.min(x - r, label.left),
      top: Math.min(y - r, label.top),
      right: Math.max(x + r, label.right),
      bottom: Math.max(y + r, label.bottom),
      x,
      y,
      r,
    }
  }
  
  async function labelRect(node: Locator): Promise<Rect> {
    return {
      left: Number(await node.getAttribute('data-label-left')),
      top: Number(await node.getAttribute('data-label-top')),
      right: Number(await node.getAttribute('data-label-right')),
      bottom: Number(await node.getAttribute('data-label-bottom')),
    }
  }
  
  async function nodeRects(page: Page) {
    const nodes = page.getByTestId('graph-nodes').locator('[data-node-id][data-x]')
    await expect(nodes.first()).toBeVisible()
    return nodes.evaluateAll((elements) =>
      elements.map((element) => {
        const x = Number(element.getAttribute('data-x'))
        const y = Number(element.getAttribute('data-y'))
        const r = Number(element.getAttribute('data-r'))
        const label = {
          left: Number(element.getAttribute('data-label-left')),
          top: Number(element.getAttribute('data-label-top')),
          right: Number(element.getAttribute('data-label-right')),
          bottom: Number(element.getAttribute('data-label-bottom')),
        }
        return {
          id: element.getAttribute('data-node-id') ?? '',
          circle: { left: x - r, top: y - r, right: x + r, bottom: y + r },
          label,
        }
      }),
    )
  }
  
  async function openNodeMenu(page: Page, id: string) {
    const avoid = await nodeAvoid(page, id)
    await page.mouse.click(avoid.x, avoid.y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    return { menu, avoid }
  }
  
  async function openSectionPicker(page: Page, section: string) {
    const card = page.getByTestId('link-section').filter({ has: page.locator('h3', { hasText: section }) })
    await card.getByTestId('add-link').click()
    return page.getByTestId('link-picker')
  }
  
  async function chooseSupplier(page: Page, supplier = NORTHMILL) {
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    const search = picker.getByTestId('link-search')
    const option = picker.getByRole('option').filter({ hasText: supplier.key }).first()
    await expect(async () => {
      await search.fill(supplier.key)
      await expect(option).toBeVisible()
    }).toPass({ timeout: 15_000 })
    await option.click()
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    return dialog
  }
  
  function overlaps(a: Box, b: Rect) {
    return a.x < b.right - 1 && a.x + a.width > b.left + 1 && a.y < b.bottom - 1 && a.y + a.height > b.top + 1
  }
  
  async function expectWideDialog(page: Page, dialog: Locator) {
    const box = await dialog.boundingBox()
    expect(box, 'dialog box').toBeTruthy()
    expect(box!.width, 'the create dialog uses a sensible width').toBeGreaterThanOrEqual(600)
    expect(box!.width).toBeLessThanOrEqual(640)
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    const ends = dialog.getByTestId('link-ends')
    expect(await ends.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    for (const name of ['Cancel', 'Save']) {
      const button = dialog.getByRole('button', { name, exact: true })
      await expect(button).toBeVisible()
      const buttonBox = await button.boundingBox()
      expect(buttonBox, `${name} box`).toBeTruthy()
      expect(buttonBox!.x).toBeGreaterThanOrEqual(box!.x)
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(box!.x + box!.width)
      expect(buttonBox!.y).toBeGreaterThanOrEqual(box!.y)
      expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(box!.y + box!.height)
    }
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(1440)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(900)
  }
  
  async function confirmAndCleanup(page: Page, dialog: Locator) {
    const created = page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/links') && response.request().method() === 'POST',
    )
    await dialog.getByTestId('link-create-confirm').click()
    const body = (await (await created).json()) as { id?: string }
    await expect(dialog).toHaveCount(0)
    expect(body.id, 'created link id').toBeTruthy()
    const removed = await page.request.delete(`/v1/catalogs/product/links/${body.id}`)
    expect(removed.ok()).toBe(true)
  }
  
  async function shot(page: Page, name: string) {
    if (!shots) return
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: join(shots, `${name}.png`) })
  }
  
  test('Detail and Graph create dialogs are wide enough to confirm without forcing', async ({ page }) => {
    test.setTimeout(240_000)
    await login(page)
  
    await openObjectDetail(page, PRODUCT)
    await openSectionPicker(page, 'Suppliers')
    const detailDialog = await chooseSupplier(page)
    await expectWideDialog(page, detailDialog)
    await shot(page, 'detail-dialog-wide')
    await confirmAndCleanup(page, detailDialog)
    // API delete does not run the app's query invalidation; reload so the graph picker
    // does not treat the removed supplier as still linked.
    await page.reload()
    await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  
    await openObjectGraph(page, PRODUCT)
    const { menu } = await openNodeMenu(page, PRODUCT.id)
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await expect(page.getByTestId('link-picker')).toBeVisible()
    const graphDialog = await chooseSupplier(page)
    await expectWideDialog(page, graphDialog)
    await shot(page, 'graph-dialog-wide')
    await confirmAndCleanup(page, graphDialog)
  })
  
  test('the Graph dialog stays centred over the viewport like Detail', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await openObjectGraph(page, PRODUCT)
  
    const avoid = await nodeAvoid(page, PRODUCT.id)
    expect(avoid.x, 'product node sits near the right edge').toBeGreaterThan(1100)
    const { menu } = await openNodeMenu(page, PRODUCT.id)
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    const dialog = await chooseSupplier(page)
  
    const box = await dialog.boundingBox()
    expect(box, 'dialog box').toBeTruthy()
    expect(Math.abs(box!.x + box!.width / 2 - 720)).toBeLessThanOrEqual(2)
    expect(Math.abs(box!.y + box!.height / 2 - 450)).toBeLessThanOrEqual(2)
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(1440)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(900)
    expect(overlaps(box!, avoid), 'centred dialog must not cover the clicked node').toBe(false)
    await shot(page, 'graph-dialog-centred')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })
  
  test('a focused node keeps focus through menu and picker and never scrolls the legend', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await openObjectGraph(page, ARTICLE)
  
    const node = await nodeMarker(page, PRODUCT.id)
    const legend = page.locator('.graph-legend')
    await expect(legend).toBeVisible()
    const legendScroll = () => legend.evaluate((element) => element.scrollLeft)
    expect(await legendScroll()).toBe(0)
    const chips = legend.locator('.legend-chip')
    const chipCount = await chips.count()
    expect(chipCount).toBeGreaterThan(1)
  
    await node.focus()
    await expect(node).toBeFocused()
    expect(await legendScroll(), 'focusing a node must not scroll the legend').toBe(0)
    for (let index = 0; index < chipCount; index += 1) await expect(chips.nth(index)).toBeVisible()
  
    for (const key of ['Control+Enter', 'Shift+F10', 'ContextMenu']) {
      await node.focus()
      await expect(node).toBeFocused()
      await page.keyboard.press(key)
      const menu = page.getByTestId('context-menu')
      await expect(menu).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(node, `Escape from the menu opened with ${key} returns focus to the node`).toBeFocused()
      expect(await legendScroll()).toBe(0)
    }
  
    await node.focus()
    await page.keyboard.press('Control+Enter')
    await expect(page.getByTestId('context-menu')).toBeVisible()
    await page.keyboard.press('Enter')
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    await expect(page.getByTestId('link-search')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
    await expect(node, 'Escape from the picker returns focus to the node').toBeFocused()
    expect(await legendScroll()).toBe(0)
    for (let index = 0; index < chipCount; index += 1) await expect(chips.nth(index)).toBeVisible()
  })
  
  test('a newly created link shows its relation label on a readable graph', async ({ page }) => {
    test.setTimeout(240_000)
    await login(page)
    await openObjectGraph(page, PRODUCT)
    const edges = page.getByTestId('graph-edges').locator('[data-edge-id]')
    const before = await edges.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-edge-id') ?? ''))
    await expect(edges.first()).toBeVisible()
  
    const { menu } = await openNodeMenu(page, PRODUCT.id)
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    const dialog = await chooseSupplier(page)
    const created = page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/links') && response.request().method() === 'POST',
    )
    await dialog.getByTestId('link-create-confirm').click()
    const body = (await (await created).json()) as { id?: string }
    await expect(dialog).toHaveCount(0)
    expect(body.id, 'created link id').toBeTruthy()
  
    await expect
      .poll(async () => edges.evaluateAll((elements) => elements.length), { timeout: 30_000 })
      .toBeGreaterThan(before.length)
    const after = await edges.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-edge-id') ?? ''))
    const newId = after.find((id) => !before.includes(id))
    expect(newId, 'new edge id').toBeTruthy()
    const edge = page.getByTestId('graph-edges').locator(`[data-edge-id="${newId}"]`)
    await expect(edge).toContainText('Supplier')
  
    const canvas = page.locator('canvas[data-testid=graph]')
    const zoom = Number(await canvas.getAttribute('data-zoom'))
    if (zoom < 0.6) {
      const canvasBox = await canvas.boundingBox()
      expect(canvasBox, 'canvas box').toBeTruthy()
      await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, canvasBox!.y + canvasBox!.height / 2)
      for (let index = 0; index < 10; index += 1) await page.mouse.wheel(0, -300)
      await expect.poll(async () => Number(await canvas.getAttribute('data-zoom'))).toBeGreaterThanOrEqual(0.6)
    }
  
    const marker = await nodeAvoid(page, PRODUCT.id)
    await page.mouse.move(marker.x, marker.y)
    await expect(edge, 'the relation label is drawn for the active endpoint').toHaveAttribute('data-shown', 'true', {
      timeout: 15_000,
    })
    const label = (await edge.innerText()).trim()
    expect(label).toMatch(/^[A-Z]/)
    await shot(page, 'edge-label-visible')
  
    const removed = await page.request.delete(`/v1/catalogs/product/links/${body.id}`)
    expect(removed.ok()).toBe(true)
  })
  
  test('the right-edge node menu hugs the node, clears its own label and stays inside the pane', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await openObjectGraph(page, ARTICLE)
  
    const stage = await page.getByTestId('graph-stage').boundingBox()
    expect(stage, 'graph stage box').toBeTruthy()
    const nodes = await nodeRects(page)
    expect(nodes.length).toBeGreaterThan(3)
    for (const node of nodes) {
      expect(node.label.left, `${node.id} label left inside the pane`).toBeGreaterThanOrEqual(stage!.x - 1)
      expect(node.label.right, `${node.id} label right inside the pane`).toBeLessThanOrEqual(stage!.x + stage!.width + 1)
      expect(node.label.top, `${node.id} label top inside the pane`).toBeGreaterThanOrEqual(stage!.y - 1)
      expect(node.label.bottom, `${node.id} label bottom inside the pane`).toBeLessThanOrEqual(stage!.y + stage!.height + 1)
    }
  
    const avoid = await nodeAvoid(page, PRODUCT.id)
    expect(avoid.x, 'product node sits near the right edge').toBeGreaterThan(1100)
    const productLabel = await labelRect(await nodeMarker(page, PRODUCT.id))
    expect(productLabel.right).toBeLessThanOrEqual(stage!.x + stage!.width + 1)
  
    const { menu } = await openNodeMenu(page, PRODUCT.id)
    const menuBox = await menu.boundingBox()
    expect(menuBox, 'menu box').toBeTruthy()
    // 128g tightened the hug to 16 px and accepts that a crowded pane may put
    // the menu over another caption. It must never cover its own node.
    const own = await nodeAvoid(page, PRODUCT.id)
    const dx = Math.max(menuBox!.x - own.right, own.left - (menuBox!.x + menuBox!.width), 0)
    const dy = Math.max(menuBox!.y - own.bottom, own.top - (menuBox!.y + menuBox!.height), 0)
    expect(Math.hypot(dx, dy), 'the menu hugs the right-edge node').toBeLessThanOrEqual(16)
    expect(
      overlaps(menuBox!, { left: own.left, top: own.top, right: own.right, bottom: own.bottom }),
      'the menu covers its own node',
    ).toBe(false)
    for (const node of nodes) {
      if (node.id !== `object:${PRODUCT.id}`) continue
      expect(overlaps(menuBox!, node.circle), `menu must not cover ${node.id} circle`).toBe(false)
      expect(overlaps(menuBox!, node.label), `menu must not cover ${node.id} label`).toBe(false)
    }
    expect(menuBox!.x).toBeGreaterThanOrEqual(0)
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(1440)
    expect(menuBox!.y).toBeGreaterThanOrEqual(0)
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(900)
    await shot(page, 'right-edge-menu-clear')
    await page.keyboard.press('Escape')
  })
}

{
  // Former e2e/row128e-picker-on-top.spec.ts
  const PRODUCT = { key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014' }
  const NORTHMILL = { key: 'SUP-NORTH', name: 'Northmill Foods' }
  const COAST = { key: 'SUP-COAST', name: 'Coastline Supply' }
  
  const VIEW = {
    tree: '018f2000-0000-7000-8000-000000000301',
    products: '018f2000-0000-7000-8000-000000000302',
    articles: '018f2000-0000-7000-8000-000000000310',
    detail: '018f2000-0000-7000-8000-000000000303',
    graph: '018f2000-0000-7000-8000-000000000304',
  }
  
  type Rect = { left: number; top: number; right: number; bottom: number }
  type Box = { x: number; y: number; width: number; height: number }
  type LayoutNode =
    | { type: 'tabs'; views: string[]; active: number }
    | { type: 'split'; dir: 'horizontal' | 'vertical'; ratios: number[]; children: LayoutNode[] }
  
  const tabs = (view: string): LayoutNode => ({ type: 'tabs', views: [view], active: 0 })
  const split = (dir: 'horizontal' | 'vertical', ratios: number[], children: LayoutNode[]): LayoutNode => ({
    type: 'split',
    dir,
    ratios,
    children,
  })
  
  /** Left tree, middle column with Products over Detail, wide Graph on the right. */
  const wideGraphLayout = split('horizontal', [0.14, 0.34, 0.52], [
    tabs(VIEW.tree),
    split('vertical', [0.52, 0.48], [tabs(VIEW.products), tabs(VIEW.detail)]),
    tabs(VIEW.graph),
  ])
  
  /** Five panes side by side; the Graph pane is about 200 px wide. */
  const smallGraphLayout = split('horizontal', [0.13, 0.2, 0.2, 0.33, 0.14], [
    tabs(VIEW.tree),
    tabs(VIEW.products),
    tabs(VIEW.articles),
    tabs(VIEW.detail),
    tabs(VIEW.graph),
  ])
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('dock')).toBeVisible()
  }
  
  async function applyLayout(page: Page, layout: LayoutNode) {
    const me = (await (await page.request.get('/v1/me')).json()) as { user_id?: string; id?: string }
    const userId = me.user_id ?? me.id ?? ''
    const listed = (await (await page.request.get('/v1/workspaces')).json()) as {
      workspaces: Array<{ id: string; name: string }>
    }
    const workspace = listed.workspaces.find((item) => item.name === 'Products')
    if (!workspace) throw new Error('missing Products workspace')
    // Paint this layout locally. A future timestamp beats any server copy and a
    // layout flush from the page we leave is suppressed, so the next load is
    // deterministic even when a previous test used another split.
    await page.evaluate(
      ({ user, id, name, next: node }) => {
        sessionStorage.setItem('braian.layout.suppressFlush', '1')
        localStorage.setItem(
          `braian.layout.${user}.default.${id}`,
          JSON.stringify({
            document: { id, title: name, layout: node, focus: node.type === 'tabs' ? node.views[0] : undefined },
            savedAt: Date.now() + 60_000,
          }),
        )
      },
      { user: userId, id: workspace.id, name: workspace.name, next: layout },
    )
    await page.reload()
    await page.evaluate(() => sessionStorage.removeItem('braian.layout.suppressFlush'))
    await expect(page.getByTestId('dock')).toBeVisible()
    await expect(paneWithTab(page, 'Products')).toBeVisible()
  }
  
  async function selectProduct(page: Page) {
    const pane = paneWithTab(page, 'Products')
    await pane.getByTestId('quick-filter').fill(PRODUCT.key)
    const row = pane.getByTestId('object-row').filter({ hasText: PRODUCT.key }).first()
    await expect(row).toBeVisible()
    await row.click()
    await expect(row).toHaveAttribute('aria-selected', 'true')
  }
  
  function graphCanvas(page: Page) {
    return page.locator('canvas[data-testid=graph]')
  }
  
  async function waitGraph(page: Page) {
    const canvas = graphCanvas(page)
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
    await expect.poll(async () => canvas.getAttribute('data-settling'), { timeout: 60_000 }).not.toBe('true')
  }
  
  function graphNode(page: Page, fullId: string) {
    return page.getByTestId('graph-nodes').locator(`[data-node-id="${fullId}"]`)
  }
  
  async function nodeMarker(page: Page, fullId: string) {
    const node = graphNode(page, fullId)
    await expect(node).toHaveCount(1)
    await expect(node).toHaveAttribute('data-x', /^-?\d+$/, { timeout: 30_000 })
    await expect(node).toHaveAttribute('data-y', /^-?\d+$/, { timeout: 30_000 })
    return {
      x: Number(await node.getAttribute('data-x')),
      y: Number(await node.getAttribute('data-y')),
      r: Number(await node.getAttribute('data-r')),
    }
  }
  
  async function detailAddLink(page: Page, section: string) {
    const detail = page.getByTestId('object-detail')
    await expect(detail).toBeVisible()
    const card = detail.getByTestId('link-section').filter({ has: page.locator('h3', { hasText: section }) })
    const button = card.getByTestId('add-link')
    await button.click()
    return button
  }
  
  async function pickerOption(page: Page, key: string) {
    const option = page.getByTestId('link-picker').getByRole('option').filter({ hasText: key }).first()
    await expect(option).toBeVisible()
    return option
  }
  
  async function clickCentre(page: Page, locator: Locator) {
    const box = await locator.boundingBox()
    expect(box, 'clickable box').toBeTruthy()
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  }
  
  async function typeSupplier(page: Page, key: string) {
    const search = page.getByTestId('link-search')
    await expect(search).toBeFocused()
    await search.pressSequentially(key, { delay: 20 })
    await expect(search).toHaveValue(key)
  }
  
  async function createAndCleanup(page: Page) {
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    const created = page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/links') && response.request().method() === 'POST',
    )
    await dialog.getByTestId('link-create-confirm').click()
    const body = (await (await created).json()) as { id?: string }
    await expect(dialog).toHaveCount(0)
    expect(body.id, 'created link id').toBeTruthy()
    const removed = await page.request.delete(`/v1/catalogs/product/links/${body.id}`)
    expect(removed.ok()).toBe(true)
    return body.id!
  }
  
  async function edgeRects(page: Page) {
    return page
      .getByTestId('graph-edges')
      .locator('[data-edge-id]')
      .evaluateAll((elements) =>
        elements
          .filter((element) => element.getAttribute('data-shown') === 'true' && element.hasAttribute('data-label-left'))
          .map((element) => ({
            id: element.getAttribute('data-edge-id') ?? '',
            left: Number(element.getAttribute('data-label-left')),
            top: Number(element.getAttribute('data-label-top')),
            right: Number(element.getAttribute('data-label-right')),
            bottom: Number(element.getAttribute('data-label-bottom')),
          })),
      )
  }
  
  async function nodeLabelRects(page: Page) {
    return page
      .getByTestId('graph-nodes')
      .locator('[data-node-id][data-label-shown="true"]')
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: element.getAttribute('data-node-id') ?? '',
          left: Number(element.getAttribute('data-label-left')),
          top: Number(element.getAttribute('data-label-top')),
          right: Number(element.getAttribute('data-label-right')),
          bottom: Number(element.getAttribute('data-label-bottom')),
        })),
      )
  }
  
  function overlaps(a: Rect, b: Box | Rect, slack = 2) {
    const bx = 'x' in b ? b.x : b.left
    const by = 'y' in b ? b.y : b.top
    const br = 'x' in b ? b.x + b.width : b.right
    const bb = 'y' in b ? b.y + b.height : b.bottom
    return a.left < br - slack && a.right > bx + slack && a.top < bb - slack && a.bottom > by + slack
  }
  
  function rectOverlaps(a: Rect, b: Rect, slack = 2) {
    return overlaps(a, b, slack)
  }
  
  function expectClearLabelSet(edges: Array<Rect & { id: string }>, nodes: Array<Rect & { id: string }>) {
    for (let index = 0; index < edges.length; index += 1) {
      for (let other = index + 1; other < edges.length; other += 1) {
        expect(
          rectOverlaps(edges[index]!, edges[other]!),
          `edge labels ${edges[index]!.id} and ${edges[other]!.id} overlap`,
        ).toBe(false)
      }
      for (const label of nodes) {
        expect(
          rectOverlaps(edges[index]!, label),
          `edge label ${edges[index]!.id} ${JSON.stringify(edges[index])} overlaps node label ${label.id} ${JSON.stringify(label)}`,
        ).toBe(false)
      }
    }
    for (let index = 0; index < nodes.length; index += 1) {
      for (let other = index + 1; other < nodes.length; other += 1) {
        expect(
          rectOverlaps(nodes[index]!, nodes[other]!),
          `node labels ${nodes[index]!.id} ${JSON.stringify(nodes[index])} and ${nodes[other]!.id} ${JSON.stringify(nodes[other])} overlap`,
        ).toBe(false)
      }
    }
  }
  
  async function nodePositions(page: Page) {
    return page
      .getByTestId('graph-nodes')
      .locator('[data-node-id][data-x]')
      .evaluateAll((elements) =>
        Object.fromEntries(
          elements.map((element) => [
            element.getAttribute('data-node-id') ?? '',
            {
              x: Number(element.getAttribute('data-x')),
              y: Number(element.getAttribute('data-y')),
            },
          ]),
        ) as Record<string, { x: number; y: number }>,
      )
  }
  
  test('the Detail picker is portalled above every pane and the mouse can type and choose in it', async ({ page }) => {
    test.setTimeout(240_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await selectProduct(page)
    await expect(page.locator('section.pane')).toHaveCount(4)
  
    const addLink = await detailAddLink(page, 'Suppliers')
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    expect(
      await picker.evaluate((element) => Boolean(element.closest('section.pane'))),
      'the picker must not live inside a pane',
    ).toBe(false)
    expect(await picker.evaluate((element) => element.parentElement?.tagName)).toBe('BODY')
  
    // Tab is trapped inside the picker. Esc closes and returns to the opener.
    await expect(page.getByTestId('link-search')).toBeFocused()
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="link-picker"]')))).toBe(true)
    await page.keyboard.press('Shift+Tab')
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="link-picker"]')))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
    await expect(addLink).toBeFocused()
  
    // Overlay click closes it too.
    await addLink.click()
    await expect(picker).toBeVisible()
    await page.mouse.click(8, 8)
    await expect(picker).toHaveCount(0)
  
    // Reopen and type with the keyboard: the table filter behind must not steal it.
    await addLink.click()
    await expect(picker).toBeVisible()
    const quickFilter = paneWithTab(page, 'Products').getByTestId('quick-filter')
    const filterBefore = await quickFilter.inputValue()
    await typeSupplier(page, NORTHMILL.key)
    await expect(quickFilter).toHaveValue(filterBefore)
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('link-search')
  
    const option = await pickerOption(page, NORTHMILL.key)
    const optionBox = await option.boundingBox()
    expect(optionBox, 'option box').toBeTruthy()
    const hit = await page.evaluate(
      ({ x, y }) => {
        const element = document.elementFromPoint(x, y)
        return {
          inPicker: Boolean(element?.closest('[data-testid="link-picker"]')),
          tag: element?.tagName ?? '',
        }
      },
      { x: optionBox!.x + optionBox!.width / 2, y: optionBox!.y + optionBox!.height / 2 },
    )
    expect(hit.inPicker, `elementFromPoint hit ${hit.tag}, not the picker`).toBe(true)
  
    await clickCentre(page, option)
    await createAndCleanup(page)
  
    // The Graph node menu opens the same portalled picker in the same multi-pane workspace.
    await waitGraph(page)
    const node = graphNode(page, `object:${PRODUCT.id}`)
    await node.focus()
    await expect(node).toBeFocused()
    await page.keyboard.press('Shift+F10')
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await expect(picker).toBeVisible()
    expect(await picker.evaluate((element) => element.parentElement?.tagName)).toBe('BODY')
    await typeSupplier(page, COAST.key)
    await clickCentre(page, await pickerOption(page, COAST.key))
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(node).toBeFocused()
  })
  
  test('edge labels are visible at rest, never stack, and existing nodes stay put while a new node joins', async ({ page }) => {
    test.setTimeout(240_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await selectProduct(page)
    await waitGraph(page)
    await page.mouse.move(4, 4)
  
    // Labels at rest, without a hover move over the canvas.
    await expect
      .poll(async () => (await edgeRects(page)).length, { timeout: 20_000 })
      .toBeGreaterThan(0)
    const restingEdges = await edgeRects(page)
    const restingNodes = await nodeLabelRects(page)
    expectClearLabelSet(restingEdges, restingNodes)
  
    const beforePositions = await nodePositions(page)
    const beforeIds = Object.keys(beforePositions)
    const beforeEdges = await page.getByTestId('graph-edges').locator('[data-edge-id]').count()
  
    // Add one link from the Graph menu. The new node lands beside its neighbour;
    // every existing node keeps its exact screen position.
    const node = graphNode(page, `object:${PRODUCT.id}`)
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await typeSupplier(page, COAST.key)
    await clickCentre(page, await pickerOption(page, COAST.key))
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    const created = page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/links') && response.request().method() === 'POST',
    )
    await dialog.getByTestId('link-create-confirm').click()
    const link = (await (await created).json()) as { id?: string }
    await expect(dialog).toHaveCount(0)
  
    await expect
      .poll(async () => page.getByTestId('graph-edges').locator('[data-edge-id]').count(), { timeout: 30_000 })
      .toBeGreaterThan(beforeEdges)
    await waitGraph(page)
  
    const afterPositions = await nodePositions(page)
    for (const id of beforeIds) {
      if (!afterPositions[id]) continue
      expect(Math.abs(afterPositions[id]!.x - beforePositions[id]!.x), `${id} x moved`).toBeLessThanOrEqual(2)
      expect(Math.abs(afterPositions[id]!.y - beforePositions[id]!.y), `${id} y moved`).toBeLessThanOrEqual(2)
    }
    const addedIds = Object.keys(afterPositions).filter((id) => !beforeIds.includes(id))
    expect(addedIds.length, 'the new supplier node').toBeGreaterThan(0)
    const productAfter = afterPositions[`object:${PRODUCT.id}`]!
    const nearest = Math.min(
      ...addedIds.map((id) => Math.hypot(afterPositions[id]!.x - productAfter.x, afterPositions[id]!.y - productAfter.y)),
    )
    expect(nearest, 'the new node is placed near its neighbour').toBeLessThan(320)
  
    const movedLabelSet = await edgeRects(page)
    expectClearLabelSet(movedLabelSet, await nodeLabelRects(page))
  
    // Dragging a node keeps its edge label attached and leaves no stale plate.
    const shown = page.getByTestId('graph-edges').locator('[data-edge-id][data-shown="true"][data-label-left]')
    const candidates = await shown.evaluateAll((elements) =>
      elements.map((element) => ({
        id: element.getAttribute('data-edge-id') ?? '',
        source: element.getAttribute('data-source') ?? '',
        target: element.getAttribute('data-target') ?? '',
        left: Number(element.getAttribute('data-label-left')),
        top: Number(element.getAttribute('data-label-top')),
        right: Number(element.getAttribute('data-label-right')),
        bottom: Number(element.getAttribute('data-label-bottom')),
      })),
    )
    const attached = candidates.find(
      (edge) => edge.source === `object:${PRODUCT.id}` || edge.target === `object:${PRODUCT.id}`,
    )
    expect(attached, 'an edge label attached to the dragged node').toBeTruthy()
    const productMarker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.move(productMarker.x, productMarker.y)
    await page.mouse.down()
    await page.mouse.move(productMarker.x + 70, productMarker.y - 40, { steps: 12 })
    await page.mouse.up()
    await waitGraph(page)
    await expect
      .poll(async () => {
        const edge = page.getByTestId('graph-edges').locator(`[data-edge-id="${attached!.id}"]`)
        return (await edge.getAttribute('data-shown')) === 'true' && (await edge.getAttribute('data-label-left')) != null
      }, { timeout: 20_000 })
      .toBe(true)
    const movedEdge = page.getByTestId('graph-edges').locator(`[data-edge-id="${attached!.id}"]`)
    const movedLeft = Number(await movedEdge.getAttribute('data-label-left'))
    const movedTop = Number(await movedEdge.getAttribute('data-label-top'))
    expect(
      Math.hypot(movedLeft - attached!.left, movedTop - attached!.top),
      'the label follows its edge when the node moves',
    ).toBeGreaterThan(8)
    expectClearLabelSet(await edgeRects(page), await nodeLabelRects(page))
  
    const removed = await page.request.delete(`/v1/catalogs/product/links/${link.id}`)
    expect(removed.ok()).toBe(true)
  })
  
  test('the keyboard and right-click menus hug the node and stay inside a small Graph pane', async ({ page }) => {
    test.setTimeout(240_000)
    await login(page)
    await applyLayout(page, smallGraphLayout)
    await selectProduct(page)
    await waitGraph(page)
    await page.mouse.move(4, 4)
    await expect(page.locator('section.pane')).toHaveCount(5)
  
    const stage = await page.getByTestId('graph-stage').boundingBox()
    expect(stage, 'graph stage box').toBeTruthy()
    expect(stage!.width, 'the Graph pane is genuinely small').toBeLessThan(260)
  
    const node = graphNode(page, `object:${PRODUCT.id}`)
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    const label = {
      left: Number(await node.getAttribute('data-label-left')),
      top: Number(await node.getAttribute('data-label-top')),
      right: Number(await node.getAttribute('data-label-right')),
      bottom: Number(await node.getAttribute('data-label-bottom')),
    }
    const nodeBox = {
      left: Math.min(marker.x - marker.r, label.left),
      top: Math.min(marker.y - marker.r, label.top),
      right: Math.max(marker.x + marker.r, label.right),
      bottom: Math.max(marker.y + marker.r, label.bottom),
    }
  
    const assertMenu = async (menu: Locator) => {
      const box = await menu.boundingBox()
      expect(box, 'menu box').toBeTruthy()
      expect(box!.x, 'menu stays inside the small pane').toBeGreaterThanOrEqual(stage!.x - 1)
      expect(box!.x + box!.width).toBeLessThanOrEqual(stage!.x + stage!.width + 1)
      expect(box!.y).toBeGreaterThanOrEqual(stage!.y - 1)
      expect(box!.y + box!.height).toBeLessThanOrEqual(stage!.y + stage!.height + 1)
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(1440)
      expect(box!.y).toBeGreaterThanOrEqual(0)
      expect(box!.y + box!.height).toBeLessThanOrEqual(900)
      const gapX = Math.max(box!.x - nodeBox.right, nodeBox.left - (box!.x + box!.width), 0)
      const gapY = Math.max(box!.y - nodeBox.bottom, nodeBox.top - (box!.y + box!.height), 0)
      // 128g tightened the hug from 96 px to 16 px. In a crowded small pane the
      // menu may cover another caption; it must never cover its own node.
      expect(Math.hypot(gapX, gapY), 'the menu opens next to the node').toBeLessThanOrEqual(16)
      expect(overlaps(nodeBox, box!), 'the menu covers its own node').toBe(false)
    }
  
    await node.focus()
    await expect(node).toBeFocused()
    await page.keyboard.press('Shift+F10')
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    await assertMenu(menu)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(node).toBeFocused()
  
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    await expect(menu).toBeVisible()
    await assertMenu(menu)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  
    expectClearLabelSet(await edgeRects(page), await nodeLabelRects(page))
  })
}
