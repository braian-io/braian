import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { mainTable } from './ui'

async function selectTwoProducts(page: Page) {
  await openSignedIn(page)
  await page.locator('nav.tabs').getByRole('button', { name: /^Products/ }).click()
  const table = mainTable(page)
  const list = table.getByTestId('object-row')
  await expect(list.first()).toBeVisible({ timeout: 60_000 })
  await list.nth(0).click()
  await list.nth(1).click({ modifiers: ['Shift'] })
  await expect(table.getByTestId('table-selection-count')).toHaveText('2 selected')
  return table
}

function isDryRunDelete(url: string, method: string) {
  return method === 'DELETE' && url.includes('dry_run=true')
}

test.describe('row 370 delete dialog counts', () => {
  test('disables delete while dry-run counts are still loading', async ({ page }) => {
    test.setTimeout(120_000)
    await selectTwoProducts(page)
    let releaseDryRun: () => void = () => undefined
    const dryRunGate = new Promise<void>((resolve) => {
      releaseDryRun = resolve
    })

    await page.route('**/v1/objects/**', async (route) => {
      const request = route.request()
      if (isDryRunDelete(request.url(), request.method())) {
        await dryRunGate
      }
      await route.continue()
    })

    try {
      await page.keyboard.press('Delete')
      const dialog = page.getByTestId('delete-object-dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog.getByTestId('confirm-delete-object')).toBeDisabled()
      await expect(dialog.getByTestId('delete-object-counts')).toContainText('Counting')
      releaseDryRun()
      await expect(dialog.getByTestId('confirm-delete-object')).toBeEnabled({ timeout: 20_000 })
      await expect(dialog.getByTestId('delete-object-counts')).toContainText('2 objects')
      await dialog.getByTestId('cancel-delete-object').click()
    } finally {
      await page.unroute('**/v1/objects/**').catch(() => undefined)
    }
  })

  test('shows a count error with Retry and keeps delete disabled on dry-run failure', async ({ page }) => {
    test.setTimeout(120_000)
    await selectTwoProducts(page)
    let failDryRun = true

    await page.route('**/v1/objects/**', async (route) => {
      const request = route.request()
      if (failDryRun && isDryRunDelete(request.url(), request.method())) {
        await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
        return
      }
      await route.continue()
    })

    try {
      await page.keyboard.press('Delete')
      const dialog = page.getByTestId('delete-object-dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog.getByTestId('delete-object-count-error')).toBeVisible({ timeout: 20_000 })
      await expect(dialog.getByTestId('confirm-delete-object')).toBeDisabled()
      failDryRun = false
      await dialog.getByTestId('delete-object-count-retry').click()
      await expect(dialog.getByTestId('delete-object-counts')).toContainText('2 objects', { timeout: 20_000 })
      await expect(dialog.getByTestId('confirm-delete-object')).toBeEnabled()
      await dialog.getByTestId('cancel-delete-object').click()
    } finally {
      await page.unroute('**/v1/objects/**').catch(() => undefined)
    }
  })
})