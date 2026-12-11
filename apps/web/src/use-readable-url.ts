import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MASTER_CATALOG_ID } from './catalog-ref'
import { isTypeId } from './catalog-scope'
import { useCatalogsQuery, type CatalogListRow } from './catalog-list'
import { listObjectsByIdSuffix, listObjectsWithKey } from './url-object'
import {
  encodeObjectKey,
  objectTokenFor,
  publicToken,
  resolveObjectToken,
  resolvePublicToken,
  shortId,
  splitObjectToken,
  type KeyedId,
  type NamedId,
} from './url-public'
import { parseUrlState, useUrlStateSync, type UrlStateNavigation } from './url-state'
import { useUrlObjectMirror } from './use-url-object-mirror'

type ListObjects = typeof listObjectsWithKey
type ListObjectsByIdSuffix = typeof listObjectsByIdSuffix

export function useReadableUrl(input: {
  search: unknown
  ready: boolean
  /** False on the login screen so the catalog list is not cached from a 401. */
  catalogsEnabled: boolean
  workspaceId: string | null
  workspaces: readonly NamedId[]
  viewId: string | null
  views: readonly NamedId[]
  /** Open view ids. A view that is already open is not opened again. */
  openViewIds: readonly string[]
  catalogId: string | null
  /** Type key of the focused table, else of the list the detail follows. */
  objectTypeKey: string | null
  /** Type key of a view id, so a URL object resolves in the view the URL names. */
  viewTypeKey?: (viewId: string) => string | null
  objectId: string | null
  /** Current object key once that object's body is loaded. Null while loading. */
  objectKey: string | null
  /** True when the object body has loaded for `objectId` (even if it has no key). */
  objectLoaded: boolean
  /** The read for `objectId` failed. Do not keep another object's token in the URL. */
  objectFailed?: boolean
  navigate: (next: UrlStateNavigation) => void
  applyWorkspace: (id: string) => void
  applyView: (id: string) => void
  applyCatalog: (id: string) => void
  applyObject: (id: string | null) => void
  listObjects?: ListObjects
  listObjectsByIdSuffix?: ListObjectsByIdSuffix
  /** Former name for `listObjectsByIdSuffix`, kept for callers/tests. */
  listObjectsByIdPrefix?: ListObjectsByIdSuffix
}) {
  const catalogs = useCatalogsQuery(input.catalogsEnabled)
  const catalogRows = catalogNames(catalogs.data)
  const catalogKey = catalogApiKey(input.catalogId, catalogs.data)
  const parsed = parseUrlState(input.search)
  const parsedCatalog = parsed.catalog?.trim() ?? ''
  const urlCatalogKey = parsedCatalog && (!catalogs.isSuccess || (catalogs.data ?? []).some((row) => row.key === parsedCatalog))
    ? parsedCatalog
    : ''
  const lookupCatalogKey = urlCatalogKey || catalogKey
  const wsToken = publicToken(input.workspaces, input.workspaceId)
  const viewToken = publicToken(input.views, input.viewId)
  const catalogToken = publicToken(catalogRows, input.catalogId)
  const urlWorkspaceId = parsed.ws ? resolvePublicToken(input.workspaces, parsed.ws) : null
  const switchingWorkspace = Boolean(urlWorkspaceId && urlWorkspaceId !== input.workspaceId)
  const viewTypeRef = useRef(input.viewTypeKey)
  viewTypeRef.current = input.viewTypeKey
  const urlViewId = parsed.view ? resolvePublicToken(input.views, parsed.view) : null
  const urlViewTypeKey = urlViewId ? (viewTypeRef.current?.(urlViewId) ?? null) : null
  const listById = input.listObjectsByIdSuffix ?? input.listObjectsByIdPrefix

  const peerCatalogKeys = (catalogs.data ?? []).flatMap((row) => (row.key ? [row.key] : []))
  const peers = useQuery({
    queryKey: ['url-object-peers', lookupCatalogKey, input.objectKey, peerCatalogKeys.join(',')],
    enabled: Boolean(input.ready && input.objectKey && !input.objectTypeKey && lookupCatalogKey && catalogs.isSuccess),
    queryFn: async () => {
      const list = input.listObjects ?? listObjectsWithKey
      const keys = [lookupCatalogKey, ...peerCatalogKeys.filter((key) => key !== lookupCatalogKey)]
      const pages = await Promise.all(keys.map((key) => list(key, input.objectKey ?? '')))
      if (pages.some((page) => !page.complete)) return { rows: [], complete: false }
      return { rows: pages.flatMap((page) => page.rows), complete: true }
    },
    staleTime: 5_000,
  })
  // Keyless rows (link objects) have no key to scope a peer lookup. Their token
  // is the shortest unique id suffix, so fetch every keyless row that shares
  // the base 8-hex tail. A complete answer extends the suffix when needed.
  const keylessPeers = useQuery({
    queryKey: ['url-keyless-peers', lookupCatalogKey, input.objectId],
    enabled: Boolean(input.ready && input.objectId && input.objectLoaded && !input.objectKey && lookupCatalogKey),
    queryFn: () => (listById ?? listObjectsByIdSuffix)(lookupCatalogKey, shortId(input.objectId ?? ''), null),
    staleTime: 5_000,
  })
  const emitted = emittedObjectToken(
    input.objectKey,
    input.objectId,
    input.objectLoaded,
    input.objectTypeKey,
    peers.data,
    keylessPeers.data,
  )
  const held = useRef<{ objectId: string; token: string } | null>(null)
  const heldScope = useRef<string | null>(null)
  const objectScope = `${wsToken ?? ''}\u0000${lookupCatalogKey ?? ''}`
  if (heldScope.current !== objectScope) {
    held.current = null
    heldScope.current = objectScope
  }
  const objectFailed = Boolean(input.objectFailed)
  if (!input.objectId || (input.objectLoaded && !input.objectKey) || (objectFailed && held.current?.objectId !== input.objectId)) {
    held.current = null
  } else if (emitted) held.current = { objectId: input.objectId, token: emitted }
  // Keep the previous token while the next object's body loads. Dropping it
  // would remove `object` from the URL for a render and push a no-object entry.
  // A failed read must not keep that previous token.
  const heldToken = held.current
    ? held.current.objectId === input.objectId || (!input.objectLoaded && !objectFailed)
      ? held.current.token
      : null
    : null

  const [pinned, setPinned] = useState<string | null>(null)
  // The view the URL object came with, kept while the URL may rewrite `view`
  // to the current focus. Its type scopes the lookup.
  const pinnedView = useRef<string | null>(null)
  const failed = useRef(new Set<string>())
  const appliedObject = useRef<string | null>(null)
  const applyObjectRef = useRef(input.applyObject)
  applyObjectRef.current = input.applyObject
  const objectIdRef = useRef(input.objectId)
  objectIdRef.current = input.objectId
  const listRef = useRef(input.listObjects)
  listRef.current = input.listObjects
  const listByIdRef = useRef(listById)
  listByIdRef.current = listById
  const lookupSeq = useRef(0)
  // True while the lookup for the current pin is in flight. A table that
  // auto-selects a row before the URL object resolves must not drop the pin.
  const resolving = useRef(false)
  const hookObject = pinned ?? (input.objectId ? (emitted ?? heldToken) : null)
  // A token change for the same object comes from resolution (rename or a
  // collision suffix), not from a new navigation step. Only a token this
  // object actually emitted counts; a held token may still belong to the
  // object the user just left. While the next token is not ready (for example
  // a catalog-wide duplicate check) keep the last emitted token so the rename
  // is still detected when it arrives.
  const lastEmitted = useRef<{ objectId: string; token: string } | null>(null)
  const rename = useRef<{ objectId: string; token: string } | null>(null)
  if (!input.objectId) {
    lastEmitted.current = null
    rename.current = null
  } else if (emitted) {
    const previous = lastEmitted.current
    if (previous && previous.objectId === input.objectId && previous.token !== emitted) {
      rename.current = { objectId: input.objectId, token: emitted }
    }
    lastEmitted.current = { objectId: input.objectId, token: emitted }
  }
  if (rename.current && rename.current.objectId !== input.objectId) rename.current = null
  const resolutionReplace = Boolean(rename.current && rename.current.objectId === input.objectId)
  if (resolutionReplace && parsed.object === rename.current!.token) rename.current = null

  const contextSettled = contextsMatch(parsed, {
    ws: wsToken,
    view: viewToken,
    catalog: catalogToken,
  }, catalogs.isSuccess, lookupCatalogKey)
  const urlCatalogType = urlCatalogKey
    ? (() => {
      const raw = (catalogs.data ?? []).find((row) => row.key === urlCatalogKey)?.type_key ?? null
      return raw && !isTypeId(raw) ? raw : null
    })()
    : null
  const urlObject = useUrlObjectMirror(hookObject)

  useUrlStateSync({
    search: input.search,
    ready: input.ready && catalogs.isSuccess,
    state: {
      workspaceId: wsToken,
      viewId: viewToken,
      catalogId: catalogToken,
      objectId: urlObject,
    },
    valid: {
      workspace: (token) => resolvePublicToken(input.workspaces, token) != null,
      view: (token) => switchingWorkspace || resolvePublicToken(input.views, token) != null,
      catalog: (token) => switchingWorkspace || resolvePublicToken(catalogRows, token) != null,
      object: (token) => switchingWorkspace || !failed.current.has(failureKey(
        lookupCatalogKey,
        objectLookupTypeFilter(
          token,
          lookupViewTypeKey(token, urlViewTypeKey ?? input.objectTypeKey, urlCatalogKey, urlCatalogType),
          urlCatalogType,
        ),
        token,
      )),
    },
    viewOpen: (token) => {
      if (switchingWorkspace) return false
      const id = resolvePublicToken(input.views, token)
      return Boolean(id && input.openViewIds.includes(id))
    },
    forceReplace: resolutionReplace,
    navObjectId: input.objectId,
    navigate: input.navigate,
    apply: (next) => {
      if (next.workspaceId) {
        const id = resolvePublicToken(input.workspaces, next.workspaceId)
        if (id) input.applyWorkspace(id)
      }
      if (next.viewId) {
        const id = resolvePublicToken(input.views, next.viewId)
        if (id) input.applyView(id)
      }
      if (next.catalogId) {
        const id = resolvePublicToken(catalogRows, next.catalogId)
        if (id) input.applyCatalog(id)
      }
      if (next.objectId) {
        appliedObject.current = null
        pinnedView.current = next.viewId ? resolvePublicToken(input.views, next.viewId) : null
        // Drop a previous object only when the URL changes workspace, view, or
        // catalog. Object-only updates (table row -> URL) must not blank detail.
        const contextChange = Boolean(next.workspaceId || next.viewId || next.catalogId)
        if (contextChange) {
          for (const entry of [...failed.current]) {
            if (entry.endsWith(`|${next.objectId}`)) failed.current.delete(entry)
          }
          if (objectIdRef.current) applyObjectRef.current(null)
        }
        setPinned(next.objectId)
      }
    },
  })

  useEffect(() => {
    if (!pinned) {
      resolving.current = false
      return
    }
    // A pin stays resolving until it is resolved or rejected, even while the
    // workspace/view/type context is still settling. A table that selects a
    // row in that window must not drop the URL object.
    resolving.current = true
    if (!input.ready || !catalogs.isSuccess || !contextSettled || !lookupCatalogKey) return
    const token = pinned
    const tokenSplitEarly = splitObjectToken(token)
    // Bare keys scoped by `catalog=` wait until that catalog row is in the list.
    if (urlCatalogKey && !tokenSplitEarly?.short) {
      const catalogRow = (catalogs.data ?? []).find((row) => row.key === urlCatalogKey)
      if (!catalogRow) return
    }
    const viewTypeKey = (pinnedView.current ? viewTypeRef.current?.(pinnedView.current) ?? null : null)
      ?? urlViewTypeKey
      ?? input.objectTypeKey
    // When the URL names a catalog, its type scopes a bare key even if table
    // focus or detail follow still point at another type during hydration.
    const typeKey = lookupViewTypeKey(token, viewTypeKey, urlCatalogKey, urlCatalogType)
    // A saved view stores the type id. Catalogs are bound by the key, so an id
    // is not a list filter and does not pick a catalog on its own.
    const typeFilter = objectLookupTypeFilter(token, typeKey, urlCatalogType)
    const scope = urlCatalogKey
      ? urlCatalogKey
      : catalogKeyForType(catalogs.data, lookupCatalogKey, typeFilter)
    const suffixToken = Boolean(splitObjectToken(token)?.short)
    const keys = urlCatalogKey && !suffixToken
      ? [scope]
      : [
        scope,
        ...(catalogs.data ?? []).flatMap((row) => (row.key && row.key !== scope ? [row.key] : [])),
      ]
    const seq = lookupSeq.current + 1
    lookupSeq.current = seq
    let cancel = false
    const tokenSplit = splitObjectToken(token)
    void (async () => {
      const list = listRef.current ?? listObjectsWithKey
      // A suffix is unique among every catalog that stores the key. Each
      // catalog on its own would emit the bare key, so the suffix only
      // resolves against the combined rows.
      const combined: KeyedId[] = []
      for (const key of keys) {
        if (tokenSplit?.key && tokenSplit.short) {
          const page = await list(key, tokenSplit.key, typeFilter)
          if (cancel || seq !== lookupSeq.current) return
          if (!page.complete) {
            resolving.current = false
            return
          }
          const local = resolveObjectToken(page.rows, token)
          if (local) {
            resolving.current = false
            appliedObject.current = local
            applyObjectRef.current(local)
            return
          }
          combined.push(...page.rows)
          continue
        }
        const found = await lookupObjectToken(
          list,
          listByIdRef.current ?? listObjectsByIdSuffix,
          key,
          token,
          typeFilter,
        )
        if (cancel || seq !== lookupSeq.current) return
        if (!found.definitive) {
          resolving.current = false
          return
        }
        if (found.id) {
          resolving.current = false
          appliedObject.current = found.id
          applyObjectRef.current(found.id)
          return
        }
      }
      if (tokenSplit?.key && tokenSplit.short) {
        const id = resolveObjectToken(combined, token)
        if (cancel || seq !== lookupSeq.current) return
        if (id) {
          resolving.current = false
          appliedObject.current = id
          applyObjectRef.current(id)
          return
        }
      }
      if (cancel || seq !== lookupSeq.current) return
      resolving.current = false
      failed.current.add(failureKey(scope, typeFilter, token))
      appliedObject.current = null
      pinnedView.current = null
      setPinned((current) => current === token ? null : current)
    })().catch(() => {
      if (seq === lookupSeq.current) resolving.current = false
      // Leave the pin. A later catalog, type, or token change runs the lookup again.
    })
    return () => { cancel = true }
  }, [pinned, input.ready, catalogs.isSuccess, catalogs.data, contextSettled, lookupCatalogKey, urlCatalogKey, urlCatalogType, input.objectTypeKey, urlViewTypeKey])

  useEffect(() => {
    if (!input.objectId) return
    // The pin has already been applied to this object; keep it until its token
    // is known and the URL reflects it.
    if (appliedObject.current === input.objectId) return
    if (resolving.current) return
    appliedObject.current = null
    pinnedView.current = null
    setPinned(null)
  }, [input.objectId])

  // Once the pinned object is open and we know the token it would emit, drop
  // the pin so a rename or a resolved collision suffix updates the address.
  // Keep it while a lookup or a catalog-wide duplicate check is still loading.
  useEffect(() => {
    if (!pinned || !input.objectLoaded || !input.objectId) return
    if (appliedObject.current !== input.objectId) return
    // Wait for the token this object would emit. A keyless row needs its
    // keyless peer lookup before the suffix is known; dropping the pin early
    // would remove `object` from the URL for a render.
    if (emitted) {
      appliedObject.current = null
      pinnedView.current = null
      setPinned(null)
    }
  }, [pinned, input.objectLoaded, input.objectId, input.objectKey, emitted])
}

async function lookupObjectToken(
  list: ListObjects,
  listById: ListObjectsByIdSuffix,
  catalogKey: string,
  token: string,
  typeKey: string | null,
): Promise<{ id: string | null; definitive: boolean }> {
  const split = splitObjectToken(token)
  if (!split) return { id: null, definitive: true }
  if (!split.key) {
    if (!split.short) return { id: null, definitive: true }
    // A link object has its own link type, not the table's type. Narrow only
    // by catalog; the random id suffix is the scope. Query the base 8-hex
    // tail so every row that could share an extended suffix is in the group.
    const page = await listById(catalogKey, split.short.slice(-8), null)
    if (!page.complete) return { id: null, definitive: false }
    return { id: resolveObjectToken(page.rows, token), definitive: true }
  }
  const page = await list(catalogKey, split.key, typeKey)
  if (!page.complete) return { id: null, definitive: false }
  return { id: resolveObjectToken(page.rows, token), definitive: true }
}

function emittedObjectToken(
  objectKey: string | null,
  objectId: string | null,
  objectLoaded: boolean,
  typeKey: string | null,
  peers: { rows: KeyedId[]; complete: boolean } | undefined,
  keylessPeers: { rows: KeyedId[]; complete: boolean } | undefined,
): string | null {
  if (!objectId) return null
  if (objectKey) {
    // A type scope makes the key unique, so no peer lookup is needed. Escape a
    // literal `~` exactly as the resolver does; returning the raw key would
    // read `A~deadbeef` as the key `A` plus a suffix.
    if (typeKey) return encodeObjectKey(objectKey)
    if (!peers?.complete) return null
    return objectTokenFor({ id: objectId, key: objectKey }, peers.rows)
  }
  if (!objectLoaded) return null
  if (!keylessPeers?.complete) return null
  return objectTokenFor({ id: objectId, key: null }, keylessPeers.rows)
}

function contextsMatch(
  parsed: { ws?: string; view?: string; catalog?: string },
  current: { ws: string | null; view: string | null; catalog: string | null },
  catalogsReady: boolean,
  catalogKey = '',
): boolean {
  if (!catalogsReady) return false
  if (parsed.ws && parsed.ws !== current.ws) return false
  if (parsed.view && parsed.view !== current.view) return false
  if (parsed.catalog && parsed.catalog !== current.catalog && parsed.catalog !== catalogKey) return false
  return true
}

function failureKey(catalogKey: string, typeKey: string | null, token: string): string {
  return `${catalogKey}|${typeKey ?? ''}|${token}`
}

/**
 * Type key passed to object lookup. A URL catalog (for example `item` → article)
 * wins for bare keys so duplicate keys resolve to the catalog the URL names.
 */
export function lookupViewTypeKey(
  token: string,
  viewTypeKey: string | null,
  urlCatalogKey: string,
  urlCatalogType: string | null,
): string | null {
  if (urlCatalogKey && !splitObjectToken(token)?.short) return urlCatalogType ?? viewTypeKey
  return viewTypeKey
}

/** Type filter for key lookup. A collision suffix already disambiguates; do not narrow the peer group. */
export function objectLookupTypeFilter(
  token: string,
  typeKey: string | null,
  catalogType: string | null,
): string | null {
  if (splitObjectToken(token)?.short) return null
  return (typeKey && !isTypeId(typeKey) ? typeKey : null) ?? catalogType
}

export function catalogNames(rows: readonly CatalogListRow[] | undefined): NamedId[] {
  const named: NamedId[] = []
  for (const row of rows ?? []) {
    if (!row.id) continue
    const label = row.name?.trim() || row.key?.trim() || ''
    if (!label) continue
    named.push({ id: row.id, label })
  }
  return named
}

/**
 * Catalog a URL object is stored in.
 *
 * The address names the workspace catalog. An object whose type is bound to
 * one other catalog is looked up there. Two catalogs of the same type stay
 * on the workspace catalog.
 */
export function catalogKeyForType(
  rows: readonly CatalogListRow[] | undefined,
  workspaceKey: string,
  typeKey: string | null,
): string {
  if (!workspaceKey || !typeKey) return workspaceKey
  const workspaceType = (rows ?? []).find((row) => row.key === workspaceKey)?.type_key ?? null
  if (!workspaceType || workspaceType === typeKey) return workspaceKey
  const matches = (rows ?? []).filter((row) => row.type_key === typeKey && row.key)
  return matches.length === 1 ? (matches[0]?.key ?? workspaceKey) : workspaceKey
}

export function catalogApiKey(catalogId: string | null, rows: readonly CatalogListRow[] | undefined): string {
  if (!catalogId) return ''
  const found = (rows ?? []).find((row) => row.id === catalogId)
  if (found?.key?.trim()) return found.key.trim()
  if (catalogId === MASTER_CATALOG_ID) return 'product'
  return ''
}

/** Type key or id for object resolution: the focused table, else the detail's list. */
export function urlObjectTypeKey(
  focusId: string | null,
  listId: string | null,
  views: readonly { id: string; type: string; state?: unknown }[],
): string | null {
  const of = (id: string | null) => {
    if (!id) return null
    const view = views.find((item) => item.id === id)
    if (!view || view.type !== 'object_table') return null
    const state = view.state
    if (!state || typeof state !== 'object' || Array.isArray(state)) return null
    const record = state as { type_key?: unknown; object_type?: unknown }
    const key = typeof record.type_key === 'string' && record.type_key.trim()
      ? record.type_key
      : record.object_type
    return typeof key === 'string' && key.trim() ? key.trim() : null
  }
  return of(focusId) ?? of(listId)
}
