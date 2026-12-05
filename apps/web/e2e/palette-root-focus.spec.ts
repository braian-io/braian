import { expect, test, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { mainTable, setTheme } from './ui'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function openProducts(page: Page) {
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  await expect(mainTable(page)).toBeVisible()
}

async function openPaletteAndType(page: Page, text: string) {
  await page.keyboard.press('Control+k')
  await page.keyboard.type(text, { delay: 0 })
}

test.describe('palette root and first-key focus', () => {
  test('Ctrl+K after Select fields › returns to the root list, not Fields ›', async ({ page }) => {
    await login(page)
    await openProducts(page)
    await expect(page.getByText('Mature cheddar')).toBeVisible({ timeout: 60_000 })

    await page.keyboard.press('Control+k')
    await expect(page.getByTestId('command-palette')).toBeVisible()
    await page.getByTestId('palette-input').fill('Select fields')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('fields-mode')).toBeVisible()
    await expect(page.getByTestId('command-palette')).toHaveAttribute('data-fields-mode', 'true')

    // Ctrl+K must leave Fields › and open the root command list.
    await page.keyboard.press('Control+k')
    await expect(page.getByTestId('palette-input')).toBeVisible()
    await expect(page.getByTestId('fields-mode')).toHaveCount(0)
    await expect(page.getByTestId('command-palette')).not.toHaveAttribute('data-fields-mode', 'true')

    await page.getByTestId('palette-input').fill('Move column')
    const move = page.getByTestId('command-palette').getByRole('option').filter({ hasText: /Move column/i }).first()
    await expect(move).toBeVisible()
    await page.keyboard.press('Enter')
    // Root Enter must do something other than leave Fields stuck open.
    await expect(page.getByTestId('fields-mode')).toHaveCount(0)
  })

  test('Enter on a Ctrl+K command returns focus to the grid, not the page', async ({ page }) => {
    await login(page)
    await openProducts(page)
    const grid = mainTable(page).locator('.grid')
    await expect(grid).toBeVisible()
    await setTheme(page, 'dark')
    await grid.focus()
    await expect(grid).toBeFocused()
    await page.keyboard.press('Control+k')
    const palette = page.getByTestId('command-palette')
    await expect(palette).toBeVisible()
    await page.getByTestId('palette-input').fill('Light mode')
    await page.keyboard.press('Enter')
    await expect(palette).toHaveCount(0)
    await expect(grid).toBeFocused()
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
  })

  test('first character after Ctrl+K is not dropped', async ({ page }) => {
    await login(page)
    await openProducts(page)
    await expect(page.getByText('Mature cheddar')).toBeVisible({ timeout: 60_000 })

    // Deterministic: the Ctrl+K handler must leave #palette-input focused in the
    // same turn (flushSync) via the document-capture hotkey listener. Without that,
    // the evaluate sees no input yet and Playwright's later type() can still win the
    // race — which is why a plain press→type loop is only sporadically red under automation.
    const strings = ['catalog', 'Move column left', 'Light mode', 'Select fields']
    for (let round = 0; round < 8; round += 1) {
      const text = strings[round % strings.length]!
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('command-palette')).toHaveCount(0)
      await mainTable(page).focus()

      const sync = await page.evaluate(() => {
        const event = new KeyboardEvent('keydown', {
          key: 'k',
          code: 'KeyK',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        })
        document.dispatchEvent(event)
        const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')
        if (!input) return { focused: false, hasInput: false }
        return {
          focused: document.activeElement === input,
          hasInput: true,
        }
      })
      expect(sync.hasInput, `round ${round}: palette input missing after Ctrl+K (no flushSync)`).toBe(true)
      expect(sync.focused, `round ${round}: palette input not focused synchronously`).toBe(true)

      await page.keyboard.press('Escape')
      await expect(page.getByTestId('command-palette')).toHaveCount(0)
      await mainTable(page).focus()

      await openPaletteAndType(page, text)
      const input = page.getByTestId('palette-input')
      await expect(input).toBeVisible()
      await expect(input).toHaveValue(text)
      await page.keyboard.press('Escape')
    }
  })
})