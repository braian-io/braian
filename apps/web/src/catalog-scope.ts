/** Active catalog key for in-flight API calls. Empty means no catalog is bound. */

import {
  MASTER_CATALOG_ID,
  catalogRefOf,
  effectiveCatalogId,
  viewCatalogOverrideRef,
  type CatalogRef,
} from './catalog-ref'

let active = ''

/**
 * Resolves the catalog *key* for a view given workspace catalog + id→key map.
 * Uses the shared effectiveCatalogId resolver; never treats legacy state.catalog
 * as an override.
 */
export function catalogKeyOf(
  state: unknown,
  workspaceCatalog?: CatalogRef | null,
  idToKey?: Record<string, string>,
): string {
  const id = effectiveCatalogId(viewCatalogOverrideRef(state), workspaceCatalog ?? null)
  if (!id) return ''
  if (idToKey?.[id]) return idToKey[id]
  if (id === MASTER_CATALOG_ID) return 'product'
  // Another id without a key map stays unresolved until the catalogs list loads.
  return ''
}

type CatalogTypeRow = { id?: string; key?: string; type_key?: string | null }

/**
 * Catalog a table should read.
 *
 * An explicit catalogOverride wins. Otherwise a table whose type is not the
 * workspace catalog's type reads the single catalog bound to that type. Two
 * catalogs of the same type stay on the workspace catalog.
 */
export function tableCatalogKey(
  state: unknown,
  workspaceCatalog: CatalogRef | null,
  catalogs: readonly CatalogTypeRow[] | undefined,
): string {
  const idToKey: Record<string, string> = {}
  for (const row of catalogs ?? []) {
    if (row.id && row.key) idToKey[row.id] = row.key
  }
  if (viewCatalogOverrideRef(state)) return catalogKeyOf(state, workspaceCatalog, idToKey)
  const typeKey = state && typeof state === 'object' && typeof (state as { type_key?: unknown }).type_key === 'string'
    ? (state as { type_key: string }).type_key
    : ''
  const workspaceId = workspaceCatalog?.catalogId ?? ''
  const workspaceType = (catalogs ?? []).find((row) => row.id === workspaceId)?.type_key ?? null
  if (typeKey && workspaceType && workspaceType !== typeKey) {
    const matches = (catalogs ?? []).filter((row) => row.type_key === typeKey && row.key)
    if (matches.length === 1) return matches[0].key ?? ''
  }
  return catalogKeyOf(state, workspaceCatalog, idToKey)
}

export function workspaceCatalogRef(workspace: unknown): CatalogRef | null {
  if (!workspace || typeof workspace !== "object") return null
  return catalogRefOf((workspace as { catalog?: unknown }).catalog)
}

/**
 * Runs `fn` so the API fetch wrapper scopes it to `catalog` key.
 * The catalog is read synchronously when the request starts, before the first await.
 */
export function inCatalog<T>(catalog: string, fn: () => Promise<T>): Promise<T> {
  const previous = active
  active = catalog
  let pending: Promise<T>
  try {
    pending = fn()
  } finally {
    active = previous
  }
  return pending
}

export function activeCatalog(): string {
  return active
}

/** Sets the catalog key used by fetches that are not wrapped in `inCatalog`. */
export function bindCatalog(key: string) {
  if (key) active = key
}

function objectById(pathname: string): boolean {
  if (!pathname.startsWith('/v1/objects/')) return false
  const id = pathname.slice('/v1/objects/'.length).split('/')[0] ?? ''
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
}

/** Same list as `data_route_needs_catalog` in the API. */
const DATA_PREFIXES = [
  '/v1/objects',
  '/v1/definitions',
  '/v1/attributes',
  '/v1/types',
  '/v1/structures',
  '/v1/unit-families',
  '/v1/languages',
  '/v1/value-lists',
  '/v1/links',
  '/v1/link-types',
  '/v1/imports',
  '/v1/import-mappings',
  '/v1/search',
  '/v1/infer',
  '/v1/export',
  '/v1/exports',
  '/v1/bulk',
  '/v1/model',
]

function needsCatalog(pathname: string): boolean {
  if (pathname.startsWith('/v1/catalogs')) return false
  if (objectById(pathname)) return false
  return DATA_PREFIXES.some((prefix) =>
    pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}:`),
  )
}

/**
 * Catalog for a peer-link read.
 *
 * The source view's catalog owns the selected objects. The linked table
 * searches its own catalog. One key is not forced onto both ends.
 */
export function peerLinkCatalog(sourceCatalog: string, viewCatalog: string): string {
  return sourceCatalog || viewCatalog
}

/**
 * Catalog keys a link picker should search.
 *
 * The active catalog is enough when it already stores the target type, or when
 * the relation does not name a type. Otherwise search the catalogs bound to
 * the target type. Names are not special; only `type_key` is.
 */
export function linkSearchCatalogs(
  rows: readonly { key?: string; type_key?: string | null }[] | undefined,
  active: string,
  targetTypes: readonly string[] | undefined,
): string[] {
  if (!targetTypes || targetTypes.length === 0) return [active]
  const activeType = rows?.find((row) => row.key === active)?.type_key
  if (activeType && targetTypes.includes(activeType)) return [active]
  const matched = (rows ?? [])
    .filter((row) => row.key && row.type_key && targetTypes.includes(row.type_key))
    .map((row) => row.key as string)
  return matched.length > 0 ? matched : [active]
}

/** Prefixes a data path with the active catalog key. */
export function scopePath(pathname: string): string {
  if (!active || !needsCatalog(pathname)) return pathname
  return `/v1/catalogs/${active}${pathname.slice(3)}`
}
