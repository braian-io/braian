// Graph camera, fit, and menu placement. Layout waits use the canvas settled flags.
// Merged so these cases share one database reseed. Each block is the former spec.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openSignedIn } from './session'
import { openDemoWorkspace, paneWithTab } from './ui'

{
  // Former e2e/row128f-graph-camera.spec.ts
  const PRODUCT = { key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014' }
  const ARTICLE = { key: 'ART-CHOC-100', id: '018f1000-0000-7000-8000-000000000025' }
  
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
  
  const wideGraphLayout = split('horizontal', [0.14, 0.34, 0.52], [
    tabs(VIEW.tree),
    split('vertical', [0.52, 0.48], [tabs(VIEW.products), tabs(VIEW.detail)]),
    tabs(VIEW.graph),
  ])
  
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
  
  async function applyLayout(page: Page, layout: LayoutNode, workspaceName = 'Products') {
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
    if ((await graphCanvas(page).count()) === 0) {
      const graphTab = page.locator('.pane-tab', { hasText: 'Graph' }).first()
      if ((await graphTab.count()) > 0) await graphTab.click()
    }
    await waitGraph(page)
  }
  
  function graphCanvas(page: Page) {
    return page.locator('canvas[data-testid=graph]')
  }
  
  async function waitGraph(page: Page) {
    const canvas = graphCanvas(page)
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
    await expect.poll(async () => canvas.getAttribute('data-settling'), { timeout: 60_000 }).not.toBe('true')
  }

  async function showValueNodes(page: Page) {
    const chip = page.getByTestId('legend-value')
    await expect(chip).toBeVisible()
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('graph-fit').click()
    await waitGraph(page)
  }
  
  async function waitCameraStill(page: Page) {
    const canvas = graphCanvas(page)
    let previous: string | null = null
    await expect
      .poll(async () => {
        const zoom = await canvas.getAttribute('data-zoom')
        const settling = await canvas.getAttribute('data-settling')
        const busy = await canvas.getAttribute('data-camera-busy')
        const still =
          previous !== null &&
          zoom !== null &&
          zoom !== '' &&
          zoom === previous &&
          settling !== 'true' &&
          busy !== 'true'
        previous = zoom
        return still
      })
      .toBe(true)
  }
  
  async function waitLabelsAtRest(page: Page) {
    await expect
      .poll(async () => {
        const rows = await edgeRows(page)
        if (rows.length === 0) return false
        if (rows.length > 10) return true
        return rows.some((edge) => edge.shown)
      })
      .toBe(true)
  }
  
  async function waitEdgesShown(page: Page, nodeId: string) {
    await expect
      .poll(async () => {
        const rows = await edgeRows(page)
        const attached = rows.filter((edge) => edge.source === nodeId || edge.target === nodeId)
        if (attached.length === 0) return false
        const shown = new Set(rows.filter((edge) => edge.shown).map((edge) => edge.label))
        return attached.every((edge) => shown.has(edge.label))
      })
      .toBe(true)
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
      label: {
        left: Number(await node.getAttribute('data-label-left')),
        top: Number(await node.getAttribute('data-label-top')),
        right: Number(await node.getAttribute('data-label-right')),
        bottom: Number(await node.getAttribute('data-label-bottom')),
      },
    }
  }
  
  async function localNodePositions(page: Page): Promise<Record<string, { x: number; y: number }>> {
    const canvasBox = await graphCanvas(page).boundingBox()
    if (!canvasBox) throw new Error('no canvas box')
    const rows = await page
      .getByTestId('graph-nodes')
      .locator('[data-node-id][data-x]')
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: element.getAttribute('data-node-id') ?? '',
          x: Number(element.getAttribute('data-x')),
          y: Number(element.getAttribute('data-y')),
        })),
      )
    return Object.fromEntries(rows.map((row) => [row.id, { x: row.x - canvasBox.x, y: row.y - canvasBox.y }]))
  }
  
  function maxMove(before: Record<string, { x: number; y: number }>, after: Record<string, { x: number; y: number }>) {
    let max = 0
    for (const id of Object.keys(before)) {
      if (!after[id]) continue
      max = Math.max(max, Math.abs(after[id]!.x - before[id]!.x), Math.abs(after[id]!.y - before[id]!.y))
    }
    return max
  }
  
  type EdgeRow = Rect & { id: string; source: string; target: string; label: string; shown: boolean }
  
  async function edgeRows(page: Page): Promise<EdgeRow[]> {
    return page
      .getByTestId('graph-edges')
      .locator('[data-edge-id]')
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: element.getAttribute('data-edge-id') ?? '',
          source: element.getAttribute('data-source') ?? '',
          target: element.getAttribute('data-target') ?? '',
          label: element.textContent ?? '',
          shown: element.getAttribute('data-shown') === 'true' && element.hasAttribute('data-label-left'),
          left: Number(element.getAttribute('data-label-left')),
          top: Number(element.getAttribute('data-label-top')),
          right: Number(element.getAttribute('data-label-right')),
          bottom: Number(element.getAttribute('data-label-bottom')),
        })),
      )
  }
  
  async function nodeLabelRects(page: Page): Promise<Array<Rect & { id: string }>> {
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
  
  function overlaps(a: Rect, b: Box | Rect, slack = 1) {
    const bx = 'x' in b ? b.x : b.left
    const by = 'y' in b ? b.y : b.top
    const br = 'x' in b ? b.x + b.width : b.right
    const bb = 'y' in b ? b.y + b.height : b.bottom
    return a.left < br - slack && a.right > bx + slack && a.top < bb - slack && a.bottom > by + slack
  }
  
  function expectClearLabelSet(edges: EdgeRow[], nodes: Array<Rect & { id: string }>) {
    const shown = edges.filter((edge) => edge.shown)
    for (let index = 0; index < shown.length; index += 1) {
      for (let other = index + 1; other < shown.length; other += 1) {
        expect(
          overlaps(shown[index]!, shown[other]!),
          `edge labels ${shown[index]!.id} and ${shown[other]!.id} overlap`,
        ).toBe(false)
      }
      for (const label of nodes) {
        expect(
          overlaps(shown[index]!, label),
          `edge label ${shown[index]!.id} overlaps node label ${label.id}`,
        ).toBe(false)
      }
    }
    for (let index = 0; index < nodes.length; index += 1) {
      for (let other = index + 1; other < nodes.length; other += 1) {
        expect(overlaps(nodes[index]!, nodes[other]!), `node labels ${nodes[index]!.id}/${nodes[other]!.id}`).toBe(false)
      }
    }
  }
  
  function gapTo(box: Box, rect: Rect) {
    const dx = Math.max(box.x - rect.right, rect.left - (box.x + box.width), 0)
    const dy = Math.max(box.y - rect.bottom, rect.top - (box.y + box.height), 0)
    return Math.hypot(dx, dy)
  }
  
  function nodeBox(marker: { x: number; y: number; r: number; label: Rect }): Rect {
    return {
      left: Math.min(marker.x - marker.r, marker.label.left),
      top: Math.min(marker.y - marker.r, marker.label.top),
      right: Math.max(marker.x + marker.r, marker.label.right),
      bottom: Math.max(marker.y + marker.r, marker.label.bottom),
    }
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
    await search.pressSequentially(key, { delay: 15 })
    await expect(search).toHaveValue(key)
  }
  
  async function previewZoom(page: Page) {
    return Number(await graphCanvas(page).getAttribute('data-zoom'))
  }
  
  async function zoomOut(page: Page, times = 6) {
    const box = await graphCanvas(page).boundingBox()
    if (!box) throw new Error('no canvas')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let index = 0; index < times; index += 1) await page.mouse.wheel(0, 300)
    await page.mouse.move(4, 4)
    await waitGraph(page)
  }
  
  async function zoomIn(page: Page, times = 8) {
    const box = await graphCanvas(page).boundingBox()
    if (!box) throw new Error('no canvas')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let index = 0; index < times; index += 1) await page.mouse.wheel(0, -300)
    await page.mouse.move(4, 4)
    await waitGraph(page)
  }
  
  async function discardOwnProposals(page: Page, ids: Set<string>) {
    if (ids.size === 0) return
    const listed = await page.request.get('/v1/proposals?status=open&limit=200')
    if (!listed.ok()) return
    const body = (await listed.json()) as { proposals?: Array<{ id?: string }> }
    for (const proposal of body.proposals ?? []) {
      if (proposal.id && ids.has(proposal.id)) {
        await page.request.post(`/v1/proposals/${proposal.id}/discard`).catch(() => undefined)
      }
    }
  }
  
  test('the camera stays put through drag, select, hover, focus, unpin, fullscreen and resize', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await page.mouse.move(4, 4)
  
    await zoomIn(page)
    const zoomBefore = await previewZoom(page)
    expect(zoomBefore).toBeGreaterThan(0.6)
  
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.move(marker.x, marker.y)
    await page.mouse.down()
    await page.mouse.move(marker.x + 60, marker.y + 40, { steps: 12 })
    await page.mouse.up()
    await waitGraph(page)
    const zoomAfterDrag = await previewZoom(page)
    expect(Math.abs(zoomAfterDrag - zoomBefore) / zoomBefore, 'a node drag must not move the camera').toBeLessThan(0.03)
    expect((await edgeRows(page)).filter((edge) => edge.shown).length, 'labels survive the drag').toBeGreaterThan(0)
  
    // Unpin only releases the node: the whole layout and camera stay put.
    const beforeUnpin = await localNodePositions(page)
    await expect(page.getByTestId('graph-unpin')).toBeVisible()
    await page.getByTestId('graph-unpin').click()
    await waitCameraStill(page)
    expect(maxMove(beforeUnpin, await localNodePositions(page)), 'Unpin must not re-layout').toBeLessThanOrEqual(1)
    expect(await previewZoom(page)).toBeCloseTo(zoomAfterDrag, 2)
  
    const nodes = await page
      .getByTestId('graph-nodes')
      .locator('[data-node-id][data-x]')
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: element.getAttribute('data-node-id') ?? '',
          x: Number(element.getAttribute('data-x')),
          y: Number(element.getAttribute('data-y')),
        })),
      )
    const other = nodes.find((node) => node.id.startsWith('object:') && node.id !== `object:${PRODUCT.id}`) ?? nodes[0]!
    const canvasBox = (await graphCanvas(page).boundingBox())!
  
    const beforeClick = await localNodePositions(page)
    await page.mouse.click(other.x, other.y)
    await waitCameraStill(page)
    expect(maxMove(beforeClick, await localNodePositions(page)), 'selecting a node must not move the hub').toBeLessThanOrEqual(1)
    expect(await previewZoom(page)).toBeCloseTo(zoomAfterDrag, 2)
  
    const beforeHover = await localNodePositions(page)
    await page.mouse.move(other.x + 2, other.y + 2)
    await waitCameraStill(page)
    expect(maxMove(beforeHover, await localNodePositions(page)), 'hover must not re-layout').toBeLessThanOrEqual(1)
    await page.mouse.move(4, 4)
  
    const beforeFocus = await localNodePositions(page)
    await graphNode(page, `object:${PRODUCT.id}`).focus()
    await waitCameraStill(page)
    expect(maxMove(beforeFocus, await localNodePositions(page)), 'focus must not re-layout').toBeLessThanOrEqual(1)
    expect(canvasBox.width).toBeGreaterThan(0)
  
    const beforeFull = await localNodePositions(page)
    const zoomBeforeFull = await previewZoom(page)
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitCameraStill(page)
    expect(await previewZoom(page), 'opening full size keeps the camera').toBeCloseTo(zoomBeforeFull, 2)
    const fullCanvas = (await graphCanvas(page).boundingBox())!
    const fullPositions = await localNodePositions(page)
    // Row 243 remaps the same world view into the new free frame, so screen
    // positions may move; the user's zoom and every relative node offset stay.
    const anchor = Object.keys(beforeFull).find((id) => fullPositions[id])
    expect(anchor, 'a node survives full size').toBeTruthy()
    for (const id of Object.keys(beforeFull)) {
      if (!fullPositions[id] || id === anchor) continue
      const beforeDx = beforeFull[id]!.x - beforeFull[anchor!]!.x
      const beforeDy = beforeFull[id]!.y - beforeFull[anchor!]!.y
      const afterDx = fullPositions[id]!.x - fullPositions[anchor!]!.x
      const afterDy = fullPositions[id]!.y - fullPositions[anchor!]!.y
      expect(Math.abs(afterDx - beforeDx), `${id} relative x in fullscreen`).toBeLessThanOrEqual(1)
      expect(Math.abs(afterDy - beforeDy), `${id} relative y in fullscreen`).toBeLessThanOrEqual(1)
    }
    expect(fullCanvas.width).toBeGreaterThan(canvasBox.width)
  
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await waitCameraStill(page)
    expect(await previewZoom(page), 'closing full size keeps the camera').toBeCloseTo(zoomBeforeFull, 2)
    const closedPositions = await localNodePositions(page)
    for (const id of Object.keys(beforeFull)) {
      if (!closedPositions[id]) continue
      expect(Math.abs(closedPositions[id]!.x - beforeFull[id]!.x), `${id} x after closing`).toBeLessThanOrEqual(1)
      expect(Math.abs(closedPositions[id]!.y - beforeFull[id]!.y), `${id} y after closing`).toBeLessThanOrEqual(1)
    }
  
    // A pane resize (inspector growth / viewport change) must not refit either.
    await page.setViewportSize({ width: 1100, height: 820 })
    await waitCameraStill(page)
    expect(await previewZoom(page), 'a resize after the user zoomed keeps the camera').toBeCloseTo(zoomBeforeFull, 2)
    await page.setViewportSize({ width: 1440, height: 900 })
  })
  
  test('edge labels are named at rest and on the focused node without stacking', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await showValueNodes(page)
    await page.mouse.move(4, 4)
    await waitLabelsAtRest(page)
  
    const first = await edgeRows(page)
    const attachedLabels = new Set(
      first
        .filter((edge) => edge.source === `object:${PRODUCT.id}` || edge.target === `object:${PRODUCT.id}`)
        .map((edge) => edge.label),
    )
    const shownLabels = new Set(first.filter((edge) => edge.shown).map((edge) => edge.label))
    expect(shownLabels.size, 'the selected node keeps its relation labels at the fitted zoom').toBeGreaterThan(0)
    for (const label of attachedLabels) expect(shownLabels, `selected edge label ${label}`).toContain(label)
    expectClearLabelSet(first, await nodeLabelRects(page))
  
    await zoomIn(page, 6)
    expect((await edgeRows(page)).filter((edge) => edge.shown).length).toBeGreaterThan(0)
    expectClearLabelSet(await edgeRows(page), await nodeLabelRects(page))
  
    // A focused neighbour labels its own edges, without a mouse hover.
    await page.mouse.move(4, 4)
    const neighbour = first.find(
      (edge) =>
        (edge.source === `object:${PRODUCT.id}` && edge.target.startsWith('object:')) ||
        (edge.target === `object:${PRODUCT.id}` && edge.source.startsWith('object:')),
    )
    expect(neighbour, 'a linked object node').toBeTruthy()
    const neighbourId = neighbour!.source === `object:${PRODUCT.id}` ? neighbour!.target : neighbour!.source
    const neighbourLabels = new Set(
      first
        .filter((edge) => edge.source === neighbourId || edge.target === neighbourId)
        .map((edge) => edge.label),
    )
    await graphNode(page, neighbourId).focus()
    await expect
      .poll(async () => {
        const rows = await edgeRows(page)
        const shown = new Set(rows.filter((edge) => edge.shown).map((edge) => edge.label))
        return [...neighbourLabels].every((label) => shown.has(label))
      }, { timeout: 10_000 })
      .toBe(true)
  
    // A small graph is labelled at its fitted default zoom, without zooming in.
    await openGraph(page, 'Articles', ARTICLE.key)
    await page.mouse.move(4, 4)
    await waitLabelsAtRest(page)
    const smallRows = await edgeRows(page)
    expect(smallRows.filter((edge) => edge.shown).length, 'small graphs show labels at rest').toBeGreaterThan(0)
    expectClearLabelSet(smallRows, await nodeLabelRects(page))
  })
  
  test('a narrow pane reaches the canvas and nodes by Tab, arrows, Shift+F10 and Esc', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, smallGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await page.mouse.move(4, 4)
    await page.setViewportSize({ width: 1000, height: 900 })
  
    const canvas = graphCanvas(page)
    await canvas.focus()
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('graph')
  
    await page.getByTestId('graph-fit').focus()
    const stops: string[] = []
    for (let step = 0; step < 6; step += 1) {
      await page.keyboard.press('Tab')
      const stop = await page.evaluate(() => document.activeElement?.getAttribute('data-node-id') ?? document.activeElement?.getAttribute('data-testid') ?? '')
      stops.push(stop)
      if (stop.startsWith('object:') || stop.startsWith('value:')) break
    }
    expect(stops.at(-1), 'Tab from Fit lands on the hub').toBe(`object:${PRODUCT.id}`)
    expect(stops.filter((stop) => stop.startsWith('object:') || stop.startsWith('value:')), 'the graph is one tab stop').toEqual([`object:${PRODUCT.id}`])
    expect(await page.getByTestId('graph-nodes').locator('button[tabindex="0"]').count()).toBe(1)
  
    await canvas.focus()
    const selectedBefore = await page.locator('[data-testid="graph-nodes"] [data-selected="true"]').getAttribute('data-node-id')
    let selectedAfter = selectedBefore
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      await page.keyboard.press(key)
      const selected = page.locator('[data-testid="graph-nodes"] [data-selected="true"]')
      await expect
        .poll(async () => selected.getAttribute('data-node-id'), { timeout: 1_000 })
        .not.toBe(selectedBefore)
        .catch(() => undefined)
      selectedAfter = await selected.getAttribute('data-node-id')
      if (selectedAfter && selectedAfter !== selectedBefore) break
    }
    expect(selectedAfter, 'arrow keys move the selection').not.toBe(selectedBefore)
  
    await page.evaluate(() => {
      const target = window as Window & { __graphKeyPrevented?: boolean }
      target.__graphKeyPrevented = false
      window.addEventListener(
        'keydown',
        (event) => {
          if (event.key === 'F10' && event.shiftKey) {
            // Capture runs before React; read defaultPrevented after it bubbles.
            setTimeout(() => {
              target.__graphKeyPrevented = event.defaultPrevented
            }, 0)
          }
        },
        true,
      )
    })
  
    await page.getByTestId('legend-value').click()
    await expect(page.getByTestId('legend-value')).toHaveAttribute('aria-pressed', 'true')
    const valueNode = page.getByTestId('graph-nodes').locator('[data-node-id^="value:"]').first()
    await expect(valueNode).toHaveCount(1)
    await valueNode.focus()
    await page.keyboard.press('Shift+F10')
    // 128g: every value node now has its own menu instead of falling through to
    // the browser. It is still consumed and scoped to this node.
    const valueMenu = page.getByTestId('context-menu')
    await expect(valueMenu).toBeVisible()
    expect((await valueMenu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim())).toEqual(['Open value'])
    expect(
      await page.evaluate(() => (window as Window & { __graphKeyPrevented?: boolean }).__graphKeyPrevented),
      'Shift+F10 on a value node is consumed, not the browser menu',
    ).toBe(true)
    await page.keyboard.press('Escape')
    await expect(valueMenu).toHaveCount(0)
  
    await canvas.focus()
    for (let step = 0; step < 3; step += 1) {
      const selected = page.locator('[data-testid="graph-nodes"] [data-selected="true"]')
      if ((await selected.count()) === 0) break
      await page.keyboard.press('Escape')
      await expect.poll(async () => selected.count(), { timeout: 1_000 }).toBe(0).catch(() => undefined)
    }
    expect(await page.locator('[data-testid="graph-nodes"] [data-selected="true"]').count()).toBe(0)
    await page.keyboard.press('Shift+F10')
    await expect
      .poll(async () =>
        page.evaluate(() => (window as Window & { __graphKeyPrevented?: boolean }).__graphKeyPrevented),
      )
      .toBe(true)
    await expect(page.getByTestId('context-menu')).toHaveCount(0)
    expect(
      await page.evaluate(() => (window as Window & { __graphKeyPrevented?: boolean }).__graphKeyPrevented),
      'Shift+F10 on an empty canvas is consumed',
    ).toBe(true)
  
    // A mouse-opened menu returns focus (and a visible ring) to the node on Esc.
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    const productNode = graphNode(page, `object:${PRODUCT.id}`)
    await expect(productNode).toBeFocused()
    const ring = page.getByTestId('graph-focus-ring')
    await expect(ring).toBeVisible()
    await expect(ring).toHaveAttribute('data-node-id', `object:${PRODUCT.id}`)
  })
  
  test('node labels stay inside the pane at the edge', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await page.mouse.move(4, 4)
    await page.setViewportSize({ width: 1000, height: 900 })
  
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    const inside = (rect: Rect) =>
      rect.left >= stage.x - 1 &&
      rect.right <= stage.x + stage.width + 1 &&
      rect.top >= stage.y - 1 &&
      rect.bottom <= stage.y + stage.height + 1
  
    for (const label of await nodeLabelRects(page)) expect(inside(label), `${label.id} is clipped`).toBe(true)
  
    // Pan the camera: labels clamp to the pane instead of leaving a clipped plate.
    const canvas = (await graphCanvas(page).boundingBox())!
    await page.mouse.move(canvas.x + 6, canvas.y + 6)
    await page.mouse.down()
    await page.mouse.move(canvas.x + 110, canvas.y + 110, { steps: 10 })
    await page.mouse.up()
    await waitCameraStill(page)
    for (const label of await nodeLabelRects(page)) expect(inside(label), `${label.id} after pan is clipped`).toBe(true)
  
    // Drag the hub onto the bottom edge: the caption flips above and stays inside.
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.move(marker.x, marker.y)
    await page.mouse.down()
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height - 10, { steps: 12 })
    await page.mouse.up()
    await waitGraph(page)
    const moved = await nodeMarker(page, `object:${PRODUCT.id}`)
    expect(inside(moved.label), 'a node label on the bottom edge is not clipped').toBe(true)
  })
  
  test('the legend and the link count update at once after Add link and Remove link', async ({ page }) => {
    test.setTimeout(300_000)
    const proposals = new Set<string>()
    let createdLink = ''
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await page.mouse.move(4, 4)
    const detail = page.getByTestId('object-detail')
    await expect(detail).toBeVisible()
  
    const sides = (await (await page.request.get(`/v1/catalogs/product/links?object=${PRODUCT.id}`)).json()) as Array<{
      links?: Array<{ peer_id?: string }>
    }>
    const linked = new Set((sides ?? []).flatMap((side) => (side.links ?? []).map((link) => String(link.peer_id ?? ''))))
    const searched = (await (await page.request.get('/v1/catalogs/supplier/search?q=*&filter=type_key:=supplier&per_page=100')).json()) as {
      hits?: Array<{ id?: string; key?: string; document?: { id?: string; key?: string } }>
    }
    const supplier = (searched.hits ?? [])
      .map((hit) => hit.document ?? hit)
      .find((hit) => hit.id && hit.key && !linked.has(hit.id)) as { id: string; key: string } | undefined
    expect(supplier, 'an unlinked supplier').toBeTruthy()
  
    const legendTotal = async () =>
      (await page.locator('.graph-legend .legend-chip').allInnerTexts())
        .map((text) => text.match(/\d+/g)?.map(Number) ?? [])
        .flat()
        .reduce((total, value) => total + value, 0)
    const linkRows = () => detail.getByTestId('link-row').count()
    const rowsBefore = await linkRows()
    const legendBefore = await legendTotal()
  
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Link Suppliers…', exact: true }).click()
    await typeSupplier(page, supplier!.key)
    await clickCentre(page, await pickerOption(page, supplier!.key))
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    const created = page.waitForResponse(
      (response) => response.url().includes('/v1/catalogs/product/links') && response.request().method() === 'POST',
    )
    await dialog.getByTestId('link-create-confirm').click()
    const body = (await (await created).json()) as { id?: string; proposal_id?: string }
    createdLink = String(body.id ?? '')
    if (body.proposal_id) proposals.add(String(body.proposal_id))
    await expect(dialog).toHaveCount(0)
  
    await expect.poll(linkRows, { timeout: 30_000 }).toBe(rowsBefore + 1)
    await expect.poll(legendTotal, { timeout: 30_000 }).toBe(legendBefore + 1)
  
    const row = detail.getByTestId('link-row').filter({ hasText: supplier!.key }).first()
    await expect(row).toBeVisible({ timeout: 30_000 })
    await row.click({ button: 'right' })
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Remove link' }).click()
    const confirm = page.getByTestId('link-confirm')
    if (await confirm.isVisible().catch(() => false)) {
      await confirm.getByTestId('link-confirm-remove').click()
      await expect(confirm).toBeHidden()
    }
    await expect.poll(linkRows, { timeout: 30_000 }).toBe(rowsBefore)
    await expect.poll(legendTotal, { timeout: 30_000 }).toBe(legendBefore)
    if (createdLink) {
      await page.request.delete(`/v1/catalogs/product/links/${createdLink}`).catch(() => undefined)
      createdLink = ''
    }
    await discardOwnProposals(page, proposals)
  })
  
  test('the full-size graph keeps its picker and menu above the surface and the menu hugs the node', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await page.mouse.move(4, 4)
    // Hide the low-priority value captions so there is genuinely free space next
    // to the hub; the menu may only move further out when a label blocks it.
    await zoomOut(page, 6)
  
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    const box = nodeBox(marker)
    const productNode = graphNode(page, `object:${PRODUCT.id}`)
    await productNode.focus()
    await page.keyboard.press('Shift+F10')
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    const menuBox = (await menu.boundingBox())!
    expect(menuBox.x).toBeGreaterThanOrEqual(stage.x - 1)
    expect(menuBox.y).toBeGreaterThanOrEqual(stage.y - 1)
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(stage.x + stage.width + 1)
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(stage.y + stage.height + 1)
    // 128g tightened this from 96 px to 16 px. The hug wins over covering an
    // unrelated caption in a deliberately zoomed-out, dense view; the node's own
    // circle and caption must still stay clear.
    expect(gapTo(menuBox, box), 'the menu hugs the node, never the old corner').toBeLessThanOrEqual(16)
    expect(overlaps(box, menuBox), 'the menu covers its own node').toBe(false)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await page.getByRole('button', { name: 'Fit', exact: true }).click()
    await waitGraph(page)
    await zoomOut(page, 6)
  
    const fullStage = (await page.getByTestId('graph-stage').boundingBox())!
    expect(fullStage.width).toBeGreaterThan(stage.width)
    const fullMarker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await graphNode(page, `object:${PRODUCT.id}`).focus()
    await page.keyboard.press('Shift+F10')
    await expect(menu).toBeVisible()
    const fullMenuBox = (await menu.boundingBox())!
    expect(fullMenuBox.x).toBeGreaterThanOrEqual(fullStage.x - 1)
    expect(fullMenuBox.y).toBeGreaterThanOrEqual(fullStage.y - 1)
    expect(fullMenuBox.x + fullMenuBox.width).toBeLessThanOrEqual(fullStage.x + fullStage.width + 1)
    expect(fullMenuBox.y + fullMenuBox.height).toBeLessThanOrEqual(fullStage.y + fullStage.height + 1)
    expect(
      await menu.evaluate((element) => Number(getComputedStyle(element).zIndex)),
      'the menu is above the fixed full-size graph',
    ).toBeGreaterThan(await page.getByTestId('graph-full').evaluate((element) => Number(getComputedStyle(element).zIndex)))
    const menuHit = await page.evaluate(
      ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[data-testid="context-menu"]')),
      { x: fullMenuBox.x + fullMenuBox.width / 2, y: fullMenuBox.y + fullMenuBox.height / 2 },
    )
    expect(menuHit, 'the menu is reachable above the full-size graph').toBe(true)
  
    await menu.getByRole('menuitem', { name: 'Link Articles…', exact: true }).click()
    const picker = page.getByTestId('link-picker')
    await expect(picker).toBeVisible()
    await page.getByTestId('link-search').pressSequentially('ART-', { delay: 15 })
    const option = picker.getByRole('option').first()
    await expect(option).toBeVisible()
    const optionBox = (await option.boundingBox())!
    const pickerHit = await page.evaluate(
      ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[data-testid="link-picker"]')),
      { x: optionBox.x + optionBox.width / 2, y: optionBox.y + optionBox.height / 2 },
    )
    expect(pickerHit, 'the picker is clickable above the full-size graph').toBe(true)
    expect(
      await picker.evaluate((element) => Number(getComputedStyle(element).zIndex)),
      'the picker is above the fixed full-size graph',
    ).toBeGreaterThan(await page.getByTestId('graph-full').evaluate((element) => Number(getComputedStyle(element).zIndex)))
  
    await clickCentre(page, option)
    const dialog = page.getByTestId('link-create-dialog')
    await expect(dialog).toBeVisible()
    expect(
      await dialog.evaluate((element) => Number(getComputedStyle(element).zIndex)),
      'the create dialog is above the fixed full-size graph',
    ).toBeGreaterThan(await page.getByTestId('graph-full').evaluate((element) => Number(getComputedStyle(element).zIndex)))
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
  })
  
  
  test('the menu hugs the node when the pane has free space', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    // Hide the value/group/structure captions so the hub genuinely has free
    // space; the menu must then sit within the allowed 16 px of the node edge.
    // Value nodes start hidden, so only click chips that are currently shown.
    for (const id of ['value', 'group', 'structure', 'class']) {
      const chip = page.getByTestId(`legend-${id}`)
      if ((await chip.count()) > 0 && (await chip.getAttribute('aria-pressed')) === 'true') await chip.click()
    }
    await page.mouse.move(4, 4)
    await waitCameraStill(page)
  
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    const box = nodeBox(marker)
    await graphNode(page, `object:${PRODUCT.id}`).focus()
    await page.keyboard.press('Shift+F10')
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    const menuBox = (await menu.boundingBox())!
    expect(gapTo(menuBox, box), 'the menu hugs a node with free space').toBeLessThanOrEqual(16)
    for (const label of await edgeRows(page)) {
      if (label.shown) expect(overlaps(label, menuBox), `menu covers edge label ${label.id}`).toBe(false)
    }
    for (const label of await nodeLabelRects(page)) {
      expect(overlaps(label, menuBox), `menu covers node label ${label.id}`).toBe(false)
    }
    expect(menuBox.x).toBeGreaterThanOrEqual(stage.x - 1)
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(stage.x + stage.width + 1)
    expect(menuBox.y).toBeGreaterThanOrEqual(stage.y - 1)
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(stage.y + stage.height + 1)
    await page.keyboard.press('Escape')
  })
}

{
  // Former e2e/row128g-graph-menu-fit.spec.ts
  const PRODUCT = { key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014' }
  const ARTICLE = { title: 'Articles', key: 'ART-CHOC-100', id: '018f1000-0000-7000-8000-000000000025' }
  const SUPPLIER = { id: '018f1000-0000-7000-8000-000000000002' }
  
  const ARTICLE_MENU = ['Link Product…', 'Link Supplier…', 'Link Replaced by…', 'Link Replaces…']
  const PRODUCT_MENU = ['Link Articles…', 'Link Suppliers…']
  const SUPPLIER_MENU = ['Link Articles…', 'Link Product…', 'Remove link']
  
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
  
  const wideGraphLayout = split('horizontal', [0.14, 0.34, 0.52], [
    tabs(VIEW.tree),
    split('vertical', [0.52, 0.48], [tabs(VIEW.products), tabs(VIEW.detail)]),
    tabs(VIEW.graph),
  ])
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('dock')).toBeVisible()
  }
  
  async function applyLayout(page: Page, layout: LayoutNode, workspaceName = 'Products') {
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
  
  function graphCanvas(page: Page) {
    return page.locator('canvas[data-testid=graph]')
  }
  
  async function waitGraph(page: Page) {
    const canvas = graphCanvas(page)
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
    await expect.poll(async () => canvas.getAttribute('data-settling'), { timeout: 60_000 }).not.toBe('true')
  }

  async function showValueNodes(page: Page) {
    const chip = page.getByTestId('legend-value')
    await expect(chip).toBeVisible()
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('graph-fit').click()
    await waitGraph(page)
  }
  
  async function waitCameraStill(page: Page) {
    const canvas = graphCanvas(page)
    let previous: string | null = null
    await expect
      .poll(async () => {
        const zoom = await canvas.getAttribute('data-zoom')
        const settling = await canvas.getAttribute('data-settling')
        const busy = await canvas.getAttribute('data-camera-busy')
        const still =
          previous !== null &&
          zoom !== null &&
          zoom !== '' &&
          zoom === previous &&
          settling !== 'true' &&
          busy !== 'true'
        previous = zoom
        return still
      })
      .toBe(true)
  }
  
  async function waitLabelsAtRest(page: Page) {
    await expect
      .poll(async () => {
        const rows = await edgeRows(page)
        if (rows.length === 0) return false
        if (rows.length > 10) return true
        return rows.some((edge) => edge.shown)
      })
      .toBe(true)
  }
  
  async function waitEdgesShown(page: Page, nodeId: string) {
    await expect
      .poll(async () => {
        const rows = await edgeRows(page)
        const attached = rows.filter((edge) => edge.source === nodeId || edge.target === nodeId)
        if (attached.length === 0) return false
        const shown = new Set(rows.filter((edge) => edge.shown).map((edge) => edge.label))
        return attached.every((edge) => shown.has(edge.label))
      })
      .toBe(true)
  }
  
  async function openGraph(page: Page, title: string, key: string) {
    await openDemoWorkspace(page, title)
    const pane = paneWithTab(page, title)
    await pane.getByTestId('quick-filter').fill(key)
    const row = pane.getByTestId('object-row').filter({ hasText: key }).first()
    await expect(row).toBeVisible()
    await row.click()
    if ((await graphCanvas(page).count()) === 0) {
      const graphTab = page.locator('.pane-tab', { hasText: 'Graph' }).first()
      if ((await graphTab.count()) > 0) await graphTab.click()
    }
    await waitGraph(page)
    await page.mouse.move(4, 4)
    await waitCameraStill(page)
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
      label: {
        left: Number(await node.getAttribute('data-label-left')),
        top: Number(await node.getAttribute('data-label-top')),
        right: Number(await node.getAttribute('data-label-right')),
        bottom: Number(await node.getAttribute('data-label-bottom')),
      },
    }
  }
  
  function nodeBox(marker: { x: number; y: number; r: number; label: Rect }): Rect {
    return {
      left: Math.min(marker.x - marker.r, marker.label.left),
      top: Math.min(marker.y - marker.r, marker.label.top),
      right: Math.max(marker.x + marker.r, marker.label.right),
      bottom: Math.max(marker.y + marker.r, marker.label.bottom),
    }
  }
  
  function gapTo(box: Box, rect: Rect) {
    const dx = Math.max(box.x - rect.right, rect.left - (box.x + box.width), 0)
    const dy = Math.max(box.y - rect.bottom, rect.top - (box.y + box.height), 0)
    return Math.hypot(dx, dy)
  }
  
  function overlaps(a: Rect, b: Box | Rect, slack = 1) {
    const bx = 'x' in b ? b.x : b.left
    const by = 'y' in b ? b.y : b.top
    const br = 'x' in b ? b.x + b.width : b.right
    const bb = 'y' in b ? b.y + b.height : b.bottom
    return a.left < br - slack && a.right > bx + slack && a.top < bb - slack && a.bottom > by + slack
  }
  
  async function menuEntries(page: Page) {
    const menu = page.getByTestId('context-menu')
    await expect
      .poll(async () => menu.isVisible(), { timeout: 20_000, intervals: [100, 200, 400] })
      .toBe(true)
    return (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim())
  }
  
  async function expectMenuHugs(page: Page, nodeId: string, expected: string[]) {
    const marker = await nodeMarker(page, nodeId)
    await waitCameraStill(page)
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    const entries = await menuEntries(page)
    expect(entries, `${nodeId} right-click menu`).toEqual(expected)
    const menuBox = (await page.getByTestId('context-menu').boundingBox())!
    expect(gapTo(menuBox, nodeBox(marker)), `${nodeId} right-click menu hugs the node`).toBeLessThanOrEqual(16)
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    expect(menuBox.x).toBeGreaterThanOrEqual(stage.x - 1)
    expect(menuBox.y).toBeGreaterThanOrEqual(stage.y - 1)
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(stage.x + stage.width + 1)
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(stage.y + stage.height + 1)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('context-menu')).toHaveCount(0)
    const ring = page.getByTestId('graph-focus-ring')
    await expect(ring).toBeVisible()
    await expect(ring).toHaveAttribute('data-node-id', nodeId)
  
    await graphNode(page, nodeId).focus()
    await page.keyboard.press('Shift+F10')
    const keyboardEntries = await menuEntries(page)
    expect(keyboardEntries, `${nodeId} Shift+F10 menu`).toEqual(expected)
    const keyboardBox = (await page.getByTestId('context-menu').boundingBox())!
    expect(gapTo(keyboardBox, nodeBox(marker)), `${nodeId} Shift+F10 menu hugs the node`).toBeLessThanOrEqual(16)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('context-menu')).toHaveCount(0)
    await expect(page.getByTestId('graph-focus-ring')).toHaveAttribute('data-node-id', nodeId)
  }
  
  async function clickNode(page: Page, nodeId: string) {
    const marker = await nodeMarker(page, nodeId)
    await page.mouse.click(marker.x, marker.y)
    await waitCameraStill(page)
  }
  
  async function previewZoom(page: Page) {
    return Number(await graphCanvas(page).getAttribute('data-zoom'))
  }
  
  async function visibleNodeBoxes(page: Page) {
    return page
      .getByTestId('graph-nodes')
      .locator('[data-node-id][data-x]')
      .evaluateAll((elements) =>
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
            left: Math.min(x - r, label.left),
            top: Math.min(y - r, label.top),
            right: Math.max(x + r, label.right),
            bottom: Math.max(y + r, label.bottom),
          }
        }),
      )
  }
  
  async function expectAllInside(page: Page, why: string) {
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    for (const box of await visibleNodeBoxes(page)) {
      expect(box.left, `${why}: ${box.id} clipped left`).toBeGreaterThanOrEqual(stage.x - 1)
      expect(box.right, `${why}: ${box.id} clipped right`).toBeLessThanOrEqual(stage.x + stage.width + 1)
      expect(box.top, `${why}: ${box.id} clipped top`).toBeGreaterThanOrEqual(stage.y - 1)
      expect(box.bottom, `${why}: ${box.id} clipped bottom`).toBeLessThanOrEqual(stage.y + stage.height + 1)
    }
  }
  
  async function graphExtent(page: Page) {
    const boxes = await visibleNodeBoxes(page)
    const left = Math.min(...boxes.map((box) => box.left))
    const right = Math.max(...boxes.map((box) => box.right))
    const top = Math.min(...boxes.map((box) => box.top))
    const bottom = Math.max(...boxes.map((box) => box.bottom))
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    return { width: (right - left) / stage.width, height: (bottom - top) / stage.height }
  }
  
  async function setZoomWithWheel(page: Page, up: boolean) {
    const box = (await graphCanvas(page).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let index = 0; index < 5; index += 1) await page.mouse.wheel(0, up ? -300 : 300)
    await page.mouse.move(4, 4)
    await waitGraph(page)
  }
  
  type EdgeRow = Rect & { id: string; source: string; target: string; label: string; shown: boolean }
  
  async function edgeRows(page: Page): Promise<EdgeRow[]> {
    return page
      .getByTestId('graph-edges')
      .locator('[data-edge-id]')
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: element.getAttribute('data-edge-id') ?? '',
          source: element.getAttribute('data-source') ?? '',
          target: element.getAttribute('data-target') ?? '',
          label: (element.textContent ?? '').trim(),
          shown: element.getAttribute('data-shown') === 'true' && element.hasAttribute('data-label-left'),
          left: Number(element.getAttribute('data-label-left')),
          top: Number(element.getAttribute('data-label-top')),
          right: Number(element.getAttribute('data-label-right')),
          bottom: Number(element.getAttribute('data-label-bottom')),
        })),
      )
  }
  
  async function nodeLabelRects(page: Page): Promise<Array<Rect & { id: string }>> {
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
  
  function expectClearLabels(edges: EdgeRow[], nodes: Array<Rect & { id: string }>) {
    const shown = edges.filter((edge) => edge.shown)
    for (let index = 0; index < shown.length; index += 1) {
      expect(shown[index]!.label, `painted edge label ${shown[index]!.id}`).not.toBe('')
      for (let other = index + 1; other < shown.length; other += 1) {
        expect(
          overlaps(shown[index]!, shown[other]!),
          `edge labels ${shown[index]!.id} and ${shown[other]!.id} overlap`,
        ).toBe(false)
      }
      for (const label of nodes) {
        expect(
          overlaps(shown[index]!, label),
          `edge label ${shown[index]!.id} overlaps caption ${label.id}`,
        ).toBe(false)
      }
    }
    for (let index = 0; index < nodes.length; index += 1) {
      for (let other = index + 1; other < nodes.length; other += 1) {
        expect(overlaps(nodes[index]!, nodes[other]!), `captions ${nodes[index]!.id}/${nodes[other]!.id}`).toBe(false)
      }
    }
  }
  
  test('a value, article and supplier node each open their own menu beside themselves', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, ARTICLE.title, ARTICLE.key)
    await showValueNodes(page)
  
    const valueId = await page
      .getByTestId('graph-nodes')
      .locator('[data-node-id^="value:"]')
      .first()
      .getAttribute('data-node-id')
    expect(valueId, 'a value node').toBeTruthy()
  
    await expectMenuHugs(page, `object:${ARTICLE.id}`, ARTICLE_MENU)
    await expectMenuHugs(page, `object:${SUPPLIER.id}`, SUPPLIER_MENU)
    await expectMenuHugs(page, valueId!, await menuEntriesFor(page, valueId!))
  
    // A mouse click must move keyboard focus to that node, so the next
    // Shift+F10 opens the clicked node's menu instead of an older keyboard node.
    await graphNode(page, `object:${ARTICLE.id}`).focus()
    const product = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.click(product.x, product.y)
    await expect(graphNode(page, `object:${PRODUCT.id}`)).toBeFocused()
    await page.keyboard.press('Shift+F10')
    expect(await menuEntries(page), 'Shift+F10 after a mouse click').toEqual([...PRODUCT_MENU, 'Remove link'])
    const menuBox = (await page.getByTestId('context-menu').boundingBox())!
    expect(gapTo(menuBox, nodeBox(product)), 'the clicked node owns the menu').toBeLessThanOrEqual(16)
    await page.keyboard.press('Escape')
  })
  
  async function menuEntriesFor(page: Page, nodeId: string) {
    const marker = await nodeMarker(page, nodeId)
    await waitCameraStill(page)
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    const entries = await menuEntries(page)
    await page.keyboard.press('Escape')
    return entries
  }
  
  test('the menu hugs the node with the legend visible in a pane and in maximised view', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, ARTICLE.title, ARTICLE.key)
  
    for (const id of ['group', 'structure', 'class']) {
      const chip = page.getByTestId(`legend-${id}`)
      if ((await chip.count()) > 0) await expect(chip).toHaveAttribute('aria-pressed', 'true')
    }
    const valueChip = page.getByTestId('legend-value')
    if ((await valueChip.count()) > 0) {
      await expect(valueChip).toHaveAttribute('aria-pressed', 'false')
      await showValueNodes(page)
    }
  
    const valueId = await page
      .getByTestId('graph-nodes')
      .locator('[data-node-id^="value:"]')
      .first()
      .getAttribute('data-node-id')
    await expectMenuHugs(page, `object:${ARTICLE.id}`, ARTICLE_MENU)
    await expectMenuHugs(page, `object:${SUPPLIER.id}`, SUPPLIER_MENU)
    await expectMenuHugs(page, valueId!, await menuEntriesFor(page, valueId!))
  
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await page.getByRole('button', { name: 'Fit', exact: true }).click()
    await waitGraph(page)
    await waitCameraStill(page)
    const fullStage = (await page.getByTestId('graph-stage').boundingBox())!
    const paneStage = fullStage
    expect(paneStage.width).toBeGreaterThan(800)
    const chip = page.getByTestId('legend-value')
    if ((await chip.count()) > 0) await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await waitGraph(page)
    await waitCameraStill(page)
    await expectMenuHugs(page, `object:${ARTICLE.id}`, ARTICLE_MENU)
    await expectMenuHugs(page, `object:${SUPPLIER.id}`, SUPPLIER_MENU)
    await expectMenuHugs(page, valueId!, await menuEntriesFor(page, valueId!))
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
  })
  
  test('the camera fits until the user zooms or pans', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await expectAllInside(page, 'first load')
  
    await page.getByTestId('graph-relayout').click()
    await expect(graphCanvas(page)).toHaveAttribute('data-settled', 'false')
    await waitGraph(page)
    await expectAllInside(page, 'after Re-layout')
  
    const beforeFull = await previewZoom(page)
    const beforeExtent = await graphExtent(page)
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitGraph(page)
    await waitCameraStill(page)
    await expectAllInside(page, 'entering full size')
    const fullExtent = await graphExtent(page)
    expect(fullExtent.height, 'full size fits the graph to the taller canvas').toBeGreaterThan(beforeExtent.height + 0.05)
    expect(await previewZoom(page), 'entering full size refits').not.toBeCloseTo(beforeFull, 2)
    const fullZoom = await previewZoom(page)
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
    await waitGraph(page)
    await waitCameraStill(page)
    await expectAllInside(page, 'leaving full size')
    expect(await previewZoom(page), 'leaving full size refits').toBeCloseTo(beforeFull, 2)
  
    // A pane resize refits while the camera is still untouched.
    await page.setViewportSize({ width: 1000, height: 900 })
    await waitGraph(page)
    await waitCameraStill(page)
    await expectAllInside(page, 'pane resize')
  
    // After a real zoom the camera belongs to the user: resize, full size and a
    // node drag must not snap it back.
    await page.setViewportSize({ width: 1440, height: 900 })
    await waitGraph(page)
    await setZoomWithWheel(page, false)
    const userZoom = await previewZoom(page)
    expect(Math.abs(userZoom - fullZoom) / fullZoom, 'the test zoomed away from the fit').toBeGreaterThan(0.02)
    await page.setViewportSize({ width: 1100, height: 820 })
    await waitCameraStill(page)
    expect(await previewZoom(page), 'resize after a user zoom').toBeCloseTo(userZoom, 2)
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await waitCameraStill(page)
    expect(await previewZoom(page), 'full size after a user zoom').toBeCloseTo(userZoom, 2)
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await waitCameraStill(page)
    expect(await previewZoom(page), 'closing full size after a user zoom').toBeCloseTo(userZoom, 2)
  
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.move(marker.x, marker.y)
    await page.mouse.down()
    await page.mouse.move(marker.x + 60, marker.y + 40, { steps: 12 })
    await page.mouse.up()
    await waitGraph(page)
    expect(await previewZoom(page), 'a node drag must not reset the camera').toBeCloseTo(userZoom, 2)
  })
  
  test('Pin stays on the card and toggles the same node', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
  
    await clickNode(page, `object:${PRODUCT.id}`)
    const card = page.getByTestId('graph-inspector')
    await expect(card).toContainText('PROD-CHOC')
    await expect(card.getByTestId('graph-pin')).toBeVisible()
    await card.getByTestId('graph-pin').click()
    await expect(card.getByTestId('graph-unpin')).toBeVisible()
    await expect(card.getByTestId('graph-pin')).toHaveCount(0)
    await card.getByTestId('graph-unpin').click()
    await expect(card.getByTestId('graph-pin')).toBeVisible()
    await expect(card.getByTestId('graph-unpin')).toHaveCount(0)
    await card.getByTestId('graph-pin').click()
    await expect(card.getByTestId('graph-unpin')).toBeVisible()
    await expect(graphNode(page, `object:${PRODUCT.id}`)).toHaveAttribute('data-selected', 'true')
  })
  
  test('selected and hovered edges are painted without overlapping captions or each other', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, ARTICLE.title, ARTICLE.key)
    await showValueNodes(page)
    await waitLabelsAtRest(page)
  
    const atRest = await edgeRows(page)
    const sparse = atRest.length <= 10
    if (sparse) expect(atRest.filter((edge) => edge.shown).length, 'sparse graph labels at rest').toBeGreaterThan(0)
    expectClearLabels(atRest, await nodeLabelRects(page))
  
    const article = `object:${ARTICLE.id}`
    await clickNode(page, article)
    await page.mouse.move(4, 4)
    await waitEdgesShown(page, article)
    const selected = await edgeRows(page)
    const attached = selected.filter((edge) => edge.source === article || edge.target === article)
    const shownLabels = new Set(selected.filter((edge) => edge.shown).map((edge) => edge.label))
    expect(attached.length, 'the article has edges').toBeGreaterThan(0)
    for (const edge of attached) expect(shownLabels, `selected edge ${edge.label} is painted`).toContain(edge.label)
    expectClearLabels(selected, await nodeLabelRects(page))
  
    // Hover a neighbour without clicking: its edge labels must appear too.
    const supplier = await nodeMarker(page, `object:${SUPPLIER.id}`)
    await page.mouse.move(supplier.x, supplier.y)
    await waitEdgesShown(page, `object:${SUPPLIER.id}`)
    const hovered = await edgeRows(page)
    const supplierEdges = hovered.filter(
      (edge) => edge.source === `object:${SUPPLIER.id}` || edge.target === `object:${SUPPLIER.id}`,
    )
    const hoveredLabels = new Set(hovered.filter((edge) => edge.shown).map((edge) => edge.label))
    expect(supplierEdges.length, 'the supplier has edges').toBeGreaterThan(0)
    for (const edge of supplierEdges) expect(hoveredLabels, `hovered edge ${edge.label} is painted`).toContain(edge.label)
    expectClearLabels(hovered, await nodeLabelRects(page))
    await page.mouse.move(4, 4)
  })
  
  test('right-click on empty canvas never opens Chrome menu and Esc leaves a focus ring', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitGraph(page)
  
    await page.evaluate(() => {
      const target = window as Window & { __ctxDefaultPrevented?: boolean }
      target.__ctxDefaultPrevented = undefined
      window.addEventListener(
        'contextmenu',
        (event) => {
          setTimeout(() => {
            target.__ctxDefaultPrevented = event.defaultPrevented
          }, 0)
        },
        false,
      )
    })
  
    const canvas = (await graphCanvas(page).boundingBox())!
    const boxes = await page.getByTestId('graph-nodes').locator('[data-node-id][data-x]').evaluateAll((elements) =>
      elements.map((element) => ({
        x: Number(element.getAttribute('data-x')),
        y: Number(element.getAttribute('data-y')),
        r: Number(element.getAttribute('data-r')),
      })),
    )
    const covered = await page.evaluate(() => {
      const nodes: Array<{ x: number; y: number; width: number; height: number }> = []
      for (const selector of ['.graph-inspector', '.graph-legend']) {
        for (const element of Array.from(document.querySelectorAll(selector))) {
          const rect = element.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) nodes.push({ x: rect.left, y: rect.top, width: rect.width, height: rect.height })
        }
      }
      return nodes
    })
    const insideOverlay = (x: number, y: number) =>
      covered.some((box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)
    let point: { x: number; y: number } | undefined
    for (let y = canvas.y + 40; y < canvas.y + canvas.height - 40 && !point; y += 20) {
      for (let x = canvas.x + 40; x < canvas.x + canvas.width - 40; x += 20) {
        if (insideOverlay(x, y)) continue
        const near = boxes.some((node) => Math.hypot(node.x - x, node.y - y) < node.r + 60)
        if (!near) {
          point = { x, y }
          break
        }
      }
    }
    expect(point, 'a free spot on the canvas').toBeTruthy()
    await page.mouse.click(point!.x, point!.y, { button: 'right' })
    await expect
      .poll(async () => page.evaluate(() => (window as Window & { __ctxDefaultPrevented?: boolean }).__ctxDefaultPrevented))
      .toBe(true)
  
    const menu = page.getByTestId('context-menu')
    if ((await menu.count()) > 0) {
      expect(await menuEntries(page), 'the empty-canvas menu is Fit / Re-layout / Reset zoom').toEqual(['Fit', 'Re-layout', 'Reset zoom'])
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(graphCanvas(page)).toBeFocused()
      const ring = await graphCanvas(page).evaluate((element) => {
        const style = getComputedStyle(element)
        return { style: style.outlineStyle, width: style.outlineWidth }
      })
      expect(ring.style, 'Esc leaves a visible canvas focus ring').not.toBe('none')
      expect(Number.parseFloat(ring.width), 'Esc leaves a visible canvas focus ring').toBeGreaterThan(0)
    } else {
      // "or nothing" is allowed, but never Chrome's own menu (proven above).
      await expect(menu).toHaveCount(0)
    }
  })
}

{
  // Former e2e/row226-graph-fixes.spec.ts
  const PRODUCT = { key: 'PROD-CHOC', id: '018f1000-0000-7000-8000-000000000014' }
  const ARTICLE = { key: 'ART-CHOC-100', id: '018f1000-0000-7000-8000-000000000025' }
  const SUPPLIER = { id: '018f1000-0000-7000-8000-000000000002' }
  const GROUP = 'group:food:chocolate'
  
  const ARTICLE_MENU = ['Link Product…', 'Link Supplier…', 'Link Replaced by…', 'Link Replaces…']
  const PRODUCT_MENU = ['Link Articles…', 'Link Suppliers…']
  
  const shots = process.env.BRAIAN_ROW226_SHOTS
    ? resolve(process.env.BRAIAN_ROW226_SHOTS)
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row226-shots')
  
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
  
  const wideGraphLayout = split('horizontal', [0.14, 0.34, 0.52], [
    tabs(VIEW.tree),
    split('vertical', [0.52, 0.48], [tabs(VIEW.products), tabs(VIEW.detail)]),
    tabs(VIEW.graph),
  ])
  
  async function shot(page: Page, name: string) {
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: join(shots, `${name}.png`) })
  }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('dock')).toBeVisible()
  }
  
  async function applyLayout(page: Page, layout: LayoutNode, workspaceName = 'Products') {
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
  
  function graphCanvas(page: Page) {
    return page.locator('canvas[data-testid=graph]')
  }
  
  async function waitGraph(page: Page) {
    const canvas = graphCanvas(page)
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
    await expect.poll(async () => canvas.getAttribute('data-settling'), { timeout: 60_000 }).not.toBe('true')
  }

  async function showValueNodes(page: Page) {
    const chip = page.getByTestId('legend-value')
    await expect(chip).toBeVisible()
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('graph-fit').click()
    await waitGraph(page)
  }
  
  async function waitCameraStill(page: Page) {
    const canvas = graphCanvas(page)
    let previous: string | null = null
    await expect
      .poll(async () => {
        const zoom = await canvas.getAttribute('data-zoom')
        const settling = await canvas.getAttribute('data-settling')
        const busy = await canvas.getAttribute('data-camera-busy')
        const still =
          previous !== null &&
          zoom !== null &&
          zoom !== '' &&
          zoom === previous &&
          settling !== 'true' &&
          busy !== 'true'
        previous = zoom
        return still
      })
      .toBe(true)
  }
  
  async function waitLabelsAtRest(page: Page) {
    await expect
      .poll(async () => {
        const rows = await edgeRows(page)
        if (rows.length === 0) return false
        if (rows.length > 10) return true
        return rows.some((edge) => edge.shown)
      })
      .toBe(true)
  }
  
  async function waitEdgesShown(page: Page, nodeId: string) {
    await expect
      .poll(async () => {
        const rows = await edgeRows(page)
        const attached = rows.filter((edge) => edge.source === nodeId || edge.target === nodeId)
        if (attached.length === 0) return false
        const shown = new Set(rows.filter((edge) => edge.shown).map((edge) => edge.label))
        return attached.every((edge) => shown.has(edge.label))
      })
      .toBe(true)
  }
  
  async function openGraph(page: Page, title: string, key: string) {
    await openDemoWorkspace(page, title)
    const pane = paneWithTab(page, title)
    await pane.getByTestId('quick-filter').fill(key)
    const row = pane.getByTestId('object-row').filter({ hasText: key }).first()
    await expect(row).toBeVisible()
    await row.click()
    if ((await graphCanvas(page).count()) === 0) {
      const graphTab = page.locator('.pane-tab', { hasText: 'Graph' }).first()
      if ((await graphTab.count()) > 0) await graphTab.click()
    }
    await waitGraph(page)
    await page.mouse.move(4, 4)
    await waitCameraStill(page)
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
      label: {
        left: Number(await node.getAttribute('data-label-left')),
        top: Number(await node.getAttribute('data-label-top')),
        right: Number(await node.getAttribute('data-label-right')),
        bottom: Number(await node.getAttribute('data-label-bottom')),
      },
    }
  }
  
  function nodeBox(marker: { x: number; y: number; r: number; label: Rect }): Rect {
    return {
      left: Math.min(marker.x - marker.r, marker.label.left),
      top: Math.min(marker.y - marker.r, marker.label.top),
      right: Math.max(marker.x + marker.r, marker.label.right),
      bottom: Math.max(marker.y + marker.r, marker.label.bottom),
    }
  }
  
  function gapTo(box: Box, rect: Rect) {
    const dx = Math.max(box.x - rect.right, rect.left - (box.x + box.width), 0)
    const dy = Math.max(box.y - rect.bottom, rect.top - (box.y + box.height), 0)
    return Math.hypot(dx, dy)
  }
  
  function overlaps(a: Rect, b: Box | Rect, slack = 1) {
    const bx = 'x' in b ? b.x : b.left
    const by = 'y' in b ? b.y : b.top
    const br = 'x' in b ? b.x + b.width : b.right
    const bb = 'y' in b ? b.y + b.height : b.bottom
    return a.left < br - slack && a.right > bx + slack && a.top < bb - slack && a.bottom > by + slack
  }
  
  async function menuEntries(page: Page) {
    const menu = page.getByTestId('context-menu')
    await expect
      .poll(async () => menu.isVisible(), { timeout: 20_000, intervals: [100, 200, 400] })
      .toBe(true)
    return (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim())
  }
  
  async function expectMenuHugs(page: Page, nodeId: string, expected: string[], label: string) {
    const marker = await nodeMarker(page, nodeId)
    await waitCameraStill(page)
    await page.mouse.click(marker.x, marker.y, { button: 'right' })
    const entries = await menuEntries(page)
    expect(entries, `${label} right-click menu`).toEqual(expected)
    const menuBox = (await page.getByTestId('context-menu').boundingBox())!
    expect(gapTo(menuBox, nodeBox(marker)), `${label} right-click menu hugs the node`).toBeLessThanOrEqual(16)
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    expect(menuBox.x).toBeGreaterThanOrEqual(stage.x - 1)
    expect(menuBox.y).toBeGreaterThanOrEqual(stage.y - 1)
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(stage.x + stage.width + 1)
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(stage.y + stage.height + 1)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('context-menu')).toHaveCount(0)
    const ring = page.getByTestId('graph-focus-ring')
    await expect(ring).toBeVisible()
    await expect(ring).toHaveAttribute('data-node-id', nodeId)
  
    await graphNode(page, nodeId).focus()
    await page.keyboard.press('Shift+F10')
    const keyboardEntries = await menuEntries(page)
    expect(keyboardEntries, `${label} Shift+F10 menu`).toEqual(expected)
    const keyboardBox = (await page.getByTestId('context-menu').boundingBox())!
    expect(gapTo(keyboardBox, nodeBox(marker)), `${label} Shift+F10 menu hugs the node`).toBeLessThanOrEqual(16)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('context-menu')).toHaveCount(0)
  }
  
  async function clickNode(page: Page, nodeId: string) {
    const marker = await nodeMarker(page, nodeId)
    await page.mouse.click(marker.x, marker.y)
    await waitCameraStill(page)
  }
  
  async function previewZoom(page: Page) {
    return Number(await graphCanvas(page).getAttribute('data-zoom'))
  }
  
  async function zoomWithWheel(page: Page, up: boolean) {
    const box = (await graphCanvas(page).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let index = 0; index < 5; index += 1) await page.mouse.wheel(0, up ? -300 : 300)
    await page.mouse.move(4, 4)
    await waitGraph(page)
    await waitCameraStill(page)
  }
  
  async function visibleNodeBoxes(page: Page) {
    return page
      .getByTestId('graph-nodes')
      .locator('[data-node-id][data-x]')
      .evaluateAll((elements) =>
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
            left: Math.min(x - r, label.left),
            top: Math.min(y - r, label.top),
            right: Math.max(x + r, label.right),
            bottom: Math.max(y + r, label.bottom),
          }
        }),
      )
  }
  
  async function expectAllInside(page: Page, why: string) {
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    for (const box of await visibleNodeBoxes(page)) {
      expect(box.left, `${why}: ${box.id} clipped left`).toBeGreaterThanOrEqual(stage.x - 1)
      expect(box.right, `${why}: ${box.id} clipped right`).toBeLessThanOrEqual(stage.x + stage.width + 1)
      expect(box.top, `${why}: ${box.id} clipped top`).toBeGreaterThanOrEqual(stage.y - 1)
      expect(box.bottom, `${why}: ${box.id} clipped bottom`).toBeLessThanOrEqual(stage.y + stage.height + 1)
    }
  }
  
  async function foodNodeLabel(page: Page) {
    const node = page
      .getByTestId('graph-nodes')
      .locator('[data-node-id^="group:"]')
      .filter({ hasText: 'Food' })
      .first()
    if ((await node.count()) === 0) return undefined
    return {
      left: Number(await node.getAttribute('data-label-left')),
      right: Number(await node.getAttribute('data-label-right')),
      top: Number(await node.getAttribute('data-label-top')),
      bottom: Number(await node.getAttribute('data-label-bottom')),
    }
  }
  
  type EdgeRow = Rect & { id: string; source: string; target: string; label: string; shown: boolean }
  
  async function edgeRows(page: Page): Promise<EdgeRow[]> {
    return page
      .getByTestId('graph-edges')
      .locator('[data-edge-id]')
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: element.getAttribute('data-edge-id') ?? '',
          source: element.getAttribute('data-source') ?? '',
          target: element.getAttribute('data-target') ?? '',
          label: (element.textContent ?? '').trim(),
          shown: element.getAttribute('data-shown') === 'true' && element.hasAttribute('data-label-left'),
          left: Number(element.getAttribute('data-label-left')),
          top: Number(element.getAttribute('data-label-top')),
          right: Number(element.getAttribute('data-label-right')),
          bottom: Number(element.getAttribute('data-label-bottom')),
        })),
      )
  }
  
  async function nodeLabelRects(page: Page): Promise<Array<Rect & { id: string }>> {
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
  
  function expectClearLabels(edges: EdgeRow[], nodes: Array<Rect & { id: string }>) {
    const shown = edges.filter((edge) => edge.shown)
    for (let index = 0; index < shown.length; index += 1) {
      expect(shown[index]!.label, `painted edge label ${shown[index]!.id}`).not.toBe('')
      for (let other = index + 1; other < shown.length; other += 1) {
        expect(
          overlaps(shown[index]!, shown[other]!),
          `edge labels ${shown[index]!.id} and ${shown[other]!.id} overlap`,
        ).toBe(false)
      }
      for (const label of nodes) {
        expect(
          overlaps(shown[index]!, label),
          `edge label ${shown[index]!.id} overlaps caption ${label.id}`,
        ).toBe(false)
      }
    }
    for (let index = 0; index < nodes.length; index += 1) {
      for (let other = index + 1; other < nodes.length; other += 1) {
        expect(overlaps(nodes[index]!, nodes[other]!), `captions ${nodes[index]!.id}/${nodes[other]!.id}`).toBe(false)
      }
    }
  }
  
  test('a click keeps a pinned node pinned and a drag still pins it', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
  
    await clickNode(page, `object:${PRODUCT.id}`)
    const card = page.getByTestId('graph-inspector')
    await expect(card).toContainText('PROD-CHOC')
    await card.getByTestId('graph-pin').click()
    await expect(card.getByTestId('graph-unpin')).toBeVisible()
  
    const before = await nodeMarker(page, `object:${PRODUCT.id}`)
    await shot(page, 'g4-pinned-before-click')
    await page.mouse.click(before.x, before.y)
    await waitCameraStill(page)
    await expect(card.getByTestId('graph-unpin'), 'a click must not release the pin').toBeVisible()
    await expect(card.getByTestId('graph-pin')).toHaveCount(0)
    const after = await nodeMarker(page, `object:${PRODUCT.id}`)
    expect(
      Math.hypot(after.x - before.x, after.y - before.y),
      'a click on a pinned node must not move it',
    ).toBeLessThanOrEqual(2)
    await shot(page, 'g4-pinned-after-click')
  
    // Only Unpin releases the pin.
    await card.getByTestId('graph-unpin').click()
    await expect(card.getByTestId('graph-pin')).toBeVisible()
    await waitCameraStill(page)
    await expect(card.getByTestId('graph-pin')).toBeVisible()
  
    // Drag-to-pin still pins the node where it is dropped.
    const marker = await nodeMarker(page, `object:${PRODUCT.id}`)
    await page.mouse.move(marker.x, marker.y)
    await page.mouse.down()
    await page.mouse.move(marker.x + 60, marker.y + 40, { steps: 12 })
    await page.mouse.up()
    await waitGraph(page)
    await expect(card.getByTestId('graph-unpin')).toBeVisible()
    await shot(page, 'g4-pinned-after-drag')
  })
  
  test('the camera fits on load, after F5 and after leaving full size until the user moves it', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
  
    await expectAllInside(page, 'first load')
    const firstFood = await foodNodeLabel(page)
    const firstStage = (await page.getByTestId('graph-stage').boundingBox())!
    if (firstFood) expect(firstFood.left, 'Food caption on first load').toBeGreaterThanOrEqual(firstStage.x - 1)
    await shot(page, 'g3-g5-F5-load-fit')
  
    // Re-layout gives a stable, freshly fitted camera to compare the full-size
    // round trip against.
    await page.getByTestId('graph-relayout').click()
    await waitGraph(page)
    await waitCameraStill(page)
    await expectAllInside(page, 'after Re-layout')
    const paneZoom = await previewZoom(page)
  
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitGraph(page)
    await waitCameraStill(page)
    await expectAllInside(page, 'entering full size')
    await shot(page, 'g3-full-size-fit')
  
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
    await waitGraph(page)
    await waitCameraStill(page)
    await expectAllInside(page, 'leaving full size')
    expect(await previewZoom(page), 'leaving full size refits while untouched').toBeCloseTo(paneZoom, 2)
    await shot(page, 'g3-after-close-fullscreen-fit')
  
    // A full reload must fit again, including a Food caption at the left edge.
    await page.reload()
    await expect(page.getByTestId('dock')).toBeVisible()
    await openGraph(page, 'Products', PRODUCT.key)
    await page.mouse.move(4, 4)
    await waitCameraStill(page)
    await expectAllInside(page, 'after F5')
    const loadedFood = await foodNodeLabel(page)
    const loadedStage = (await page.getByTestId('graph-stage').boundingBox())!
    if (loadedFood) expect(loadedFood.left, 'Food caption after F5').toBeGreaterThanOrEqual(loadedStage.x - 1)
    await shot(page, 'g3-g5-F5-load-after-reload')
  
    // Once the user zooms, a resize or full-size toggle keeps their camera.
    const loadedZoom = await previewZoom(page)
    await zoomWithWheel(page, true)
    const userZoom = await previewZoom(page)
    expect(Math.abs(userZoom - loadedZoom) / loadedZoom, 'the test zoomed away from the fit').toBeGreaterThan(0.02)
    await page.setViewportSize({ width: 1100, height: 820 })
    await waitCameraStill(page)
    expect(await previewZoom(page), 'resize after a user zoom').toBeCloseTo(userZoom, 2)
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await waitCameraStill(page)
    expect(await previewZoom(page), 'full size after a user zoom').toBeCloseTo(userZoom, 2)
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await waitCameraStill(page)
    expect(await previewZoom(page), 'closing full size after a user zoom').toBeCloseTo(userZoom, 2)
    await page.setViewportSize({ width: 1440, height: 900 })
  })
  
  test('the hub and article menus hug the node in the pane and in full size', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Products', PRODUCT.key)
  
    for (const id of ['group', 'structure', 'class']) {
      const chip = page.getByTestId(`legend-${id}`)
      if ((await chip.count()) > 0) await expect(chip).toHaveAttribute('aria-pressed', 'true')
    }
    const valueChip = page.getByTestId('legend-value')
    if ((await valueChip.count()) > 0) await expect(valueChip).toHaveAttribute('aria-pressed', 'false')
    await expectMenuHugs(page, `object:${PRODUCT.id}`, PRODUCT_MENU, 'hub')
    await shot(page, 'g2-hub-menu-pane')
  
    await openGraph(page, 'Articles', ARTICLE.key)
    await expectMenuHugs(page, `object:${ARTICLE.id}`, ARTICLE_MENU, 'article')
    await shot(page, 'g2-article-menu-pane')
  
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitGraph(page)
    await waitCameraStill(page)
    for (const id of ['group', 'structure', 'class']) {
      const chip = page.getByTestId(`legend-${id}`)
      if ((await chip.count()) > 0) await expect(chip).toHaveAttribute('aria-pressed', 'true')
    }
    const fullValueChip = page.getByTestId('legend-value')
    if ((await fullValueChip.count()) > 0) await expect(fullValueChip).toHaveAttribute('aria-pressed', 'false')
    await expectMenuHugs(page, `object:${ARTICLE.id}`, ARTICLE_MENU, 'article full size')
    await shot(page, 'g2-article-menu-full')
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
  })
  
  test('a group node gets its own menu and the hub is hittable at its centre in full size', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Articles', ARTICLE.key)
  
    let group = graphNode(page, GROUP)
    if ((await group.count()) === 0) {
      group = page
        .getByTestId('graph-nodes')
        .locator('[data-node-id^="group:"]')
        .filter({ hasText: 'Chocolate' })
        .first()
    }
    await expect(group).toHaveCount(1)
    await expect(group).toHaveAttribute('data-x', /^-?\d+$/, { timeout: 30_000 })
    await expect(group).toHaveAttribute('data-y', /^-?\d+$/, { timeout: 30_000 })
    const groupMarker = {
      x: Number(await group.getAttribute('data-x')),
      y: Number(await group.getAttribute('data-y')),
    }
    const objectsBefore = await page.getByTestId('graph-nodes').locator('[data-node-id^="object:"]').count()
    await page.mouse.click(groupMarker.x, groupMarker.y, { button: 'right' })
    const groupEntries = await menuEntries(page)
    expect(groupEntries, 'a group node opens its own menu, not the canvas menu').toContain('Show members')
    expect(groupEntries).not.toEqual(['Fit', 'Re-layout'])
    await shot(page, 'g1-group-node-own-menu')
    await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Show members' }).click()
    await expect
      .poll(async () => page.getByTestId('graph-nodes').locator('[data-node-id^="object:"]').count(), { timeout: 30_000 })
      .toBeGreaterThan(objectsBefore)
    await waitGraph(page)
    await shot(page, 'g1-group-members-expanded')
  
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitGraph(page)
    await waitCameraStill(page)
    const hub = await nodeMarker(page, `object:${ARTICLE.id}`)
    await page.mouse.click(hub.x, hub.y, { button: 'right' })
    expect(await menuEntries(page), 'a centre right-click in full size opens the hub menu').toEqual(ARTICLE_MENU)
    await shot(page, 'g2-hub-rightclick-fullscreen-centre')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
  })
  
  test('hovered and selected edge labels stay clear of every caption', async ({ page }) => {
    test.setTimeout(300_000)
    await login(page)
    await applyLayout(page, wideGraphLayout)
    await openGraph(page, 'Articles', ARTICLE.key)
    await showValueNodes(page)
    await page.mouse.move(4, 4)
    await waitLabelsAtRest(page)
  
    const atRest = await edgeRows(page)
    if (atRest.length <= 10) {
      expect(atRest.filter((edge) => edge.shown).length, 'a sparse graph labels at rest').toBeGreaterThan(0)
    }
    expectClearLabels(atRest, await nodeLabelRects(page))
    await shot(page, 'g5-edge-labels-at-rest')
  
    const article = `object:${ARTICLE.id}`
    await clickNode(page, article)
    await page.mouse.move(4, 4)
    await waitEdgesShown(page, article)
    const selected = await edgeRows(page)
    const attached = selected.filter((edge) => edge.source === article || edge.target === article)
    const shownLabels = new Set(selected.filter((edge) => edge.shown).map((edge) => edge.label))
    expect(attached.length, 'the article has edges').toBeGreaterThan(0)
    for (const edge of attached) expect(shownLabels, `selected edge ${edge.label} is painted`).toContain(edge.label)
    expectClearLabels(selected, await nodeLabelRects(page))
    await shot(page, 'g5-edge-labels-selected')
  
    const supplier = await nodeMarker(page, `object:${SUPPLIER.id}`)
    await page.mouse.move(supplier.x, supplier.y)
    await waitEdgesShown(page, `object:${SUPPLIER.id}`)
    const hovered = await edgeRows(page)
    const supplierEdges = hovered.filter(
      (edge) => edge.source === `object:${SUPPLIER.id}` || edge.target === `object:${SUPPLIER.id}`,
    )
    const hoveredLabels = new Set(hovered.filter((edge) => edge.shown).map((edge) => edge.label))
    expect(supplierEdges.length, 'the supplier has edges').toBeGreaterThan(0)
    for (const edge of supplierEdges) expect(hoveredLabels, `hovered edge ${edge.label} is painted`).toContain(edge.label)
    expectClearLabels(hovered, await nodeLabelRects(page))
    await shot(page, 'g5-edge-labels-hovered')
    await page.mouse.move(4, 4)
  })
}

{
  // Former e2e/row243-graph-fit.spec.ts
  const ARTICLE = { key: 'ART-CHOC-100', id: '018f1000-0000-7000-8000-000000000025' }
  
  type WorkspaceView = { id: string; type: string; title: string }
  type Workspace = { id: string; name: string; views: WorkspaceView[] }
  
  type Rect = { left: number; top: number; right: number; bottom: number }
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
  
  function requiredView(workspace: Workspace, type: string, title?: string): string {
    const found = workspace.views.find(
      (view) => view.type === type && (title === undefined || view.title === title),
    )
    if (!found) {
      const wanted = title ? `${type} "${title}"` : type
      throw new Error(`workspace ${workspace.name} has no ${wanted} view`)
    }
    return found.id
  }
  
  /** Left tree, article list, detail, and a graph pane about 230 px wide. */
  function narrowGraphLayout(workspace: Workspace): LayoutNode {
    const articles = tabs(requiredView(workspace, 'object_table', 'Articles'))
    const detail = tabs(requiredView(workspace, 'object_detail'))
    const graph = tabs(requiredView(workspace, 'graph'))
    const tree = workspace.views.find((view) => view.type === 'structure_tree')
    if (tree) {
      return split('horizontal', [0.15, 0.28, 0.41, 0.16], [tabs(tree.id), articles, detail, graph])
    }
    return split('horizontal', [0.43, 0.41, 0.16], [articles, detail, graph])
  }
  
  const shots = process.env.BRAIAN_ROW243_SHOTS
    ? resolve(process.env.BRAIAN_ROW243_SHOTS)
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'test-results', 'row243-shots')
  
  async function shot(page: Page, name: string) {
    mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: join(shots, `${name}.png`) })
  }
  
  async function login(page: Page) {
    await openSignedIn(page)
    await expect(page.getByTestId('dock')).toBeVisible()
  }
  
  async function resolveWorkspace(page: Page, workspaceName: string): Promise<Workspace> {
    const listed = (await (await page.request.get('/v1/workspaces')).json()) as {
      workspaces: Array<{ id: string; name: string }>
    }
    const row = listed.workspaces.find((item) => item.name === workspaceName)
    if (!row) throw new Error(`missing ${workspaceName} workspace`)
    const detail = await page.request.get(`/v1/workspaces/${row.id}`)
    if (!detail.ok()) throw new Error(`cannot load ${workspaceName} workspace: ${detail.status()}`)
    const body = (await detail.json()) as { views?: WorkspaceView[] }
    const views = body.views ?? []
    if (views.length === 0) throw new Error(`workspace ${workspaceName} has no views`)
    return { id: row.id, name: row.name, views }
  }
  
  async function applyLayout(page: Page, workspace: Workspace, layout: LayoutNode) {
    const me = (await (await page.request.get('/v1/me')).json()) as { user_id?: string; id?: string }
    const userId = me.user_id ?? me.id ?? ''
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
    await page.locator('nav.tabs').getByRole('button', { name: new RegExp(`^${workspace.name}`) }).click()
    await expect(page.getByTestId('dock')).toBeVisible()
  }
  
  function graphCanvas(page: Page) {
    return page.locator('canvas[data-testid=graph]')
  }
  
  async function waitGraph(page: Page) {
    const canvas = graphCanvas(page)
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveAttribute('data-settled', 'true', { timeout: 40_000 })
    await expect.poll(async () => canvas.getAttribute('data-settling'), { timeout: 60_000 }).not.toBe('true')
  }

  async function showValueNodes(page: Page) {
    const chip = page.getByTestId('legend-value')
    await expect(chip).toBeVisible()
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('graph-fit').click()
    await waitGraph(page)
  }
  
  async function waitCameraStill(page: Page) {
    const canvas = graphCanvas(page)
    let previous: string | null = null
    await expect
      .poll(async () => {
        const zoom = await canvas.getAttribute('data-zoom')
        const settling = await canvas.getAttribute('data-settling')
        const busy = await canvas.getAttribute('data-camera-busy')
        const still =
          previous !== null &&
          zoom !== null &&
          zoom !== '' &&
          zoom === previous &&
          settling !== 'true' &&
          busy !== 'true'
        previous = zoom
        return still
      })
      .toBe(true)
  }
  
  async function openGraph(page: Page, title: string, key: string) {
    await openDemoWorkspace(page, title)
    const pane = paneWithTab(page, title)
    await expect(pane, `${title} object table pane is in the layout`).toBeVisible({ timeout: 30_000 })
    const filter = pane.getByTestId('quick-filter')
    await expect(filter, `${title} quick-filter is visible before filtering`).toBeVisible({ timeout: 30_000 })
    await filter.fill(key)
    const row = pane.getByTestId('object-row').filter({ hasText: key }).first()
    await expect(row).toBeVisible()
    await row.click()
    if ((await graphCanvas(page).count()) === 0) {
      const graphTab = page.locator('.pane-tab', { hasText: 'Graph' }).first()
      if ((await graphTab.count()) > 0) await graphTab.click()
    }
    await waitGraph(page)
    await page.mouse.move(4, 4)
    await expect(page.getByTestId('graph-inspector')).toBeVisible()
    await expect.poll(async () => (await labelBoxes(page)).length, { timeout: 30_000 }).toBeGreaterThan(0)
    await waitCameraStill(page)
  }
  
  async function loadNarrowArticles(page: Page) {
    const articles = await resolveWorkspace(page, 'Items')
    await applyLayout(page, articles, narrowGraphLayout(articles))
    await openGraph(page, 'Articles', ARTICLE.key)
  }
  
  async function previewZoom(page: Page) {
    return Number(await graphCanvas(page).getAttribute('data-zoom'))
  }
  
  async function zoomOut(page: Page, times = 3) {
    const box = (await graphCanvas(page).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    for (let index = 0; index < times; index += 1) await page.mouse.wheel(0, 300)
    await page.mouse.move(4, 4)
    await waitGraph(page)
    await waitCameraStill(page)
  }
  
  /**
   * The visible graph frame: the stage minus the legend and the inspector card.
   * A bottom sheet removes height; a side card removes width from the right.
   */
  async function visibleFrame(page: Page) {
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    let frame: Rect = { left: stage.x, top: stage.y, right: stage.x + stage.width, bottom: stage.y + stage.height }
    const legend = page.locator('.graph-legend')
    if ((await legend.count()) > 0) {
      const box = await legend.boundingBox()
      if (box && box.width > 0 && box.height > 0) {
        if (box.y < stage.y + stage.height / 3) frame.top = Math.max(frame.top, box.y + box.height)
        else frame.bottom = Math.min(frame.bottom, box.y)
      }
    }
    const inspector = page.getByTestId('graph-inspector')
    if ((await inspector.count()) > 0) {
      const box = await inspector.boundingBox()
      if (box && box.width > 0 && box.height > 0) {
        if (box.width / stage.width >= 0.6 && box.y > stage.y + stage.height / 3) {
          frame.bottom = Math.min(frame.bottom, box.y)
        } else if (box.x > stage.x + stage.width / 2) {
          frame.right = Math.min(frame.right, box.x)
        }
      }
    }
    return frame
  }
  
  type LabelBox = Rect & { id: string; text: string }
  
  async function labelBoxes(page: Page): Promise<LabelBox[]> {
    return page
      .getByTestId('graph-labels')
      .locator('[data-graph-label]')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect()
          return {
            id: element.getAttribute('data-graph-label') ?? '',
            text: (element.textContent ?? '').trim(),
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
          }
        }),
      )
  }
  
  async function expectLabelsInside(page: Page, why: string, frame?: Rect) {
    const visible = frame ?? (await visibleFrame(page))
    const labels = await labelBoxes(page)
    expect(labels.length, `${why}: labels are painted`).toBeGreaterThan(0)
    for (const label of labels) {
      expect(label.left, `${why}: ${label.id} (${label.text}) clipped left`).toBeGreaterThanOrEqual(visible.left - 2)
      expect(label.right, `${why}: ${label.id} (${label.text}) clipped right`).toBeLessThanOrEqual(visible.right + 2)
      expect(label.top, `${why}: ${label.id} (${label.text}) clipped top`).toBeGreaterThanOrEqual(visible.top - 2)
      expect(label.bottom, `${why}: ${label.id} (${label.text}) clipped bottom`).toBeLessThanOrEqual(visible.bottom + 2)
    }
    return { labels, frame: visible }
  }
  
  function bbox(labels: LabelBox[]): Rect {
    return {
      left: Math.min(...labels.map((label) => label.left)),
      top: Math.min(...labels.map((label) => label.top)),
      right: Math.max(...labels.map((label) => label.right)),
      bottom: Math.max(...labels.map((label) => label.bottom)),
    }
  }
  
  function findLabel(labels: LabelBox[], match: (text: string) => boolean) {
    return labels.find((label) => match(label.text))
  }
  
  test('a real reload and leaving full size fit every caption in a 230 px pane with the card open', async ({ page }) => {
    await login(page)
    await loadNarrowArticles(page)
  
    const stage = (await page.getByTestId('graph-stage').boundingBox())!
    expect(stage.width, 'the graph pane is about 230 px wide').toBeGreaterThan(200)
    expect(stage.width, 'the graph pane is about 230 px wide').toBeLessThan(270)
    await expect(page.getByTestId('graph-inspector')).toHaveAttribute('data-placement', 'sheet')
  
    await expectLabelsInside(page, 'first load with the bottom card open')
    await shot(page, 'r243-step1-load')
  
    // A real reload, not a component remount.
    await page.reload()
    await expect(page.getByTestId('dock')).toBeVisible()
    await openGraph(page, 'Articles', ARTICLE.key)
    await expect(page.getByTestId('graph-inspector')).toHaveAttribute('data-placement', 'sheet')
    const reloaded = await expectLabelsInside(page, 'after a real F5 reload')
    const food = findLabel(reloaded.labels, (text) => text === 'Food')
    expect(food, 'the Food label is painted').toBeTruthy()
    expect(food!.left, 'Food is not off the left edge after F5').toBeGreaterThanOrEqual(reloaded.frame.left - 2)
    const dark = findLabel(reloaded.labels, (text) => /Dark chocolate/i.test(text))
    expect(dark, 'the long article caption is painted').toBeTruthy()
    expect(dark!.right, 'the long caption is not clipped on the right').toBeLessThanOrEqual(reloaded.frame.right + 2)
    await shot(page, 'r243-step2-after-f5')
  
    const paneZoom = await previewZoom(page)
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitGraph(page)
    await waitCameraStill(page)
    const full = await expectLabelsInside(page, 'full size with an untouched camera')
    expect(full.frame.right - full.frame.left, 'full size has a much larger frame').toBeGreaterThan(stage.width * 2)
    const fullFood = findLabel(full.labels, (text) => text === 'Food')
    expect(fullFood, 'Food is inside full size').toBeTruthy()
    await shot(page, 'r243-step3-full-size')
  
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
    await page.mouse.move(4, 4)
    await waitGraph(page)
    await waitCameraStill(page)
    await expect(page.getByTestId('graph-inspector')).toHaveAttribute('data-placement', 'sheet')
    const closed = await expectLabelsInside(page, 'after Close full size')
    const closedDark = findLabel(closed.labels, (text) => /Dark chocolate/i.test(text))
    const closedShown = closed.labels.map((label) => label.text).join(' | ')
    expect(closedDark, `the long caption returns with the pane fit; shown labels: ${closedShown}`).toBeTruthy()
    expect(closedDark!.right, 'the long caption is not clipped after Close full size').toBeLessThanOrEqual(
      closed.frame.right + 2,
    )
    expect(await previewZoom(page), 'an untouched camera returns to the pane fitted zoom').toBeCloseTo(paneZoom, 2)
    await shot(page, 'r243-step4-after-close-full-size')
  })
  
  test('a user zoom is remapped into full size instead of being parked in the corner', async ({ page }) => {
    await login(page)
    await loadNarrowArticles(page)
  
    const before = await previewZoom(page)
    await zoomOut(page, 3)
    const userZoom = await previewZoom(page)
    expect(Math.abs(userZoom - before) / before, 'the test moved the camera with a user zoom').toBeGreaterThan(0.02)
    const pane = await expectLabelsInside(page, 'pane after a user zoom')
    const paneFood = findLabel(pane.labels, (text) => text === 'Food')
    expect(paneFood, 'Food is still in the zoomed pane').toBeTruthy()
    await shot(page, 'r243-step5-user-zoom-pane')
  
    await page.getByRole('button', { name: 'Open full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toBeVisible()
    await waitGraph(page)
    await waitCameraStill(page)
    expect(await previewZoom(page), 'full size keeps the user zoom').toBeCloseTo(userZoom, 2)
    const full = await expectLabelsInside(page, 'full size after a user zoom')
    const fullFood = findLabel(full.labels, (text) => text === 'Food')
    expect(fullFood, 'Food is not clipped off the top-left of full size').toBeTruthy()
    // Remapping puts the old free-frame centre at the new one, so the content
    // must not be parked against the left/top corner of the larger canvas.
    const content = bbox(full.labels)
    const frameCentreX = (full.frame.left + full.frame.right) / 2
    const frameCentreY = (full.frame.top + full.frame.bottom) / 2
    expect(Math.abs((content.left + content.right) / 2 - frameCentreX), 'content is not parked left').toBeLessThan(
      (full.frame.right - full.frame.left) * 0.25,
    )
    expect(Math.abs((content.top + content.bottom) / 2 - frameCentreY), 'content is not parked top').toBeLessThan(
      (full.frame.bottom - full.frame.top) * 0.25,
    )
    await shot(page, 'r243-step6-user-zoom-full-size')
  
    await page.getByRole('button', { name: 'Close full size', exact: true }).click()
    await expect(page.getByTestId('graph-full')).toHaveCount(0)
    await waitGraph(page)
    await waitCameraStill(page)
    expect(await previewZoom(page), 'closing full size keeps the user zoom').toBeCloseTo(userZoom, 2)
    await expectLabelsInside(page, 'pane labels after closing full size with a user zoom')
    await shot(page, 'r243-step7-user-zoom-after-close')
  })
}
