import { expect, test, type Page } from '@playwright/test'
import { demoCredentials } from './demo'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('user-menu')).toBeVisible()
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function chooseLanguage(page: Page, query: string, command: string, language: string) {
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill(query)
  await page.getByTestId('command-palette').locator('.hit', { hasText: command }).first().click()
  await page.getByTestId('command-palette').locator('.hit', { hasText: language }).first().click()
  await expect(page.getByTestId('command-palette')).toHaveCount(0)
}

test('Ctrl+K switches the UI language and keeps it across reload', async ({ page }) => {
  await login(page)
  await expect(page.getByTestId('user-menu')).toHaveAttribute('aria-label', 'Account')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await chooseLanguage(page, 'Change language', 'Change language ›', 'Svenska')
  await expect(page.getByTestId('user-menu')).toHaveAttribute('aria-label', 'Konto')
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv')
  await page.getByTestId('user-menu').click()
  await expect(page.getByTestId('user-menu-language')).toContainText('Språk')
  await expect(page.getByTestId('user-menu-status')).toHaveText('Ansluten')
  await page.keyboard.press('Escape')

  await page.reload()
  await expect(page.getByTestId('user-menu')).toBeVisible()
  await expect(page.getByTestId('user-menu')).toHaveAttribute('aria-label', 'Konto')
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv')

  await chooseLanguage(page, 'Byt språk', 'Byt språk ›', 'English')
  await expect(page.getByTestId('user-menu')).toHaveAttribute('aria-label', 'Account')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('Swedish covers the main surfaces and English comes back', async ({ page }) => {
  await login(page)
  await expect(page.getByTestId('quick-filter').first()).toHaveAttribute('placeholder', 'Search')
  await expect(page.getByTestId('structure-tree')).toBeVisible()

  await chooseLanguage(page, 'Change language', 'Change language ›', 'Svenska')
  await expect(page.getByTestId('quick-filter').first()).toHaveAttribute('placeholder', 'Sök')

  await page.getByTestId('user-menu').click()
  await expect(page.getByTestId('user-menu-language')).toContainText('Språk')
  await expect(page.getByTestId('user-menu-trash')).toContainText('Papperskorg')
  await expect(page.getByTestId('user-menu-theme')).toContainText(/läge/)
  await page.keyboard.press('Escape')

  await page.getByTestId('structure-tree').getByRole('treeitem', { name: 'Cheese' }).click({ button: 'right' })
  const menu = page.getByTestId('context-menu')
  await expect(menu).toContainText('Lägg till underordnad')
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await expect(page.getByTestId('palette-input')).toHaveAttribute('placeholder', /Sök, öppna vyer/)
  await page.getByTestId('palette-input').fill('Öppna agent')
  await expect(page.getByTestId('command-palette').locator('.hit', { hasText: 'Öppna agent' }).first()).toContainText('Fråga agenten')
  await page.keyboard.press('Escape')

  await page.getByTestId('object-row').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Ta bort…' }).click()
  const dialog = page.getByTestId('delete-object-dialog')
  await expect(dialog).toContainText('Ta bort objekt')
  await expect(dialog.getByTestId('cancel-delete-object')).toHaveText('Avbryt')
  await expect(dialog.getByTestId('delete-object-counts')).toContainText(/Tar bort \d+ objekt/)
  await dialog.getByTestId('cancel-delete-object').click()
  await expect(dialog).toHaveCount(0)

  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.getByTestId('history')).toContainText('Tidsresa')

  await chooseLanguage(page, 'Byt språk', 'Byt språk ›', 'English')
  await expect(page.getByTestId('quick-filter').first()).toHaveAttribute('placeholder', 'Search')
  await expect(page.getByTestId('history')).toContainText('Time travel')
  await page.getByTestId('user-menu').click()
  await expect(page.getByTestId('user-menu-trash')).toContainText('Trash')
  await page.keyboard.press('Escape')
})
