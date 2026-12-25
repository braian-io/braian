// Graph keyboard navigation and the full-size toolbar.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { openSignedIn } from './session'
import { mainTable, openDemoWorkspace, paneWithTab, setTheme } from './ui'

{
  // Former e2e/graph.spec.ts
  const shots = '/opt/cursor/artifacts/graph'
  
  async function login(page: Page) {
    await page.addInitScript(() => {
      localStorage.setItem('braian.theme', JSON.stringify('dark'))
    })
    await openSignedIn(page)
    await expect(mainTable(page)).toBeVisible()
  }
  
  async function openArticles(page: Page) {
    const tab = page.locator('nav.tabs').getByRole('button', { name: /^Items/ })
    await tab.click()
    await expect(tab).toHaveClass(/active/)
    await expect(page.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Articles' })).toBeVisible({
      timeout: 30_000,
    })
  }
  
  function articlesPane(page: Page) {
    return page.locator('section.pane').filter({
      has: page.locator('.pane-tab[data-view-type="object_table"]', { hasText: 'Articles' }),
    })
  }
  
  async function openCheddar(page: Page) {
    await openArticles(page)
    const articles = articlesPane(page)
    await articles.getByTestId('quick-filter').fill('ART-CHED-200')
    const row = articles.getByTestId('object-row').filter({ hasText: 'ART-CHED-200' }).first()
    await expect(row).toBeVisible()
    const objectId = (await row.getAttribute('id'))?.replace(/^object-row-/, '') ?? ''
    expect(objectId, 'article row id').not.toBe('')
    const stored = await page.request.get(`/v1/objects/${objectId}`)
    expect(stored.ok()).toBeTruthy()
    const body = (await stored.json()) as { values?: { storage?: string; name?: { en?: string } } }
    expect(body.values?.storage, JSON.stringify(body.values)).toBe('chilled')
    expect(body.values?.name?.en).toBe('Mature cheddar 200 g')
    await row.click()
    await page.locator('.pane-tab', { hasText: 'Graph' }).first().click()
    await expect(page.locator('canvas[data-testid=graph]')).toBeVisible()
    await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'true')
    await expect(page.getByTestId('graph-inspector')).toContainText('Mature cheddar 200 g')
    return objectId
  }
  
  test('force-directed graph', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    const objectId = await openCheddar(page)
  
    for (const kind of ['type-article', 'group', 'structure']) {
      await expect(page.getByTestId(`legend-${kind}`)).toBeVisible()
      await expect(page.getByTestId(`legend-${kind}`)).toHaveAttribute('aria-pressed', 'true')
    }
    await expect(page.getByTestId('legend-value')).toBeVisible()
    await expect(page.getByTestId('legend-value')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('graph-toggle-values')).toHaveAttribute('aria-pressed', 'false')
    await page.getByTestId('graph-toggle-values').click()
    await expect(page.getByTestId('legend-value')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('legend-class')).toHaveCount(0)
    const provenance = page.getByTestId('attribute-provenance')
    await expect(provenance).toContainText('Number')
    await expect(provenance).toContainText('Storage')
    await expect(provenance).not.toContainText('Colour')
    await expect(provenance).not.toContainText('Nummer')
    await expect(provenance).not.toContainText('namn')
    await expect(provenance).not.toContainText('friluft')
  
    await page.getByRole('button', { name: 'Open full size' }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await expect.poll(async () => (await page.locator('canvas[data-testid=graph]').boundingBox())?.width ?? 0).toBeGreaterThan(800)
  
    if (process.env.BRAIAN_GRAPH_SHOTS) {
      mkdirSync(shots, { recursive: true })
      await page.screenshot({ path: `${shots}/dark.png` })
    }
  
    const nodes = page.getByTestId('graph-nodes')
    const storage = nodes.locator(`[data-node-id="value:${objectId}:storage"]`)
    await expect(storage).toHaveAttribute('data-x', /-?\d+/)
    await storage.dispatchEvent('click')
    await expect(page.getByTestId('graph-inspector')).toContainText('Storage')
    await expect(page.getByTestId('graph-inspector')).toContainText('Chilled')
    if (process.env.BRAIAN_GRAPH_SHOTS) await page.screenshot({ path: `${shots}/selected.png` })
  
    const x = Number(await storage.getAttribute('data-x'))
    const y = Number(await storage.getAttribute('data-y'))
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 70, y + 28, { steps: 10 })
    await page.mouse.up()
    await expect(page.getByTestId('graph-unpin')).toBeVisible()
    await page.getByTestId('graph-unpin').click()
    await expect(page.getByTestId('graph-unpin')).toHaveCount(0)
  
    await page.getByTestId('legend-value').click()
    await expect(page.getByTestId('legend-value')).toHaveAttribute('aria-pressed', 'false')
    await expect(nodes.getByRole('button', { name: 'Storage', exact: true })).toHaveCount(0)
    await page.getByTestId('legend-value').click()
    await expect(page.getByTestId('graph-inspector')).toContainText('Storage')
  
    const before = await nodes.locator('button').count()
    const product = nodes.getByRole('button', { name: 'Mature cheddar', exact: true })
    await expect(product).toHaveCount(1)
    await product.dispatchEvent('dblclick')
    await expect.poll(async () => nodes.locator('button').count()).toBeGreaterThan(before)
    await expect(nodes.getByRole('button', { name: 'Ingredients', exact: true })).toHaveCount(1)
    await expect(nodes.getByRole('button', { name: 'Nutri-Score', exact: true })).toHaveCount(1)
    await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'true', { timeout: 15_000 })
    if (process.env.BRAIAN_GRAPH_SHOTS) await page.screenshot({ path: `${shots}/expanded.png` })
  
    const recipe = nodes.getByRole('button', { name: 'Mature cheddar', exact: true })
    await recipe.dispatchEvent('click')
    await expect(page.getByTestId('graph-inspector')).toContainText('Mature cheddar')
    await expect(page.getByTestId('graph-inspector')).toContainText('PROD-CHEDDAR')
    if (process.env.BRAIAN_GRAPH_SHOTS) await page.screenshot({ path: `${shots}/selected.png` })
  
    await page.getByTestId('graph-fit').click()
    await page.getByTestId('graph-relayout').click()
    await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'false')
    await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'true')
  
    await page.getByRole('button', { name: 'Close full size' }).click()
    await setTheme(page, 'light')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.getByRole('button', { name: 'Open full size' }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    if (process.env.BRAIAN_GRAPH_SHOTS) await page.screenshot({ path: `${shots}/light.png` })
    await page.getByRole('button', { name: 'Close full size' }).click()
    await setTheme(page, 'dark')
    const filters = page.getByTestId('quick-filter')
    for (let index = 0; index < (await filters.count()); index += 1) await filters.nth(index).fill('')
    await page.locator('[data-view-type="object_detail"]').first().click()
  })
  
  type ModelDef = {
    id?: string
    key?: string
    kind?: string
    labels?: Record<string, string>
    singular?: Record<string, string>
    attributes?: unknown[]
    link?: {
      from_types?: unknown[]
      to_types?: unknown[]
      from_cardinality?: string
      to_cardinality?: string
    }
  }
  
  type ModelDefs = { types?: ModelDef[]; attributes?: ModelDef[] }
  
  function modelLabel(item: ModelDef | undefined) {
    return item?.labels?.en || item?.singular?.en || String(item?.key ?? '')
  }
  
  function cardinalityMark(value: string | undefined) {
    return value === 'one' ? '1' : 'n'
  }
  
  test('model graph tab shows types, counts and link labels', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
  
    const definitions = (await (await page.request.get('/v1/catalogs/product/definitions')).json()) as ModelDefs
    const types = definitions.types ?? []
    const attributes = definitions.attributes ?? []
    const byToken = new Map<string, ModelDef>()
    for (const type of types) {
      if (type.id) byToken.set(String(type.id), type)
      if (type.key) byToken.set(String(type.key), type)
    }
    const objectTypes = types.filter((type) => type.kind !== 'link' && type.key)
    const chosen = objectTypes.find((type) => (type.attributes?.length ?? 0) > 0) ?? objectTypes[0]
    expect(chosen, 'object type in definitions').toBeTruthy()
  
    const attrKey = new Map(attributes.map((attribute) => [String(attribute.id ?? ''), String(attribute.key ?? '')]))
    const expectedAttributes = (chosen?.attributes ?? [])
      .map((token) => attrKey.get(String(token)) ?? String(token))
      .filter(Boolean)
    expect(expectedAttributes.length, 'chosen type attributes').toBeGreaterThan(0)
  
    const link = types.find((type) => {
      const spec = type.link
      if (type.kind !== 'link' || !spec) return false
      const from = (spec.from_types ?? []).map((token) => byToken.get(String(token))).find(Boolean)
      const to = (spec.to_types ?? []).map((token) => byToken.get(String(token))).find(Boolean)
      return Boolean(from && to && from.kind !== 'link' && to.kind !== 'link')
    })
    expect(link, 'link type in definitions').toBeTruthy()
    const expectedEdge = `${modelLabel(link)} ${cardinalityMark(link?.link?.from_cardinality)}–${cardinalityMark(link?.link?.to_cardinality)}`
  
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const graphTab = page.locator('.pane-tab', { hasText: 'Model graph' }).first()
    await expect(graphTab).toBeVisible({ timeout: 60_000 })
    await graphTab.click()
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
  
    const nodes = page.getByTestId('graph-nodes')
    await expect(nodes.locator('[data-node-id^="type:"]')).not.toHaveCount(0)
    const chosenNode = nodes.locator(`[data-node-id="type:${chosen?.key ?? ''}"]`)
    await expect(chosenNode).toHaveAttribute('data-subtitle', /^\d+$/)
    await expect(page.getByTestId('graph-edges')).toContainText(expectedEdge)
  
    await chosenNode.dispatchEvent('click')
    const attributeTab = page.locator('.pane-tab', { hasText: 'Type attributes' }).first()
    await attributeTab.click()
    const table = page.getByTestId('attribute-table')
    await expect(table).toBeVisible()
    await expect(table.locator(`[data-attr="${expectedAttributes[0]}"]`).first()).toBeVisible()
  })
}

{
  // Former e2e/row223-graph-keyboard.spec.ts
  const PRODUCT = { key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014', title: 'Products' }
  const ARTICLE = { key: 'ART-CHOC-100', id: '018f1000-0000-7000-8000-000000000025', title: 'Articles' }
  const LINK = '018f3100-0000-7000-8000-00000000000a'
  
  const VIEW = {
    tree: '018f2000-0000-7000-8000-000000000301',
    products: '018f2000-0000-7000-8000-000000000302',
    articles: '018f2000-0000-7000-8000-000000000310',
    detail: '018f2000-0000-7000-8000-000000000303',
    graph: '018f2000-0000-7000-8000-000000000304',
  }
  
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
  
  const wideGraphLayout = split('horizontal', [0.14, 0.34, 0.52], [
    tabs(VIEW.tree),
    split('vertical', [0.52, 0.48], [tabs(VIEW.products), tabs(VIEW.detail)]),
    tabs(VIEW.graph),
  ])
  
  const narrowGraphLayout = split('horizontal', [0.18, 0.64, 0.18], [
    tabs(VIEW.tree),
    tabs(VIEW.products),
    tabs(VIEW.graph),
  ])
  
  type Point = { id: string; x: number; y: number }
  
  function spatialNeighbor(nodes: Point[], current: string, direction: 'up' | 'down' | 'left' | 'right') {
    const self = nodes.find((node) => node.id === current)
    if (!self) return current
    const cone: Array<{ id: string; dist: number }> = []
    const half: Array<{ id: string; dist: number }> = []
    for (const node of nodes) {
      if (node.id === self.id) continue
      const dx = node.x - self.x
      const dy = node.y - self.y
      const forward = direction === 'right' ? dx : direction === 'left' ? -dx : direction === 'down' ? dy : -dy
      const lateral = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx)
      if (forward <= 0.5) continue
      const step = { id: node.id, dist: Math.hypot(dx, dy) }
      half.push(step)
      if (forward >= lateral) cone.push(step)
    }
    const pool = cone.length > 0 ? cone : half
    pool.sort((left, right) => left.dist - right.dist || left.id.localeCompare(right.id))
    return pool[0]?.id ?? self.id
  }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('dock')).toBeVisible()
  }
  
  async function applyLayout(page: Page, layout: LayoutNode, workspaceName: string) {
    const me = (await (await page.request.get('/v1/me')).json()) as { user_id?: string; id?: string }
    const userId = me.user_id ?? me.id ?? ''
    const listed = (await (await page.request.get('/v1/workspaces')).json()) as {
      workspaces: Array<{ id: string; name: string }>
    }
    const workspace = listed.workspaces.find((item) => item.name === workspaceName)
    if (!workspace) throw new Error(`missing ${workspaceName} workspace`)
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
    if (workspaceName !== 'Products') {
      await page.locator('nav.tabs').getByRole('button', { name: new RegExp(`^${workspaceName}`) }).click()
      await expect(page.getByTestId('dock')).toBeVisible()
    }
  }
  
  async function openGraph(page: Page, title: string, key: string) {
    await openDemoWorkspace(page, title)
    const pane = paneWithTab(page, title)
    await pane.getByTestId('quick-filter').fill(key)
    const row = pane.getByTestId('object-row').filter({ hasText: key }).first()
    await expect(row).toBeVisible()
    await row.click()
    if ((await page.locator('canvas[data-testid=graph]').count()) === 0) {
      const graphTab = page.locator('.pane-tab', { hasText: 'Graph' }).first()
      if ((await graphTab.count()) > 0) await graphTab.click()
    }
    const canvas = page.locator('canvas[data-testid=graph]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
    await expect.poll(async () => canvas.getAttribute('data-settling'), { timeout: 60_000 }).not.toBe('true')
  }
  
  async function nodePoints(page: Page): Promise<Point[]> {
    return page.getByTestId('graph-nodes').locator('button').evaluateAll((buttons) =>
      buttons.map((button) => ({
        id: button.getAttribute('data-node-id') ?? '',
        x: Number(button.getAttribute('data-x')),
        y: Number(button.getAttribute('data-y')),
      })),
    )
  }
  
  test('tab lands on the hub, arrows follow the nearest node, and the ring is high contrast', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await applyLayout(page, wideGraphLayout, 'Products')
    await openGraph(page, PRODUCT.title, PRODUCT.key)
    await page.getByTestId('legend-value').click()
    await expect(page.getByTestId('legend-value')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('graph-fit').click()
    await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
    const hub = `object:${PRODUCT.id}`
  
    await page.locator('canvas[data-testid=graph]').focus()
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('graph')
  
    await page.getByTestId('graph-fit').focus()
    const stops: string[] = []
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press('Tab')
      const stop = await page.evaluate(() => document.activeElement?.getAttribute('data-node-id') ?? document.activeElement?.getAttribute('data-testid') ?? '')
      stops.push(stop)
      if (stop.startsWith('object:') || stop.startsWith('value:')) break
    }
    expect(stops.at(-1)).toBe(hub)
    expect(stops.filter((stop) => stop.startsWith('object:') || stop.startsWith('value:'))).toEqual([hub])
  
    const points = await nodePoints(page)
    let moved = ''
    for (const direction of ['right', 'down', 'left', 'up'] as const) {
      const next = spatialNeighbor(points, hub, direction)
      if (next === hub) continue
      const key = direction === 'right' ? 'ArrowRight' : direction === 'down' ? 'ArrowDown' : direction === 'left' ? 'ArrowLeft' : 'ArrowUp'
      await page.keyboard.press(key)
      moved = next
      break
    }
    expect(moved, 'an arrow has a neighbour').not.toBe('')
    await expect(page.locator('[data-testid="graph-nodes"] [data-selected="true"]')).toHaveAttribute('data-node-id', moved)
    await expect(page.getByTestId('graph-nodes').locator(`[data-node-id="${moved}"]`)).toBeFocused()
  
    await page.getByTestId('graph-nodes').locator(`[data-node-id="${hub}"]`).focus()
    const ring = page.getByTestId('graph-focus-ring')
    await expect(ring).toBeVisible()
    const colors = await ring.evaluate((element) => {
      const style = getComputedStyle(element)
      return { border: style.borderTopColor, text: getComputedStyle(document.body).color, shadow: style.boxShadow }
    })
    expect(colors.border).toBe(colors.text)
    expect(colors.shadow).not.toBe('none')
  
    const zoom = page.getByTestId('graph-zoom')
    await expect(zoom).toBeVisible()
    const fitted = Number((await zoom.innerText()).replace('%', ''))
    expect(fitted).toBeGreaterThan(0)
    const box = (await page.locator('canvas[data-testid=graph]').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let index = 0; index < 4; index += 1) await page.mouse.wheel(0, 300)
    await expect.poll(async () => Number((await zoom.innerText()).replace('%', ''))).not.toBe(fitted)
    await zoom.click()
    await expect.poll(async () => Number((await zoom.innerText()).replace('%', ''))).toBe(fitted)
  
    const card = (await page.locator('.graph-inspector').boundingBox())!
    await expect(page.getByTestId('legend-value')).toHaveAttribute('aria-pressed', 'true')
    const values = await page.getByTestId('graph-nodes').locator('[data-node-id^="value:"]').evaluateAll((buttons) =>
      buttons.map((button) => ({
        id: button.getAttribute('data-node-id') ?? '',
        x: Number(button.getAttribute('data-x')),
        y: Number(button.getAttribute('data-y')),
        r: Number(button.getAttribute('data-r')),
      })),
    )
    expect(values.length).toBeGreaterThan(0)
    for (const node of values) {
      const nearestX = Math.min(Math.max(node.x, card.x), card.x + card.width)
      const nearestY = Math.min(Math.max(node.y, card.y), card.y + card.height)
      expect(Math.hypot(node.x - nearestX, node.y - nearestY), node.id).toBeGreaterThanOrEqual(node.r - 1)
    }
  })
  
  test('a narrow pane wraps the legend and truncates long captions', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await applyLayout(page, narrowGraphLayout, 'Products')
    await openGraph(page, PRODUCT.title, PRODUCT.key)
  
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    expect(stage.width).toBeGreaterThan(180)
    expect(stage.width).toBeLessThan(320)
    const chips = await page.locator('.graph-legend .legend-chip').all()
    expect(chips.length).toBeGreaterThan(1)
    for (const chip of chips) {
      const box = (await chip.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(stage.x - 1)
      expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width + 1)
      expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height + 1)
    }
  
    const truncated = page.getByTestId('graph-nodes').locator('[data-label-truncated="true"]')
    await expect(truncated.first()).toBeVisible()
    const title = await truncated.first().getAttribute('title')
    const caption = (await truncated.first().innerText()).trim()
    expect(title).toBe(caption)
    expect(caption.length).toBeGreaterThan(0)
  })
  
  test('remove link is on the peer menu, the keyboard and Ctrl+K, and confirm focuses Cancel', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await openGraph(page, ARTICLE.title, ARTICLE.key)
    const peer = page.getByTestId('graph-nodes').locator(`[data-node-id="object:${PRODUCT.id}"]`)
    const edge = page.locator(`[data-link-id="${LINK}"]`)
    await expect(edge).toHaveCount(1)
  
    const openConfirm = async () => {
      await expect(page.getByTestId('link-confirm')).toBeVisible()
      await expect(page.getByTestId('link-confirm').getByRole('button', { name: 'Cancel' })).toBeFocused()
    }
    const dismiss = async () => {
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('link-confirm')).toHaveCount(0)
      await expect(edge).toHaveCount(1)
    }
  
    await peer.focus()
    await page.keyboard.press('Delete')
    await openConfirm()
    await dismiss()
  
    await peer.focus()
    await page.keyboard.press('Shift+F10')
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Remove link', exact: true }).click()
    await openConfirm()
    await dismiss()
  
    const selected = {
      x: Number(await peer.getAttribute('data-x')),
      y: Number(await peer.getAttribute('data-y')),
    }
    await page.mouse.click(selected.x, selected.y)
    await peer.focus()
    await page.keyboard.press('Control+k')
    const palette = page.getByTestId('command-palette')
    await expect(palette).toBeVisible()
    await page.getByTestId('palette-input').fill('Remove link')
    await palette.locator('[data-value="link:remove"]').click()
    await openConfirm()
    await dismiss()
  
    const marker = {
      x: Number(await peer.getAttribute('data-x')),
      y: Number(await peer.getAttribute('data-y')),
    }
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Remove link', exact: true }).click()
    await openConfirm()
    await page.getByTestId('link-confirm-remove').click()
    await expect(page.getByTestId('link-confirm')).toHaveCount(0)
    await expect(edge).toHaveCount(0)
  
    const restored = await page.request.post('/v1/catalogs/product/links', {
      data: { type: 'product_articles', from_id: PRODUCT.id, to_id: ARTICLE.id },
    })
    expect(restored.ok(), await restored.text()).toBeTruthy()
  })
  
  test('the picker says already linked when the only match is excluded', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    await openGraph(page, ARTICLE.title, ARTICLE.key)
    const hub = page.getByTestId('graph-nodes').locator(`[data-node-id="object:${ARTICLE.id}"]`)
    const marker = {
      x: Number(await hub.getAttribute('data-x')),
      y: Number(await hub.getAttribute('data-y')),
    }
    await expect(hub).toHaveAttribute('data-x', /^-?\d+$/)
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Link Product…', exact: true }).click()
    await page.getByTestId('link-search').fill('PROD-CHOC')
    await expect(page.getByTestId('link-picker-empty')).toHaveText('Already linked.')
  })
  
  test('a newly linked node does not overlap the discs already on the graph', async ({ page }) => {
    test.setTimeout(180_000)
    await login(page)
    const sides = (await (await page.request.get(`/v1/catalogs/product/links?object=${PRODUCT.id}`)).json()) as Array<{
      links?: Array<{ peer_id?: string }>
    }>
    const linked = new Set((sides ?? []).flatMap((side) => (side.links ?? []).map((link) => String(link.peer_id ?? ''))))
    const searched = (await (await page.request.get('/v1/catalogs/supplier/search?q=*&filter=type_key:=supplier&per_page=20')).json()) as {
      hits?: Array<{ document?: { id?: string } }>
    }
    const supplierId = (searched.hits ?? [])
      .map((hit) => String(hit.document?.id ?? ''))
      .find((id) => id && !linked.has(id))
    expect(supplierId, 'an unlinked supplier').toBeTruthy()
    let created = ''
    const peerId = supplierId ?? ''
    try {
      const response = await page.request.post('/v1/catalogs/product/links', {
        data: { type: 'product_suppliers', from_id: PRODUCT.id, to_id: peerId },
      })
      const raw = await response.text()
      expect(response.ok(), raw).toBeTruthy()
      created = String((JSON.parse(raw) as { id?: string }).id ?? '')
      expect(created, 'a new supplier link').not.toBe('')
      await openGraph(page, PRODUCT.title, PRODUCT.key)
      const discs = await page.getByTestId('graph-nodes').locator('button').evaluateAll((buttons) =>
        buttons.map((button) => ({
          id: button.getAttribute('data-node-id') ?? '',
          x: Number(button.getAttribute('data-x')),
          y: Number(button.getAttribute('data-y')),
          r: Number(button.getAttribute('data-r')),
        })),
      )
      const added = discs.find((disc) => disc.id === `object:${peerId}`)
      expect(added, 'the new article is drawn').toBeTruthy()
      for (const disc of discs) {
        if (disc.id === added!.id) continue
        const gap = Math.hypot(disc.x - added!.x, disc.y - added!.y)
        expect(gap, `${added!.id} overlaps ${disc.id}`).toBeGreaterThanOrEqual(disc.r + added!.r - 1)
      }
    } finally {
      if (created) {
        const removed = await page.request.delete(`/v1/catalogs/product/links/${created}`)
        expect(removed.ok()).toBeTruthy()
      }
    }
  })
}

{
  // Former e2e/row251-220-graph-full-toolbar.spec.ts
  async function login(page: Page) {
    await page.addInitScript(() => {
      localStorage.setItem('braian.theme', JSON.stringify('dark'))
    })
    await openSignedIn(page)
    await expect(mainTable(page)).toBeVisible()
  }
  
  async function headerBottom(page: Page) {
    const header = page.locator('header.app-bar')
    await expect(header).toBeVisible()
    const box = await header.boundingBox()
    expect(box, 'app header box').toBeTruthy()
    return box!.y + box!.height
  }
  
  async function expectChromeTopSynced(page: Page) {
    const header = page.locator('header.app-bar')
    const box = await header.boundingBox()
    expect(box, 'app header box').toBeTruthy()
    const cssTop = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--app-chrome-top').trim())
    expect(cssTop, '--app-chrome-top is set').not.toBe('')
    expect(parseFloat(cssTop), '--app-chrome-top matches the measured header').toBeCloseTo(box!.height, 0)
  }
  
  async function expectFullSizeToolbarClear(page: Page, close: Locator, headerLimit: number) {
    const toolbar = close.locator('xpath=ancestor::div[contains(@class,"toolbar")][1]')
    await expect(toolbar).toBeVisible()
    const fit = page.getByTestId('graph-fit')
    const relayout = page.getByTestId('graph-relayout')
    await expect(fit).toBeVisible()
    await expect(relayout).toBeVisible()
  
    for (const control of [fit, relayout, close]) {
      const controlBox = await control.boundingBox()
      expect(controlBox, `${await control.getAttribute('data-testid') ?? 'control'} box`).toBeTruthy()
      expect(controlBox!.y, 'toolbar control sits below the app header').toBeGreaterThanOrEqual(headerLimit - 0.5)
    }
  
    const legend = page.locator('.graph-full .graph-legend').first()
    await expect(legend).toBeVisible()
    const legendBox = await legend.boundingBox()
    expect(legendBox, 'legend box').toBeTruthy()
    const fullBox = await page.getByTestId('graph-full').boundingBox()
    expect(fullBox, 'full-size chrome box').toBeTruthy()
    expect(legendBox!.y + legendBox!.height, 'legend stays inside the full-size chrome').toBeLessThanOrEqual(
      fullBox!.y + fullBox!.height + 0.5,
    )
    expect(legendBox!.y, 'legend clears the app header').toBeGreaterThanOrEqual(headerLimit - 0.5)
  }
  
  async function openFullSize(page: Page, opener: Locator) {
    await opener.click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
  }
  
  async function exerciseFullSizeGraph(page: Page, open: () => Promise<void>) {
    const headerLimit = await headerBottom(page)
    await expectChromeTopSynced(page)
    let opened = false
    try {
      await open()
      opened = true
      const close = page.getByRole('button', { name: 'Close full size', exact: true })
      await expectFullSizeToolbarClear(page, close, headerLimit)
  
      await page.getByTestId('graph-fit').click()
      await page.getByTestId('graph-relayout').click()
      await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'true', { timeout: 30_000 })
  
      await setTheme(page, 'light')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await expectFullSizeToolbarClear(page, close, headerLimit)
  
      await close.click()
      await expect(page.getByTestId('graph-full')).toHaveCount(0)
      await expect(page.getByTestId('graph-full-toggle')).toHaveText('Open full size')
      await expect.poll(() => page.getByTestId('graph-full-toggle').evaluate((node) => document.activeElement === node)).toBe(true)
      opened = false
  
      const openButton = page.getByRole('button', { name: 'Open full size', exact: true })
      await openFullSize(page, openButton)
      opened = true
      await page.getByTestId('graph-fit').focus()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('graph-full')).toHaveCount(0)
      await expect.poll(() => openButton.evaluate((node) => document.activeElement === node)).toBe(true)
      opened = false
  
      await openFullSize(page, openButton)
      opened = true
      await page.locator('canvas[data-testid=graph]').focus()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('graph-full')).toHaveCount(0)
      await expect.poll(() => openButton.evaluate((node) => document.activeElement === node), { timeout: 25_000 }).toBe(true)
      opened = false
    } finally {
      if (opened) await page.getByRole('button', { name: 'Close full size', exact: true }).click({ timeout: 2_000 }).catch(() => {})
    }
  }
  
  async function openModelGraph(page: Page) {
    await page.locator('nav.tabs').getByRole('button', { name: /^Data model/ }).click()
    const graphTab = page.locator('.pane-tab', { hasText: 'Model graph' }).first()
    await expect(graphTab).toBeVisible({ timeout: 60_000 })
    await graphTab.click()
    await expect(page.locator('canvas[data-testid=graph]')).toBeVisible()
  }
  
  async function openArticleGraph(page: Page) {
    const workspace = page.locator('nav.tabs').getByRole('button', { name: /^Items/ })
    await workspace.click()
    await expect(workspace).toHaveClass(/active/)
    const table = paneWithTab(page, 'Articles')
    await expect(table.getByTestId('object-table')).toBeVisible({ timeout: 60_000 })
    const row = table.getByTestId('object-row').first()
    await expect(row).toBeVisible()
    await row.click()
    const graphTab = page.locator('.pane-tab[data-view-type="graph"]').first()
    await expect(graphTab).toBeVisible({ timeout: 60_000 })
    await graphTab.click()
    await expect(page.locator('canvas[data-testid=graph]')).toBeVisible()
    await expect(page.locator('canvas[data-testid=graph]')).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
  }
  
  test('model graph full size keeps the toolbar below the app header', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    await exerciseFullSizeGraph(page, async () => {
      await openModelGraph(page)
      await openFullSize(page, page.getByRole('button', { name: 'Open full size', exact: true }))
    })
  })
  
  test('object graph full size keeps the toolbar below the app header', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    await exerciseFullSizeGraph(page, async () => {
      await openArticleGraph(page)
      await openFullSize(page, page.getByRole('button', { name: 'Open full size', exact: true }))
    })
  })
  
  test('full-size graph stays usable in a 700 px window', async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 700, height: 900 })
    await login(page)
    await openModelGraph(page)
    const headerLimit = await headerBottom(page)
    await expectChromeTopSynced(page)
    const openButton = page.getByRole('button', { name: 'Open full size', exact: true })
    await openFullSize(page, openButton)
    const close = page.getByRole('button', { name: 'Close full size', exact: true })
    await expectFullSizeToolbarClear(page, close, headerLimit)
    const canvas = page.locator('canvas[data-testid=graph]')
    const canvasBox = await canvas.boundingBox()
    expect(canvasBox, 'graph canvas box').toBeTruthy()
    expect(canvasBox!.width, 'narrow window still leaves a wide enough canvas').toBeGreaterThan(280)
    expect(canvasBox!.height, 'narrow window still leaves a tall enough canvas').toBeGreaterThan(200)
    await close.click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
  })
}
