import type { QueryClient } from '@tanstack/react-query'
import { api, recordNumber, type Json } from './api'
import { uniqueNonEmpty } from './lib/unique'
import { attributeByKey, readIndexed } from './index-fields'
import {
  isAbortedRequest,
  markObjectGone,
  markObjectUnavailable,
  OBJECT_FETCH_STALE_MS,
  OBJECT_READ_TIMEOUT_MS,
  ObjectReadTimeoutError,
  objectFetchQueryOptions,
  objectGone,
  objectQueryUnavailable,
  objectReadUnavailable,
} from './object-gone'
import { parseColumnId } from './fields/columns'
import { reconcileObjectWrite } from './object-write'

export const LIST_PREVIEW = '__listPreview' as const

export type ListRowPreviewSource = {
  id: string
  key: string
  type: string
  version: string
  name: string
  status: string
  doc: Json
}

export function isListPreview(value: unknown): value is Json & { [LIST_PREVIEW]?: true } {
  return Boolean(value && typeof value === 'object' && (value as Json)[LIST_PREVIEW])
}

function versionOf(value: Json | undefined): number {
  const version = Number(value?.version)
  return Number.isFinite(version) ? version : 0
}

/** Build a partial Postgres-shaped object from a Typesense hit / table row. */
export function buildListPreviewFromRow(
  row: ListRowPreviewSource,
  defs: Json | undefined,
  language: string,
  pathValuesForRow?: Record<string, string[]>,
): Json {
  const values: Json = {
    number: row.key || recordNumber(row.doc),
    name: { [language]: row.name || readIndexed(row.doc, defs, 'name') },
    status: row.status || readIndexed(row.doc, defs, 'status'),
  }
  if (pathValuesForRow) {
    for (const [columnId, cells] of Object.entries(pathValuesForRow)) {
      const { path } = parseColumnId(columnId)
      const key = path.split('.')[0]?.split('@')[0] ?? path
      if (!key || key === 'number' || key === 'name' || key === 'status') continue
      const attribute = attributeByKey(defs, key)
      const text = (cells ?? []).map((item) => String(item ?? '').trim()).filter(Boolean).join(', ')
      if (!text) continue
      if (attribute?.language_dependent) {
        const languageKey = path.includes('@') ? path.split('@')[1]! : language
        const record = (values[key] as Json | undefined) ?? {}
        values[key] = { ...(typeof record === 'object' && record && !Array.isArray(record) ? record : {}), [languageKey]: text }
      } else {
        values[key] = text
      }
    }
  }
  return {
    id: row.id,
    key: row.key,
    type: row.type,
    version: versionOf({ version: row.version }),
    values,
    links: [],
    [LIST_PREVIEW]: true,
  }
}

export function seedObjectListPreview(queryClient: QueryClient, preview: Json): void {
  const id = String(preview.id ?? '')
  if (!id) return
  const queryKey = ['object', id] as const
  const existing = queryClient.getQueryData<Json>(queryKey)
  if (existing && !isListPreview(existing) && versionOf(existing) >= versionOf(preview)) return
  queryClient.setQueryData(queryKey, preview)
}

export async function loadObjectDetail(
  queryClient: QueryClient,
  id: string,
  signal?: AbortSignal,
  allowDeleted = false,
): Promise<Json> {
  const timeout = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    timeout.abort()
  }, OBJECT_READ_TIMEOUT_MS)
  const onParentAbort = () => timeout.abort()
  if (signal?.aborted) timeout.abort()
  else signal?.addEventListener('abort', onParentAbort)
  try {
    const pending = api.get('/v1/objects/{id}', {
      params: {
        path: { id },
        query: allowDeleted ? { allow_deleted: true } : undefined,
      },
      signal: timeout.signal,
    })
    const body = await new Promise<Json>((resolve, reject) => {
      const fail = () => reject(timedOut ? new ObjectReadTimeoutError() : new DOMException('The operation was aborted', 'AbortError'))
      if (timeout.signal.aborted) {
        fail()
        return
      }
      timeout.signal.addEventListener('abort', () => fail(), { once: true })
      pending.then(
        (value) => {
          timeout.signal.removeEventListener('abort', fail)
          resolve(value)
        },
        (reason) => {
          timeout.signal.removeEventListener('abort', fail)
          reject(reason)
        },
      )
    })
    return reconcileObjectWrite(id, body)
  } catch (reason) {
    if (timedOut || reason instanceof ObjectReadTimeoutError) throw reason instanceof ObjectReadTimeoutError ? reason : new ObjectReadTimeoutError()
    if (signal?.aborted || isAbortedRequest(reason)) throw reason
    if (objectReadUnavailable(reason)) markObjectUnavailable(queryClient, id, reason)
    throw reason
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onParentAbort)
  }
}

export function prefetchObjectDetails(queryClient: QueryClient, ids: string[]): string[] {
  const unique = uniqueNonEmpty(ids)
  const scheduled: string[] = []
  for (const id of unique) {
    if (objectQueryUnavailable(queryClient, id)) continue
    const state = queryClient.getQueryState(['object', id])
    if (state?.fetchStatus === 'fetching') continue
    if (state?.data && !isListPreview(state.data)) continue
    scheduled.push(id)
    const cached = queryClient.getQueryData(['object', id])
    void queryClient.prefetchQuery({
      queryKey: ['object', id],
      queryFn: ({ signal }) => loadObjectDetail(queryClient, id, signal),
      ...objectFetchQueryOptions(),
      staleTime: objectQueryStaleTime(cached),
    })
  }
  return scheduled
}

export const OBJECT_NAV_DEBOUNCE_MS = 100
export const OBJECT_PREFETCH_RADIUS = 3

/** List previews must refetch immediately; full objects stay warm for fast arrows. */
export function objectQueryStaleTime(data: unknown): number {
  return data && isListPreview(data) ? 0 : OBJECT_FETCH_STALE_MS
}