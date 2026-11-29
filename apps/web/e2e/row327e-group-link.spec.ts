import { expect, test, type Page } from '@playwright/test'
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
  const body = await response.json() as { groups?: Record<string, string> }
  return body.groups ?? {}
}

test('add to group from the selection bar and menu, with confirm, cancel, and History undo', async ({ page }) => {
  test.setTimeout(180_000)
  const table = await openProducts(page)
  const stamp = Date.now().toString().slice(-7)
  const prefix = `R327E-${stamp}`
  const created: string[] = []
  for (const suffix of ['A', 'B']) {
    const response = await page.request.post('/v1/objects', {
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
  await page.getByRole('menuitem', { name: 'Add to group…' }).click()
  await expect(page.getByTestId('add-to-group-dialog')).toBeVisible()
  await page.getByTestId('add-to-group-choice').selectOption('food:cheese')
  await page.getByTestId('add-to-group-apply').click()
  await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
  await expect.poll(async () => objectGroups(page, created[0]!)).toEqual({ food: 'cheese' })

  await list.nth(1).click({ modifiers: ['Shift'] })
  await expect(table.getByTestId('table-selection-add-to-group')).toBeVisible()
  await table.getByTestId('table-selection-add-to-group').click()
  await page.getByTestId('add-to-group-choice').selectOption('food:cheese')
  await page.getByTestId('add-to-group-apply').click()
  await expect(page.getByTestId('bulk-write-impact')).toHaveText('Add 2 products to Cheese?')
  await page.getByTestId('bulk-write-confirm').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId('bulk-write-confirm')).toHaveCount(0)
  await expect.poll(async () => objectGroups(page, created[1]!)).toEqual({ food: 'bread' })

  await table.getByTestId('table-selection-add-to-group').click()
  await page.getByTestId('add-to-group-apply').click()
  await page.getByTestId('bulk-write-confirm-button').click()
  await expect(page.getByTestId('add-to-group-dialog')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
  await expect.poll(() => openProposalIds(page)).toEqual(beforeProposals)
  for (const id of created) {
    await expect.poll(async () => objectGroups(page, id)).toEqual({ food: 'cheese' })
  }

  await page.locator(`#object-row-${created[0]}`).click()
  await waitDetailReady(page)
  await page.getByRole('button', { name: 'History' }).click()
  const history = page.getByTestId('history')
  const changed = history.locator('article').filter({ has: page.getByTestId('field-diff') }).first()
  await expect(changed).toBeVisible({ timeout: 60_000 })
  await expect(changed.getByTestId('field-diff')).toContainText('Group')
  await expect(changed.locator('.diff-new')).toHaveText('Cheese')
  await changed.getByTestId('rollback').click()
  await expect.poll(async () => objectGroups(page, created[0]!)).toEqual({ food: 'bread' })
})

test('link selected rows from the bar and menu with bulk confirm and cancel', async ({ page }) => {
  test.setTimeout(180_000)
  const table = await openProducts(page)
  const stamp = Date.now().toString().slice(-7)
  const prefix = `R327E-L-${stamp}`
  const articleNumber = `${prefix}-ART`
  const articleResponse = await page.request.post('/v1/objects', {
    data: {
      type: 'article',
      values: { number: articleNumber, name: { en: articleNumber }, status: 'draft' },
    },
  })
  expect(articleResponse.ok(), await articleResponse.text()).toBeTruthy()
  const created: string[] = []
  for (const suffix of ['A', 'B']) {
    const response = await page.request.post('/v1/objects', {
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
  await picker.getByPlaceholder('Search name or number…').fill(articleNumber)
  await expect(picker.getByRole('option').filter({ hasText: articleNumber })).toBeVisible({ timeout: 60_000 })
  await picker.getByRole('option').filter({ hasText: articleNumber }).first().click()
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
  await picker.getByPlaceholder('Search name or number…').fill(articleNumber)
  await picker.getByRole('option').filter({ hasText: articleNumber }).first().click()
  await page.getByTestId('link-create-confirm').click()
  await page.getByTestId('bulk-write-confirm-button').click()
  await expect(page.getByTestId('link-create-dialog')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
})