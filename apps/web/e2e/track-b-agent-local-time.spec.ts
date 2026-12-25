import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'

test.use({ timezoneId: 'Europe/Stockholm' })

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

test('agent timestamps use the browser local time zone', async ({ page }) => {
  test.setTimeout(120_000)
  const runId = '018f2000-0000-7000-8000-00000000b409'
  const createdAt = '2026-06-15T18:30:00Z'
  await login(page)

  await page.route(`**/v1/agent/runs/${runId}`, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: runId,
        title: 'local time run',
        status: 'done',
        mode: 'foreground',
        session_kind: 'own',
        hidden: false,
        tab_open: true,
        created_at: createdAt,
        updated_at: createdAt,
        messages: [],
        proposals: [],
      }),
    })
  })

  await page.route('**/v1/agent/runs', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = (await response.json()) as { runs?: Array<Record<string, unknown>> }
    const runs = body.runs ?? []
    runs.push({
      id: runId,
      title: 'local time run',
      status: 'done',
      mode: 'foreground',
      session_kind: 'own',
      hidden: false,
      tab_open: true,
      created_at: createdAt,
      updated_at: createdAt,
    })
    await route.fulfill({ response, json: { ...body, runs } })
  })

  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible()
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Agents table')
  await expect(page.getByTestId('command-palette').locator('.hit.on')).toContainText('Agents table')
  await page.keyboard.press('Enter')
  const agents = page.getByTestId('agents-table')
  await expect(agents).toBeVisible({ timeout: 30_000 })
  const row = agents.locator(`[data-row-id="${runId}"]`)
  await expect(row).toBeVisible()
  await expect(row).toContainText('2026-06-15 20:30')
  await expect(row).not.toContainText('2026-06-15 18:30')
  await row.click()
  const stamp = page.getByTestId('agent-created-at')
  await expect(stamp).toBeVisible({ timeout: 30_000 })
  await expect(stamp).toHaveText('2026-06-15 20:30')
  await expect(stamp).toHaveAttribute('dateTime', createdAt)
})
