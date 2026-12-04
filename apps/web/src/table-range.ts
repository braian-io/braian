/** 1-based search pages that cover inclusive indexes [start, end]. */
export function pagesCovering(start: number, end: number, pageSize: number): number[] {
  if (!Number.isFinite(start) || !Number.isFinite(end) || pageSize < 1 || end < start) return []
  const first = Math.floor(start / pageSize) + 1
  const last = Math.floor(end / pageSize) + 1
  const pages: number[] = []
  for (let page = first; page <= last; page += 1) pages.push(page)
  return pages
}

/** Inclusive index span from a shift anchor to the focused row. */
export function indexRange(anchor: number, index: number): { start: number; end: number } {
  const from = anchor < 0 ? index : anchor
  return { start: Math.min(from, index), end: Math.max(from, index) }
}

/**
 * Ids in index order for a shift range.
 * Null when any index is missing, so a caller does not commit a short selection.
 */
export function idsForIndexRange(
  rows: ReadonlyMap<number, { id: string }>,
  start: number,
  end: number,
): string[] | null {
  if (end < start) return []
  const ids: string[] = []
  for (let index = start; index <= end; index += 1) {
    const id = rows.get(index)?.id
    if (!id) return null
    ids.push(id)
  }
  return ids
}
