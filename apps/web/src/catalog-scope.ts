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
const TYPE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Saved views store a type id in `type_key`. Catalogs are bound by the key. */
export function isTypeId(value: string): boolean {
  return TYPE_ID.test(value)
}

export function tableCatalogKey(
  state: unknown,
  workspaceCatalog: CatalogRef | null,
  catalogs: readonly CatalogTypeRow[] | undefined,
  resolvedTypeKey = '',
): string {
  const idToKey: Record<string, string> = {}
  for (const row of catalogs ?? []) {
    if (row.id && row.key) idToKey[row.id] = row.key
  }
  if (viewCatalogOverrideRef(state)) return catalogKeyOf(state, workspaceCatalog, idToKey)
  const stored = state && typeof state === 'object' && typeof (state as { type_key?: unknown }).type_key === 'string'
    ? (state as { type_key: string }).type_key
    : ''
  // Saved views store the type id in type_key. Catalogs are bound by the key.
  const typeKey = resolvedTypeKey || (stored && !isTypeId(stored) ? stored : '')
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

const SESSION_CATALOG_PREFIX = 'braian.session.catalog.'

function sessionCatalogKey(workspaceId: string): string {
  return `${SESSION_CATALOG_PREFIX}${workspaceId}`
}

/** Session catalog for this workspace. Ordinary header switches write here, not `workspaces.catalog_id`. */
export function sessionCatalogId(workspaceId: string | null | undefined): string {
  if (!workspaceId || typeof sessionStorage === 'undefined') return ''
  try {
    return sessionStorage.getItem(sessionCatalogKey(workspaceId)) ?? ''
  } catch {
    return ''
  }
}

export function setSessionCatalogId(workspaceId: string, catalogId: string) {
  if (!workspaceId || typeof sessionStorage === 'undefined') return
  try {
    if (catalogId) sessionStorage.setItem(sessionCatalogKey(workspaceId), catalogId)
    else sessionStorage.removeItem(sessionCatalogKey(workspaceId))
  } catch {
    // Private mode can refuse sessionStorage; the in-memory workspace overlay still applies.
  }
}

/** Session catalog wins over the stored workspace default for this browser tab. */
export function overlaySessionCatalog<T extends { id?: string; catalog?: unknown; storedCatalog?: unknown }>(
  workspace: T,
): T & { storedCatalog?: unknown } {
  const id = typeof workspace.id === 'string' ? workspace.id : ''
  const catalogId = sessionCatalogId(id)
  if (!catalogId) return workspace
  const storedCatalog = workspace.storedCatalog !== undefined ? workspace.storedCatalog : workspace.catalog
  return { ...workspace, catalog: { catalogId }, storedCatalog }
}

/**
 * A type workspace stores one object type. A catalog bound to another type
 * must not be written onto that workspace (header, URL, or peer-object sync).
 * Workspaces without a type token still accept any live catalog.
 */
export function catalogFitsWorkspaceType(
  catalogTypeKey: string | null | undefined,
  workspaceTypeKey: string,
): boolean {
  if (!workspaceTypeKey) return true
  if (!catalogTypeKey) return true
  return catalogTypeKey === workspaceTypeKey
}

/** Live catalog to bind when the stored workspace catalog is missing or deleted. */
export function fallbackCatalogIdForWorkspace(
  rows: readonly { id?: string; type_key?: string | null }[] | undefined,
  workspaceTypeKey: string,
): string {
  const list = rows ?? []
  if (workspaceTypeKey) {
    const match = list.find((row) => row.id && row.type_key === workspaceTypeKey)
    if (match?.id) return match.id
  }
  return list.find((row) => row.id)?.id ?? ''
}

/**
 * Catalogs for requests started inside `inCatalog`.
 * The OpenAPI client awaits its middleware before calling fetch, so a module
 * flag restored in `finally` is already gone when the URL is built. The API
 * client takes a slot synchronously and stamps it on the request instead.
 */
const requestSlots: string[] = []

/**
 * Runs `fn` so the API client scopes the request it starts to `catalog`.
 * `fn` must start that request before its first await.
 */
export function inCatalog<T>(catalog: string, fn: () => Promise<T>): Promise<T> {
  if (!catalog) return fn()
  requestSlots.push(catalog)
  try {
    return fn()
  } finally {
    if (requestSlots[requestSlots.length - 1] === catalog) requestSlots.pop()
  }
}

/** Catalog for the request `api.get`/`post` is building right now, if `inCatalog` started it. */
export function takeRequestCatalog(): string | undefined {
  return requestSlots.shift()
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
  '/v1/trash',
  '/v1/channels',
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
 * The active catalog is enough when it already stores the target type.
 * A relation that names no type searches every catalog, with the active one
 * first. Otherwise search the catalogs bound to the target type. Names are
 * not special; only `type_key` is.
 */
export function linkSearchCatalogs(
  rows: readonly { key?: string; type_key?: string | null }[] | undefined,
  active: string,
  targetTypes: readonly string[] | undefined,
): string[] {
  // A picker that has not named a target type still has to see peers that
  // live in another catalog. The active catalog stays first.
  if (!targetTypes || targetTypes.length === 0) {
    const keys = (rows ?? []).flatMap((row) => (row.key ? [row.key] : []))
    if (keys.length === 0) return [active]
    return keys.includes(active) ? [active, ...keys.filter((key) => key !== active)] : keys
  }
  const activeType = rows?.find((row) => row.key === active)?.type_key
  if (activeType && targetTypes.includes(activeType)) return [active]
  const matched = (rows ?? [])
    .filter((row) => row.key && row.type_key && targetTypes.includes(row.type_key))
    .map((row) => row.key as string)
  return matched.length > 0 ? matched : [active]
}

/** Prefixes a data path with a catalog key. Defaults to the shell catalog. */
export function scopePath(pathname: string, catalog = active): string {
  if (!catalog || !needsCatalog(pathname)) return pathname
  return `/v1/catalogs/${catalog}${pathname.slice(3)}`
}
