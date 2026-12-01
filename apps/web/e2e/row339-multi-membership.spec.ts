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

function rows(page: Page) {
  return mainTable(page).getByTestId('object-row')
}

function tree(page: Page) {
  return page.getByTestId('structure-tree')
}

function cheese(page: Page) {
  return tree(page).getByRole('treeitem', { name: 'Cheese' })
}

function fruit(page: Page) {
  return tree(page).getByRole('treeitem', { name: 'Fruit & vegetables' })
}

async function openProducts(page: Page) {
  await login(page)
  await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
  await expect(cheese(page)).toBeVisible()
  await expect(fruit(page)).toBeVisible()
}

async function objectBody(page: Page, id: string) {
  const response = await page.request.get(`/v1/objects/${id}`)
  expect(response.ok(), await response.text()).toBeTruthy()
  return await response.json() as { groups?: Record<string, string | string[]>; seq?: number }
}

async function objectGroups(page: Page, id: string) {
  return (await objectBody(page, id)).groups ?? {}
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

async function facetCounts(page: Page, seq: number) {
  const response = await page.request.get(`/v1/catalogs/product/search?group=groups&per_page=250&wait_seq=${seq}`)
  expect(response.ok(), await response.text()).toBeTruthy()
  const body = await response.json() as { groups?: Array<{ key?: string; found?: number }> }
  const found = (token: string) => body.groups?.find((group) => group.key === token)?.found ?? 0
  return {
    bread: found('food:bread'),
    cheese: found('food:cheese'),
    fruit: found('food:fruit_vegetables'),
  }
}

async function searchFinds(page: Page, id: string, number: string, token: string, seq: number) {
  const filter = encodeURIComponent(`groups:=${token}`)
  const response = await page.request.get(`/v1/catalogs/product/search?q=${encodeURIComponent(number)}&filter=${filter}&per_page=10&wait_seq=${seq}`)
  expect(response.ok(), await response.text()).toBeTruthy()
  const body = await response.json() as { hits?: Array<{ id?: string }> }
  return (body.hits ?? []).some((hit) => hit.id === id)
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

async function holdShift(page: Page, target: Locator) {
  await page.keyboard.down('Shift')
  const box = await target.boundingBox()
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 8) + 3, { steps: 2 })
}

function countText(value: number) {
  return new Intl.NumberFormat('en', { maximumFractionDigits: 0 }).format(value)
}

test('add keeps nodes, shift move replaces them, counts follow, and undo restores the set', async ({ page }) => {
  test.setTimeout(180_000)
  await openProducts(page)
  const stamp = Date.now().toString().slice(-7)
  const number = `R339-${stamp}`
  const id = await createProduct(page, number)
  const before = await objectBody(page, id)
  const baseline = await facetCounts(page, before.seq ?? 0)

  const filter = mainTable(page).getByTestId('quick-filter')
  await filter.fill(number)
  await expect(rows(page)).toHaveCount(1, { timeout: 60_000 })
  const row = page.locator(`#object-row-${id}`)

  await dragOver(page, row, cheese(page))
  await expect(cheese(page)).toHaveAttribute('data-tree-drop', 'add')
  await page.mouse.up()
  await expect.poll(async () => objectGroups(page, id)).toEqual({ food: ['bread', 'cheese'] })

  await dragOver(page, row, fruit(page))
  await expect(fruit(page)).toHaveAttribute('data-tree-drop', 'add')
  await page.mouse.up()
  const placed = { food: ['bread', 'cheese', 'fruit_vegetables'] }
  await expect.poll(async () => objectGroups(page, id)).toEqual(placed)
  const placedBody = await objectBody(page, id)
  const seq = placedBody.seq ?? 0
  const counted = await facetCounts(page, seq)
  expect(counted.bread).toBe(baseline.bread)
  expect(counted.cheese).toBe(baseline.cheese + 1)
  expect(counted.fruit).toBe(baseline.fruit + 1)
  expect(await searchFinds(page, id, number, 'food:bread', seq)).toBe(true)
  expect(await searchFinds(page, id, number, 'food:cheese', seq)).toBe(true)
  expect(await searchFinds(page, id, number, 'food:fruit_vegetables', seq)).toBe(true)

  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(cheese(page)).toBeVisible({ timeout: 60_000 })
  await expect(fruit(page)).toBeVisible()
  await expect(cheese(page).locator('.tree-count')).toHaveText(countText(counted.cheese))
  await expect(fruit(page).locator('.tree-count')).toHaveText(countText(counted.fruit))

  await filter.fill(number)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await row.click()
  await waitDetailReady(page)
  const groups = page.getByTestId('detail-groups')
  await expect(groups).toContainText('Bread')
  await expect(groups).toContainText('Cheese')
  await expect(groups).toContainText('Fruit & vegetables')

  await dragOver(page, row, cheese(page))
  await holdShift(page, cheese(page))
  await expect(cheese(page)).toHaveAttribute('data-tree-drop', 'move')
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect.poll(async () => objectGroups(page, id)).toEqual({ food: 'cheese' })
  const moved = await objectBody(page, id)
  const movedSeq = moved.seq ?? 0
  expect(await searchFinds(page, id, number, 'food:cheese', movedSeq)).toBe(true)
  expect(await searchFinds(page, id, number, 'food:bread', movedSeq)).toBe(false)
  expect(await searchFinds(page, id, number, 'food:fruit_vegetables', movedSeq)).toBe(false)
  const afterMove = await facetCounts(page, movedSeq)
  expect(afterMove.bread).toBe(baseline.bread - 1)
  expect(afterMove.cheese).toBe(baseline.cheese + 1)
  expect(afterMove.fruit).toBe(baseline.fruit)
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)

  await row.click()
  await waitDetailReady(page)
  await expect(page.getByTestId('detail-groups')).toContainText('Cheese')
  await expect(page.getByTestId('detail-groups')).not.toContainText('Bread')
  await page.getByRole('button', { name: 'History' }).click()
  const history = page.getByTestId('history')
  const changed = history.locator('article').filter({ has: page.getByTestId('field-diff') }).first()
  await expect(changed).toBeVisible({ timeout: 60_000 })
  await expect(changed.locator('.diff-new')).toHaveText('Cheese')
  await changed.getByTestId('rollback').click()
  await expect.poll(async () => objectGroups(page, id)).toEqual(placed)
  await page.locator('.pane-tab').filter({ hasText: /^Product$/ }).click()
  await waitDetailReady(page)
  await expect(page.getByTestId('detail-groups')).toContainText('Fruit & vegetables')

  await page.getByRole('button', { name: 'Remove from group Fruit & vegetables' }).click()
  await expect.poll(async () => objectGroups(page, id)).toEqual({ food: ['bread', 'cheese'] })
  await expect(page.getByTestId('detail-groups')).toContainText('Bread')
  await expect(page.getByTestId('detail-groups')).toContainText('Cheese')
  await expect(page.getByTestId('detail-groups')).not.toContainText('Fruit & vegetables')
})
