import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { mainTable } from './ui'

const PAGE_SIZE = 100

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

test('a normal two-row selection still confirms and links only those rows', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
  await expect(cheese(page)).toBeVisible()
  const stamp = Date.now().toString().slice(-7)
  const prefix = `R351-N-${stamp}`
  const created: string[] = []
  for (const suffix of ['A', 'B']) {
    created.push(await createProduct(page, `${prefix}-${suffix}`))
  }
  const filter = products(page).getByTestId('quick-filter')
  await filter.fill(prefix)
  await expect(rows(page)).toHaveCount(2, { timeout: 60_000 })
  const list = rows(page)
  await list.nth(0).click()
  await list.nth(1).click({ modifiers: ['Shift'] })
  await dragOver(page, page.locator(`#object-row-${created[0]}`), cheese(page))
  await expect(page.getByTestId('link-drag-ghost')).toHaveText('Add 2 products to Cheese')
  await page.mouse.up()
  await expect(page.getByTestId('bulk-write-impact')).toHaveText('Add 2 products to Cheese?')
  await page.getByTestId('bulk-write-confirm-button').click()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  for (const id of created) {
    await expect.poll(async () => objectGroups(page, id)).toEqual({ food: ['bread', 'cheese'] })
  }
})