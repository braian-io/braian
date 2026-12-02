import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { mainTable, waitDetailReady } from './ui'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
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
  await expect(page.getByTestId('unsaved-changes')).toHaveCount(0)
})
