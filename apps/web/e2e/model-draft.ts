import { expect, type Page } from '@playwright/test'

export async function saveModelDraft(page: Page) {
  const saved = await page.request.post('/v1/catalogs/product/model/draft/save', { data: {} })
  expect(saved.ok(), await saved.text()).toBeTruthy()
  const body = (await saved.json()) as { seq?: number }
  return body.seq ?? 0
}

export async function waitIndexed(page: Page, seq: number) {
  if (seq <= 0) return
  const response = await page.request.get(`/v1/catalogs/product/search?q=*&per_page=1&wait_seq=${seq}`)
  expect(response.ok(), await response.text()).toBeTruthy()
}

export async function searchFound(page: Page, filter: string, seq: number) {
  const response = await page.request.get(
    `/v1/catalogs/product/search?q=*&filter=${encodeURIComponent(filter)}&per_page=1&wait_seq=${seq}`,
  )
  if (!response.ok()) return -1
  const body = (await response.json()) as { found?: number }
  return body.found ?? 0
}

export async function stageOperation(page: Page, operation: string, args: Record<string, unknown>) {
  const staged = await page.request.post('/v1/catalogs/product/model/draft/steps', { data: { operation, args } })
  expect(staged.ok(), await staged.text()).toBeTruthy()
}
