/** Same page cap as Select all matching in object tables. */
export const TABLE_LIST_MAX_PAGES = 500

export function tableListRowCap(perPage: number): number {
  return TABLE_LIST_MAX_PAGES * Math.max(1, perPage)
}

export type SearchListPage = { found?: number; hits?: unknown[] }

export function documentFromSearchHit(hit: unknown): Record<string, unknown> | null {
  if (!hit || typeof hit !== 'object') return null
  const record = hit as Record<string, unknown>
  const doc = record.document
  if (doc && typeof doc === 'object') return doc as Record<string, unknown>
  return record
}

/** Walk search pages in sort order and collect unique ids. */
export async function collectMatchingIds(options: {
  loadPage: (page: number) => Promise<SearchListPage>
  idFromHit: (hit: unknown) => string
  shouldAbort?: () => boolean
  maxPages?: number
}): Promise<{ ids: string[]; found: number; complete: boolean }> {
  const maxPages = options.maxPages ?? TABLE_LIST_MAX_PAGES
  const ids: string[] = []
  const seen = new Set<string>()
  let page = 1
  let total = Number.POSITIVE_INFINITY
  while (page <= maxPages && ids.length < total) {
    if (options.shouldAbort?.()) return { ids, found: total, complete: false }
    const body = await options.loadPage(page)
    if (options.shouldAbort?.()) return { ids, found: total, complete: false }
    total = Number(body.found ?? ids.length)
    const hits = body.hits ?? []
    let added = 0
    for (const hit of hits) {
      const id = options.idFromHit(hit).trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      ids.push(id)
      added += 1
    }
    if (added === 0) break
    page += 1
  }
  const found = Number.isFinite(total) ? total : ids.length
  const complete = ids.length >= found && page <= maxPages + 1
  return { ids, found, complete }
}