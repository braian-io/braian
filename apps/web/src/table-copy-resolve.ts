import { BATCH_GET_LIMIT } from './batch'
import { copy } from './i18n'
import { uniqueNonEmpty } from './lib/unique'
import {
  collectMatchingIds,
  documentFromSearchHit,
  tableListRowCap,
  type SearchListPage,
} from './table-list-pages'
import type { TableCopyRow } from './table-copy-tsv'

export function tableCopyNeedsConfirm(count: number): boolean {
  return count > BATCH_GET_LIMIT
}

export function tableCopyConfirmMessage(count: number): string {
  return copy.copyTableTextConfirm.replace('{count}', String(count))
}

/** Load every chosen row from search pages when the table only had the first page in memory. */
export async function resolveTableCopyRows(input: {
  chosen: string[]
  known: TableCopyRow[]
  perPage: number
  loadPage: (page: number) => Promise<SearchListPage>
  mapHit: (hit: unknown) => TableCopyRow | null
  shouldAbort?: () => boolean
}): Promise<TableCopyRow[]> {
  const chosen = uniqueNonEmpty(input.chosen)
  if (chosen.length === 0) return []
  const cap = tableListRowCap(input.perPage)
  if (chosen.length > cap) {
    throw new Error(copy.copyTableTextTooMany.replace('{max}', String(cap)))
  }
  const byId = new Map(input.known.filter((row) => row.id).map((row) => [row.id, row]))
  const missing = () => chosen.some((id) => !byId.has(id))
  if (!missing()) return chosen.map((id) => byId.get(id)!)

  const { complete } = await collectMatchingIds({
    loadPage: input.loadPage,
    idFromHit: (hit) => {
      const row = input.mapHit(hit)
      if (row?.id) byId.set(row.id, row)
      return row?.id ?? idFromSearchHit(hit)
    },
    shouldAbort: input.shouldAbort,
  })
  if (!complete || missing()) {
    throw new Error(copy.copyTableTextIncomplete)
  }
  return chosen.map((id) => byId.get(id)!)
}

export function idFromSearchHit(hit: unknown): string {
  const doc = documentFromSearchHit(hit)
  if (!doc) return ''
  return String(doc.id ?? '')
}