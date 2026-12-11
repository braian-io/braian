import { expect, type Page } from '@playwright/test'

/** Allowed-tree toggles open review on the click. The attribute table has no Save button. */
export async function saveAttributeTableDraft(page: Page) {
  const table = page.getByTestId('attribute-table')
  await expect(table.getByTestId('review-and-save')).toHaveCount(0)
  const review = page.getByTestId('review-loading').or(page.getByTestId('review-dialog'))
  await expect(async () => {
    await expect(review).toBeVisible()
  }).toPass({ timeout: 30_000 })
}