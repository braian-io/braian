import type { QueryClient } from '@tanstack/react-query'
import { objectIdFromLive, liveOperation } from './activity'
import { isHopPath } from './column-prefs'
import { clearObjectGone, objectQueryGone } from './object-gone'

/** Debounce before refreshing a search list after an interactive edit. */
export const INTERACTIVE_LIST_MS = 500
/** How long a bulk burst must stay quiet before the list refreshes. */
export const BULK_QUIET_MS = 2_000
/** Longest a continuous bulk may go without one list refresh. */
export const BULK_MAX_MS = 8_000

export type LiveClass = 'interactive' | 'bulk' | 'ignore'

export type LiveScope = {
  catalogKey?: string
  typeKey?: string
  all?: boolean
}

/** Interactive updates after a soft delete (Trash restore, undo, another session). */
export function liveRestoresObject(raw: string): boolean {
  const op = liveOperation(raw)
  return op === 'update' || op === 'patch' || op === 'create'
}

export function classifyLive(raw: string): LiveClass {
  try {
    const event = JSON.parse(raw) as Record<string, unknown>
    const op = typeof event.op === 'string' ? event.op : ''
    if (op === 'bulk' || op === 'bulk_summary') return 'bulk'
    if (op === 'create' || op === 'update' || op === 'delete' || op === 'patch') return 'interactive'
    return 'ignore'
  } catch {
    return 'ignore'
  }
}

export function liveScopeFromEvent(
  raw: string,
  catalogs: Array<{ id?: string; key?: string }> = [],
): LiveScope {
  try {
    const event = JSON.parse(raw) as Record<string, unknown>
    const typeKey =
      (typeof event.type_key === 'string' && event.type_key) ||
      (typeof event.type === 'string' && event.type) ||
      undefined
    let catalogKey = typeof event.catalog_key === 'string' ? event.catalog_key : undefined
    if (!catalogKey && typeof event.catalog_id === 'string') {
      catalogKey = catalogs.find((row) => row.id === event.catalog_id)?.key
    }
    const op = typeof event.op === 'string' ? event.op : ''
    if (op === 'bulk' || op === 'bulk_summary' || (!catalogKey && !typeKey)) {
      return { catalogKey, typeKey: typeKey || undefined, all: true }
    }
    return { catalogKey, typeKey: typeKey || undefined }
  } catch {
    return { all: true }
  }
}

export function mergeLiveScopes(scopes: LiveScope[]): LiveScope {
  if (scopes.length === 0 || scopes.some((scope) => scope.all)) return { all: true }
  const catalogs = new Set(scopes.map((scope) => scope.catalogKey).filter(Boolean))
  const types = new Set(scopes.map((scope) => scope.typeKey).filter(Boolean))
  if (catalogs.size > 1 || types.size > 1) return { all: true }
  return {
    catalogKey: [...catalogs][0],
    typeKey: [...types][0],
  }
}

function hopColumns(columns: unknown): boolean {
  return Array.isArray(columns) && columns.some((column) => typeof column === 'string' && isHopPath(column))
}

export function objectsQueryMatches(queryKey: readonly unknown[], scope: LiveScope): boolean {
  if (queryKey[0] !== 'objects') return false
  if (scope.all || !scope.catalogKey) return true
  return queryKey[1] === scope.catalogKey
}

export function pathValuesQueryMatches(queryKey: readonly unknown[], scope: LiveScope): boolean {
  if (queryKey[0] !== 'path-values') return false
  if (scope.all) return true
  if (scope.catalogKey && queryKey[1] !== scope.catalogKey) return false
  if (!scope.typeKey) return true
  if (queryKey[2] === scope.typeKey) return true
  // Hop columns read a peer type. A change on that peer must refresh this table.
  return hopColumns(queryKey[3])
}

export function invalidateLiveSearch(queryClient: QueryClient, scope: LiveScope) {
  void queryClient.invalidateQueries({
    predicate: (query) => objectsQueryMatches(query.queryKey, scope),
  })
  void queryClient.invalidateQueries({
    predicate: (query) => pathValuesQueryMatches(query.queryKey, scope),
  })
}

/**
 * Search refreshes follow the live stream. Interactive edits refresh that
 * object at once and the list after a short debounce. Bulk summaries do not
 * refetch search on every event: they wait for a quiet gap, and at least
 * once per {@link BULK_MAX_MS} during a long import.
 */
export class SearchRefresh {
  private listTimer: ReturnType<typeof setTimeout> | undefined
  private bulkTimer: ReturnType<typeof setTimeout> | undefined
  private bulkSince = 0
  private pending: LiveScope[] = []

  constructor(
    private readonly refreshList: (scope: LiveScope) => void,
    private readonly refreshObject: (id: string, raw: string) => void,
    private readonly queryClient?: QueryClient,
    private readonly catalogs: () => Array<{ id?: string; key?: string }> = () => [],
  ) {}

  onEvent(raw: string, now = Date.now()) {
    const kind = classifyLive(raw)
    if (kind === 'interactive') {
      const id = objectIdFromLive(raw)
      if (id) {
        if (liveRestoresObject(raw) && this.queryClient && objectQueryGone(this.queryClient, id)) {
          clearObjectGone(this.queryClient, id)
        }
        this.refreshObject(id, raw)
      }
      this.pending.push(liveScopeFromEvent(raw, this.catalogs()))
      this.scheduleList(INTERACTIVE_LIST_MS)
      return
    }
    if (kind === 'bulk') {
      this.pending.push({ all: true })
      if (this.bulkSince === 0) this.bulkSince = now
      const remaining = BULK_MAX_MS - (now - this.bulkSince)
      this.scheduleBulk(Math.max(0, Math.min(BULK_QUIET_MS, remaining)))
    }
  }

  dispose() {
    clearTimeout(this.listTimer)
    clearTimeout(this.bulkTimer)
    this.listTimer = undefined
    this.bulkTimer = undefined
    this.pending = []
  }

  private takeScope(): LiveScope {
    const scope = mergeLiveScopes(this.pending)
    this.pending = []
    return scope
  }

  private scheduleList(delay: number) {
    clearTimeout(this.listTimer)
    this.listTimer = setTimeout(() => {
      this.listTimer = undefined
      this.refreshList(this.takeScope())
    }, delay)
  }

  private scheduleBulk(delay: number) {
    clearTimeout(this.bulkTimer)
    this.bulkTimer = setTimeout(() => {
      this.bulkTimer = undefined
      this.bulkSince = 0
      this.refreshList(this.takeScope())
    }, delay)
  }
}
