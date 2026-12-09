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

test('copy as table text after Select all matching includes every match, not only the first page', async ({ page }) => {
  test.setTimeout(300_000)
  await login(page)
  await expect(rows(page).first()).toBeVisible({ timeout: 60_000 })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])

  const table = products(page)
  const total = await ensureAtLeast(page, table, PAGE_SIZE + 1)
  await selectAllMatching(page, table)

  await table.getByTestId('table-selection-copy').click()
  const confirm = page.getByTestId('bulk-write-confirm')
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.getByTestId('bulk-write-confirm-button').click()
  }

  await expect.poll(async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText())
    return text.trimEnd().split('\n').length
  }, { timeout: 120_000 }).toBe(total + 1)
})