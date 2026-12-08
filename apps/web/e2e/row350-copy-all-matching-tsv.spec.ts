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

async function rowTotal(table: Locator) {
  const text = await table.getByTestId('row-count').innerText()
  return Number(text.replace(/[^\d]/g, ''))
}

async function ensureFilteredProducts(page: Page, table: Locator, prefix: string, minimum: number) {
  const filter = table.getByTestId('quick-filter')
  await filter.fill(prefix)
  await expect.poll(async () => rowTotal(table)).toBeGreaterThanOrEqual(minimum)
  return rowTotal(table)
}

async function createProducts(page: Page, prefix: string, count: number) {
  const stamp = Date.now()
  for (let index = 0; index < count; index += 1) {
    const number = `${prefix}-${stamp}-${index}`
    const response = await page.request.post('/v1/catalogs/product/objects', {
      data: {
        type: 'product',
        groups: { food: 'bread' },
        values: { number, name: { en: number }, status: 'draft' },
      },
    })
    expect(response.ok(), await response.text()).toBeTruthy()
  }
}

async function selectAllMatching(page: Page, table: Locator, total: number) {
  await rows(page).first().click()
  await grid(page).focus()
  await page.keyboard.press('Control+a')
  const banner = table.getByTestId('select-all-matching')
  await expect(banner).toHaveText(`Select all ${total} matching`)
  await banner.click()
  await expect(table.getByTestId('table-selection-count')).toHaveText(`${total} selected`)
}

test('copy as table text after Select all matching includes every match, not only the first page', async ({ page }) => {
  test.setTimeout(180_000)
  await login(page)
  await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])

  const table = products(page)
  const prefix = `R350-${Date.now()}`
  await createProducts(page, prefix, PAGE_SIZE + 5)
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })

  const total = await ensureFilteredProducts(page, table, prefix, PAGE_SIZE + 1)
  expect(total).toBeGreaterThan(PAGE_SIZE)

  await selectAllMatching(page, table, total)
  await table.getByTestId('table-selection-copy').click()

  const text = await page.evaluate(() => navigator.clipboard.readText())
  const lines = text.trimEnd().split('\n')
  expect(lines.length).toBe(total + 1)
})