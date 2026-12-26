import { expect, type Locator, type Page } from '@playwright/test'

export const PRODUCT_TYPE_ID = '018f0000-0000-7000-8000-000000000200'
export const ARTICLE_TYPE_ID = '018f0000-0000-7000-8000-000000000201'
export const SUPPLIER_TYPE_ID = '018f0000-0000-7000-8000-000000000202'

export const columns = ['number', 'name', 'status']

export function objectTable(
  id: string,
  title: string,
  typeId: string,
  typeKey: string,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    type: 'object_table',
    title,
    pane: 'center',
    position: 0,
    state: { columns, sort: 'number', object_type: typeId, type_key: typeKey, ...extra },
  }
}

export async function createWorkspace(
  page: Page,
  name: string,
  layout: Record<string, unknown>,
  views: Array<Record<string, unknown>>,
) {
  const workspaceId = crypto.randomUUID()
  const created = await page.request.post('/v1/workspaces', {
    data: {
      id: workspaceId,
      name: `${name} ${workspaceId.slice(0, 8)}`,
      locked: false,
      share_token: `${name.toLowerCase().replace(/\s+/g, '-')}-${workspaceId.slice(0, 8)}`,
      layout,
    },
  })
  expect(created.ok(), `create workspace ${created.status()}`).toBeTruthy()
  for (const view of views) {
    const response = await page.request.post('/v1/views', {
      data: { ...view, workspace_id: workspaceId },
    })
    expect(response.ok(), `create view ${String(view.title)} ${response.status()}`).toBeTruthy()
  }
  return { workspaceId, name: `${name} ${workspaceId.slice(0, 8)}` }
}

export async function openWorkspace(page: Page, name: RegExp) {
  await page.reload()
  await expect(page.getByTestId('workspace')).toBeVisible({ timeout: 60_000 })
  await page.locator('nav.tabs').getByRole('button', { name }).click()
}

/** The table can be visible before the first search response paints its rows. */
export async function waitForRows(target: Locator, timeout = 30_000) {
  await expect
    .poll(async () => target.getByTestId('object-row').count(), {
      message: 'object table rows',
      timeout,
    })
    .toBeGreaterThan(0)
}

export async function openSourceMenu(page: Page, target: Locator) {
  await target.hover()
  await target.getByTestId('view-menu').click()
  await page.getByTestId('context-menu').getByRole('menuitem', { name: 'Select source' }).click()
  const palette = page.getByTestId('command-palette')
  await expect(palette).toBeVisible()
  return palette
}
