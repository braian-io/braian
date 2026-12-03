import { expect, test, type Locator, type Page } from '@playwright/test'
import { demoCredentials } from './demo'
import { mainTable, setTheme } from './ui'

async function login(page: Page) {
  const demo = demoCredentials()
  await page.goto('/')
  await page.getByTestId('email').fill(demo.email)
  await page.getByTestId('password').fill(demo.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByTestId('dock')).toBeVisible()
}

async function tabStopFrom(page: Page, trigger: Locator, direction: 1 | -1) {
  const handle = await trigger.elementHandle()
  if (!handle) throw new Error('missing tab trigger')
  return page.evaluateHandle(({ triggerEl, direction: step }) => {
    if (!(triggerEl instanceof HTMLElement)) return null
    const stops = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => {
      if (el.getClientRects().length === 0) return false
      if (el.closest('[inert], [aria-hidden="true"]')) return false
      return true
    })
    const index = stops.indexOf(triggerEl)
    return index >= 0 ? (stops[index + step] ?? null) : null
  }, { triggerEl: handle, direction })
}

async function highlightedRing(menu: Locator) {
  const item = menu.locator('[data-highlighted]').first()
  await expect(item).toBeVisible()
  return item.evaluate((element) => {
    const style = getComputedStyle(element)
    const shadow = style.boxShadow
    const outline = style.outlineStyle
    const outlineWidth = Number.parseFloat(style.outlineWidth)
    const hasRing =
      (outline !== 'none' && outlineWidth > 0)
      || (shadow !== 'none' && shadow.includes('2px'))
    return { outline, outlineWidth, boxShadow: shadow, hasRing }
  })
}

async function expectFocusIs(expected: Awaited<ReturnType<typeof tabStopFrom>>, message: string) {
  const match = await expected.evaluate((el) => el === document.activeElement)
  const onBody = await expected.evaluate(() => document.activeElement === document.body || document.activeElement === document.documentElement)
  expect(onBody, `${message}: focus is not on body`).toBe(false)
  expect(match, message).toBe(true)
}

test.describe('row 219 menu Tab and focus ring', () => {
  test('Tab closes the account menu onto the next tab stop', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    const userMenu = page.getByTestId('user-menu')
    await userMenu.focus()
    const expected = await tabStopFrom(page, userMenu, 1)
    expect(await expected.evaluate((el) => el !== null), 'account button has a following tab stop').toBe(true)
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('user-menu-content')).toBeVisible()
    await expect(page.getByTestId('user-menu-theme')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('user-menu-content')).toHaveCount(0)
    await expectFocusIs(expected, 'Tab from the account menu focuses the next tab stop')
  })

  test('context menu highlighted item shows a focus ring only from the keyboard', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    const table = mainTable(page)
    const row = table.getByTestId('object-row').filter({ hasText: 'PROD-CHEDDAR' }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(page, theme)
      await row.click({ button: 'right' })
      const menu = page.getByTestId('context-menu')
      await expect(menu).toBeVisible()
      await menu.getByRole('menuitem').first().hover()
      const hover = await highlightedRing(menu)
      expect(hover.hasRing, `hover must not show a focus ring (${theme}): ${JSON.stringify(hover)}`).toBe(false)
      await page.keyboard.press('ArrowDown')
      const ring = await highlightedRing(menu)
      expect(ring.hasRing, `context menu ring (${theme}): ${JSON.stringify(ring)}`).toBe(true)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
  })

  test('workspace tab menu is a keyboard menu and Tab moves to the next stop', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    const tab = page.locator('nav.tabs .tab.active').first()
    await expect(tab).toBeVisible()
    const expected = await tabStopFrom(page, tab, 1)
    expect(await expected.evaluate((el) => el !== null), 'workspace tab has a following tab stop').toBe(true)
    const box = await tab.boundingBox()
    if (!box) throw new Error('missing workspace tab box')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
    const menu = page.getByTestId('workspace-menu')
    await expect(menu).toBeVisible()
    await expect(menu).toHaveAttribute('role', 'menu')
    const items = menu.getByRole('menuitem')
    await expect(items).toHaveCount(3)
    await page.keyboard.press('ArrowDown')
    await expect(items.nth(1)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(menu).toHaveCount(0)
    await expectFocusIs(expected, 'Tab from the workspace menu focuses the next tab stop')
  })

  test('Shift+Tab from the workspace tab menu focuses the previous tab stop', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    const tab = page.locator('nav.tabs .tab.active').first()
    await expect(tab).toBeVisible()
    const expected = await tabStopFrom(page, tab, -1)
    expect(await expected.evaluate((el) => el !== null), 'workspace tab has a previous tab stop').toBe(true)
    const box = await tab.boundingBox()
    if (!box) throw new Error('missing workspace tab box')
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
    const menu = page.getByTestId('workspace-menu')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Shift+Tab')
    await expect(menu).toHaveCount(0)
    await expectFocusIs(expected, 'Shift+Tab from the workspace menu focuses the previous tab stop')
  })

  test('the view ⋯ menu is a keyboard menu', async ({ page }) => {
    test.setTimeout(120_000)
    await login(page)
    await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
    const table = mainTable(page)
    await table.locator('.grid').focus()
    const trigger = page.locator('section.pane.focused').getByTestId('view-menu')
    await expect(trigger).toBeVisible()
    await trigger.focus()
    await trigger.click()
    const menu = page.getByTestId('context-menu')
    await expect(menu).toBeVisible()
    const items = menu.getByRole('menuitem')
    expect(await items.count()).toBeGreaterThan(0)
    await page.keyboard.press('ArrowDown')
    const role = await page.evaluate(() => document.activeElement?.getAttribute('role'))
    expect(role).toBe('menuitem')
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
  })
})