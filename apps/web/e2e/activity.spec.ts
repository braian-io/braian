import { expect, test, type Page } from '@playwright/test'
import { openSignedIn } from './session'
import { waitDetailReady } from './ui'

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
}

async function command(page: Page, query: string) {
  await page.keyboard.press('Control+K')
  const palette = page.getByTestId('command-palette')
  const input = palette.getByTestId('palette-input')
  await expect(input).toBeVisible()
  await input.fill(query)
  await expect(palette.getByRole('option', { name: new RegExp(`^${query}`) }).first()).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(palette).toHaveCount(0)
}

test('activity lists a real edit, filters, opens the object, and shows local time', async ({ page }) => {
  test.setTimeout(180_000)
  const failures: string[] = []
  page.on('response', (response) => {
    const status = response.status()
    if (status >= 400) failures.push(`${status} ${response.url()}`)
  })
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text())
  })

  const stamp = Date.now().toString(36)
  const key = `ACT-${stamp}`
  const name = `Activity chair ${stamp}`

  await login(page)
  const created = await page.request.post('/v1/catalogs/product/objects', {
    data: {
      type: 'product',
      groups: { food: 'bread' },
      values: { number: key, name: { en: name, sv: name }, status: 'draft' },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const object = (await created.json()) as { id: string; version?: number }
  const latest = await page.request.get(`/v1/catalogs/product/objects/${object.id}`)
  expect(latest.ok(), await latest.text()).toBeTruthy()
  const current = (await latest.json()) as { version?: number }

  const patched = await page.request.patch(`/v1/catalogs/product/objects/${object.id}`, {
    headers: { 'If-Match': String(current.version ?? object.version ?? 0) },
    data: { values: { name: { en: `${name} edited`, sv: `${name} edited` } } },
  })
  expect(patched.ok(), await patched.text()).toBeTruthy()

  await command(page, 'Open my activity')
  const view = page.getByTestId('activity-view')
  await expect(view).toBeVisible()
  const edited = view.getByTestId('activity-row').filter({ hasText: `${name} edited` }).first()
  await expect(edited).toBeVisible()
  await expect(edited.getByTestId('activity-when')).toHaveText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)

  await view.getByTestId('activity-kind').selectOption('edit')
  await expect(view.getByTestId('activity-row').filter({ hasText: `${name} edited` }).first()).toBeVisible()
  await view.getByTestId('activity-kind').selectOption('delete')
  await expect(view.getByTestId('activity-row').filter({ hasText: `${name} edited` })).toHaveCount(0)

  await view.getByTestId('activity-kind').selectOption('')
  await view.getByTestId('activity-catalog').selectOption('product')
  await expect(view.getByTestId('activity-row').filter({ hasText: `${name} edited` }).first()).toBeVisible()
  await view.getByTestId('activity-search').fill(key)
  const row = view.getByTestId('activity-row').filter({ hasText: key }).first()
  await expect(row).toBeVisible()
  await row.click()
  await waitDetailReady(page)
  await expect(page.getByTestId('object-detail')).toContainText(`${name} edited`)

  expect(failures, failures.join('\n')).toEqual([])
})
