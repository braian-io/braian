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
