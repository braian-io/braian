import { expect, test, type Page } from '@playwright/test'
import { demoCredentials } from './demo'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
}

async function openPalette(page: Page) {
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  await expect(palette).toBeVisible()
  return palette
}

test('row360 merge profiles and runs are gone from Ctrl+K', async ({ page }) => {
  await login(page)
  await page.locator('nav.tabs').getByRole('button', { name: 'Catalogs' }).click()
  const catalogsTable = page.getByTestId('catalogs-table-chrome')
  await expect(catalogsTable).toBeVisible({ timeout: 60_000 })

  const palette = await openPalette(page)
  await page.getByTestId('palette-input').fill('merge')
  await expect(palette.locator('.hit').filter({ hasText: /merge profile/i })).toHaveCount(0)
  await expect(palette.locator('.hit').filter({ hasText: /ownership/i })).toHaveCount(0)
  await expect(palette.locator('.hit').filter({ hasText: /merge run/i })).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(palette).toHaveCount(0)

  await catalogsTable.locator('[data-testid="catalog-row"]').first().click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /merge/i })).toHaveCount(0)
  await page.keyboard.press('Escape')
})