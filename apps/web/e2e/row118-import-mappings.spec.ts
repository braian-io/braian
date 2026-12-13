import { execFileSync } from 'node:child_process'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { MASTER_CATALOG_ID } from './catalog-products-fixture'
import { demoCredentials } from './demo'
import { openSignedIn } from './session'
import { ensureNoAgentTabs, waitForLayoutReady } from './ui'

const OTHER_EDITOR = {
  email: 'e2e-import-other@braian.local',
  password: demoCredentials().password,
}

function ensureOtherEditorUser() {
  const url = process.env.DATABASE_URL
  if (!url) return
  const demo = demoCredentials()
  const email = demo.email.replace(/'/g, "''")
  const otherEmail = OTHER_EDITOR.email.replace(/'/g, "''")
  const insertSql = [
    'WITH demo AS (',
    `SELECT password_hash FROM users WHERE email = '${email}' LIMIT 1`,
    '),',
    'ins AS (',
    'INSERT INTO principals (id, kind, name)',
    "SELECT gen_random_uuid(), 'human', 'E2E Import Other'",
    `WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = '${otherEmail}')`,
    'RETURNING id',
    ')',
    'INSERT INTO users (id, principal_id, email, password_hash, role, display_name)',
    `SELECT gen_random_uuid(), ins.id, '${otherEmail}', demo.password_hash, 'editor', 'E2E Import Other'`,
    'FROM demo, ins',
    'ON CONFLICT (email) DO NOTHING',
  ].join(' ')
  const syncSql = [
    'UPDATE users u',
    'SET password_hash = demo.password_hash, role = \'editor\', display_name = \'E2E Import Other\'',
    `FROM (SELECT password_hash FROM users WHERE email = '${email}' LIMIT 1) demo`,
    `WHERE u.email = '${otherEmail}'`,
  ].join(' ')
  execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-c', insertSql, '-c', syncSql, url], { stdio: 'pipe' })
}

async function openOtherSignedIn(context: BrowserContext) {
  const login = await context.request.post('/v1/login', {
    data: { email: OTHER_EDITOR.email, password: demoCredentials().password },
  })
  expect(login.ok(), await login.text()).toBeTruthy()
  const otherPage = await context.newPage()
  await otherPage.goto('/')
  await expect(otherPage.getByTestId('user-menu')).toBeVisible()
  await expect(otherPage.getByTestId('workspace')).toBeVisible()
  return otherPage
}

const csv = {
  name: 'row118-items.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from('number,name\nR118-1,Lamp\n'),
}

async function login(page: Page) {
  await openSignedIn(page)
  await expect(page.getByTestId('workspace')).toBeVisible()
  await waitForLayoutReady(page)
  await ensureNoAgentTabs(page)
}

async function openImport(page: Page) {
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Import file')
  await page.getByTestId('command-palette').locator('[data-value="import:file"]').click()
  await expect(page.getByTestId('import-screen')).toBeVisible()
  await page.getByTestId('import-file').setInputFiles(csv)
  await expect(page.getByTestId('import-mapping')).toBeVisible({ timeout: 60_000 })
  const type = page.getByTestId('import-type')
  if ((await type.inputValue()) === '') await type.selectOption('product')
  await expect(page.getByTestId('import-save-mapping')).toBeEnabled()
}

async function mapColumn(page: Page, index: number, query: string) {
  const button = page.getByTestId(`import-target-${index}`)
  const label = (await button.innerText()).trim()
  if (label !== 'Choose a field' && new RegExp(query, 'i').test(label)) return
  await button.click()
  const picker = page.getByTestId('import-field-mode')
  await expect(picker).toBeVisible()
  await picker.getByTestId('import-field-mode-input').fill(query)
  const row = picker.locator('[data-testid^="import-field-row-"]').filter({ hasText: new RegExp(query, 'i') })
  await expect(row.first()).toBeVisible()
  await row.first().click()
  await expect(picker).toBeHidden()
}

async function pinImportMappingsToProductCatalog(page: Page) {
  let workspaces = (await (await page.request.get('/v1/workspaces')).json()) as {
    workspaces?: Array<{ id: string }>
  }
  let workspaceId = workspaces.workspaces?.[0]?.id
  if (!workspaceId) {
    workspaceId = crypto.randomUUID()
    const created = await page.request.post('/v1/workspaces', {
      data: {
        id: workspaceId,
        name: 'E2E import mappings',
        locked: false,
        share_token: `user-e2e-mappings-${workspaceId.slice(0, 8)}`,
        layout: { type: 'tabs', views: [], active: 0 },
      },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    await page.reload()
    await expect(page.getByTestId('user-menu')).toBeVisible()
    workspaces = (await (await page.request.get('/v1/workspaces')).json()) as {
      workspaces?: Array<{ id: string }>
    }
    workspaceId = workspaces.workspaces?.[0]?.id
  }
  expect(workspaceId).toBeTruthy()
  await openImportMappingsTable(page)
  const detail = (await (await page.request.get(`/v1/workspaces/${workspaceId}`)).json()) as {
    views?: Array<{
      id: string
      type: string
      title?: string
      pane?: string
      position?: number
      state?: Record<string, unknown>
    }>
  }
  const view = detail.views?.find((item) => item.type === 'import_mappings')
  expect(view?.id).toBeTruthy()
  const saved = await page.request.post('/v1/views', {
    data: {
      id: view!.id,
      workspace_id: workspaceId,
      type: 'import_mappings',
      title: view!.title ?? 'Import mappings',
      pane: view!.pane ?? 'main',
      position: view!.position ?? 0,
      state: { ...(view!.state ?? {}), catalogOverride: { catalogId: MASTER_CATALOG_ID } },
    },
  })
  expect(saved.ok(), await saved.text()).toBeTruthy()
  await page.reload()
  await expect(page.getByTestId('user-menu')).toBeVisible()
  await page.locator('.pane-tab').filter({ hasText: 'Import mappings' }).first().click()
  await expect(page.getByTestId('import-mappings')).toBeVisible()
}

async function openImportMappingsTable(page: Page) {
  const mappingsLoaded = page.waitForResponse(
    (response) => response.url().includes('/v1/catalogs/product/import-mappings') && response.request().method() === 'GET',
  )
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await page.getByTestId('palette-input').fill('Import mappings')
  await page.getByTestId('command-palette').locator('[data-value="import:mappings"]').click()
  const response = await mappingsLoaded
  expect(response.ok()).toBeTruthy()
  const table = page.getByTestId('import-mappings')
  await expect(table).toBeVisible()
  await waitForLayoutReady(page)
  return table
}

async function closeImport(page: Page) {
  await page.getByTestId('import-screen').getByRole('button', { name: 'Close' }).click()
  const confirm = page.getByTestId('import-confirm')
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: 'Yes' }).click()
  await expect(page.getByTestId('import-screen')).toHaveCount(0)
}

test('saved import mappings can be listed, renamed, reapplied and deleted', async ({ page }) => {
  test.setTimeout(180_000)
  const name = `Row 118 ${Date.now().toString().slice(-6)}`
  const renamed = `${name} renamed`
  await login(page)
  await openImport(page)

  await page.getByTestId('import-save-mapping').click()
  const dialog = page.getByTestId('import-save-mapping-dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('import-save-mapping-name').fill(name)
  await dialog.getByTestId('import-save-mapping-submit').click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('import-mapping-saved')).toHaveText(`Saved as ${name}.`)
  await expect(page.getByTestId('import-saved-mapping-status')).toHaveText(`Using saved mapping ${name}.`)
  await expect(page.getByTestId('import-saved-mapping').locator('option:checked')).toHaveText(name)

  await closeImport(page)
  await page.keyboard.press('Control+k')
  await page.getByTestId('palette-input').fill('Import mappings')
  await page.getByTestId('command-palette').locator('[data-value="import:mappings"]').click()
  const table = page.getByTestId('import-mappings')
  await expect(table).toBeVisible()
  await expect(table).toContainText('Source')
  await expect(table).toContainText('Created by')
  await expect(table).toContainText('Updated')
  const row = table.locator('.standard-grid-row').filter({ hasText: name })
  await expect(row).toBeVisible()
  await waitForLayoutReady(page)
  await ensureNoAgentTabs(page)
  const listed = (await (await page.request.get('/v1/catalogs/product/import-mappings')).json()) as {
    mappings?: Array<{ id: string; name: string }>
  }
  const mappingId = listed.mappings?.find((item) => item.name === name)?.id
  expect(mappingId).toBeTruthy()
  const patch = page.waitForResponse(
    (response) => response.url().includes(`/v1/catalogs/product/import-mappings/${mappingId}`) && response.request().method() === 'PATCH',
  )
  const renamedRes = await page.request.patch(`/v1/catalogs/product/import-mappings/${mappingId}`, { data: { name: renamed } })
  expect(renamedRes.ok()).toBeTruthy()
  expect((await patch).ok()).toBeTruthy()
  await expect.poll(async () => (await row.locator('[data-column="name"]').innerText()).trim()).toBe(renamed)

  await openImport(page)
  await expect(page.getByTestId('import-saved-mapping-status')).toHaveText(`Using saved mapping ${renamed}.`)
  await expect(page.getByTestId('import-saved-mapping').locator('option:checked')).toHaveText(renamed)
  const applied = page.waitForResponse(
    (response) => response.url().includes('/saved-mapping') && response.request().method() === 'POST',
  )
  await page.getByTestId('import-saved-mapping').selectOption('')
  const response = await applied
  expect(response.ok()).toBeTruthy()
  expect(response.request().postDataJSON()).toEqual({ mapping_id: null })
  await expect(page.getByTestId('import-saved-mapping-status')).toHaveText('Manual mapping.')
  await expect(page.getByTestId('import-saved-mapping')).toHaveValue('')

  await closeImport(page)
  await page.locator('.pane-tab').filter({ hasText: 'Import mappings' }).first().click()
  const again = table.locator('.standard-grid-row').filter({ hasText: renamed })
  await expect(again).toBeVisible()
  await again.getByRole('button', { name: `Delete ${renamed}` }).click()
  const confirm = page.getByTestId('import-mapping-delete')
  await expect(confirm).toBeVisible()
  await expect(confirm.locator('input')).toHaveCount(0)
  await confirm.getByTestId('confirm-delete-mapping').click()
  await expect(confirm).toBeHidden()
  await expect(table.locator('.standard-grid-row').filter({ hasText: renamed })).toHaveCount(0)
})

test.describe('import mappings backlog 366', () => {
  test('switching saved mapping B replaces mapping A columns completely', async ({ page }) => {
    test.setTimeout(180_000)
    const stamp = Date.now().toString().slice(-6)
    const nameA = `Row 118A ${stamp}`
    const nameB = `Row 118B ${stamp}`
    const csv = {
      name: `row118ab-${stamp}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from('number,name,extra\nR118-A,Chair,Soft\n'),
    }

    await login(page)
    await page.keyboard.press('Control+k')
    await page.getByTestId('palette-input').fill('Import file')
    await page.getByTestId('command-palette').locator('[data-value="import:file"]').click()
    await expect(page.getByTestId('import-screen')).toBeVisible()
    await page.getByTestId('import-file').setInputFiles(csv)
    await expect(page.getByTestId('import-mapping')).toBeVisible({ timeout: 60_000 })
    const importType = page.getByTestId('import-type')
    if ((await importType.inputValue()) === '') await importType.selectOption('product')
    await mapColumn(page, 0, 'number')
    await mapColumn(page, 1, 'name')
    await mapColumn(page, 2, 'description')
    await expect(page.getByTestId('import-save-mapping')).toBeEnabled()
    await page.getByTestId('import-save-mapping').click()
    const saveA = page.getByTestId('import-save-mapping-dialog')
    await saveA.getByTestId('import-save-mapping-name').fill(nameA)
    await saveA.getByTestId('import-save-mapping-submit').click()
    await expect(page.getByTestId('import-saved-mapping').locator('option:checked')).toHaveText(nameA)

    await mapColumn(page, 2, 'status')
    await expect(page.getByTestId('import-save-mapping')).toBeEnabled()
    await page.getByTestId('import-save-mapping').click()
    const saveB = page.getByTestId('import-save-mapping-dialog')
    await saveB.getByTestId('import-save-mapping-name').fill(nameB)
    await saveB.getByTestId('import-save-mapping-submit').click()
    await expect(page.getByTestId('import-saved-mapping').locator('option:checked')).toHaveText(nameB)

    await page.getByTestId('import-saved-mapping').selectOption({ label: nameA })
    await expect(page.getByTestId('import-saved-mapping-status')).toHaveText(`Using saved mapping ${nameA}.`)
    await expect(page.locator('.import-aria')).toContainText(/description/i)

    await page.getByTestId('import-saved-mapping').selectOption({ label: nameB })
    await expect(page.getByTestId('import-saved-mapping-status')).toHaveText(`Using saved mapping ${nameB}.`)
    await expect(page.locator('.import-aria')).toContainText(/status/i)
    await expect(page.locator('.import-aria')).not.toContainText(/description/i)

    await closeImport(page)
  })

  test('a non-owner cannot rename or delete someone else mapping', async ({ browser, page }) => {
    test.setTimeout(180_000)
    ensureOtherEditorUser()
    const stamp = Date.now().toString().slice(-6)
    const name = `Row 118 owner ${stamp}`
    await login(page)
    await openImport(page)
    await page.getByTestId('import-save-mapping').click()
    const dialog = page.getByTestId('import-save-mapping-dialog')
    await dialog.getByTestId('import-save-mapping-name').fill(name)
    await dialog.getByTestId('import-save-mapping-submit').click()
    await expect(dialog).toBeHidden()

    const listed = (await (await page.request.get('/v1/catalogs/product/import-mappings')).json()) as {
      mappings?: Array<{ id?: string; name?: string }>
    }
    const mappingId = listed.mappings?.find((row) => row.name === name)?.id
    expect(mappingId).toBeTruthy()

    await closeImport(page)

    const otherContext = await browser.newContext({
      baseURL: process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000',
    })
    try {
      const otherPage = await openOtherSignedIn(otherContext)

      const deniedPatch = await otherPage.request.patch(`/v1/catalogs/product/import-mappings/${mappingId}`, {
        data: { name: 'Taken' },
      })
      expect(deniedPatch.status()).toBe(403)
      const deniedDelete = await otherPage.request.delete(`/v1/catalogs/product/import-mappings/${mappingId}`)
      expect(deniedDelete.status()).toBe(403)

      await pinImportMappingsToProductCatalog(otherPage)
      const listedForOther = (await (await otherPage.request.get('/v1/catalogs/product/import-mappings')).json()) as {
        mappings?: Array<{ id?: string; can_edit?: boolean }>
      }
      const otherRow = listedForOther.mappings?.find((row) => row.id === mappingId)
      expect(otherRow?.can_edit).toBe(false)

      const row = otherPage.getByTestId('import-mappings').locator('.standard-grid-row').filter({ hasText: name })
      await expect(row).toBeVisible()
      await expect(row.getByRole('button', { name: `Delete ${name}` })).toHaveCount(0)
      await row.locator('[data-column="name"]').dblclick()
      await expect(otherPage.getByTestId('standard-cell-editor')).toHaveCount(0)
    } finally {
      await otherContext.close().catch(() => undefined)
      try {
        await page.request.delete(`/v1/catalogs/product/import-mappings/${mappingId}`)
      } catch {
        // The isolated database is dropped after this file.
      }
    }
  })
})
