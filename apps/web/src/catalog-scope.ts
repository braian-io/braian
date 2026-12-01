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
  if (id === MASTER_CATALOG_ID) return 'master'
  // Non-master id without a key map: do not pretend master (that mixed SAP rows
  // into Master e2e). Empty string means "catalogs list not ready yet".
  return idToKey?.[id] ?? ''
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

/** Prefixes a data path with the active catalog, including `master`. */
export function scopePath(pathname: string): string {
  if (!active) return pathname
  if (!pathname.startsWith('/v1/')) return pathname
  if (pathname.startsWith('/v1/catalogs')) return pathname
  if (
    pathname === '/v1/me'
    || pathname === '/v1/openapi.json'
    || pathname.startsWith('/v1/login')
    || pathname.startsWith('/v1/logout')
  ) {
    return pathname
  }
  if (objectById(pathname)) return pathname
  return `/v1/catalogs/${active}${pathname.slice(3)}`
}
