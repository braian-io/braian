import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { ApiError } from './api/client'
import { errorCodeFromBody } from './write-error'

/** Soft-deleted objects are gone from reads (410), not validation or graph failures. */
export function objectGone(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status === 410) return true
  return error.status === 404 && errorCodeFromBody(error.body) === 'deleted'
}

/** Object read/graph/history 404 that is not a soft-delete marker. */
export function objectMissing(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  if (error.status === 404) return !objectGone(error)
  return false
}

/** Soft-deleted or missing objects cannot be read for proposals/detail. */
export function objectReadUnavailable(error: unknown): boolean {
  return objectGone(error) || objectMissing(error)
}

export function objectQueryGone(queryClient: QueryClient, id: string | null | undefined): boolean {
  if (!id) return false
  return objectGone(queryClient.getQueryState(['object', id])?.error)
}

export function objectQueryUnavailable(queryClient: QueryClient, id: string | null | undefined): boolean {
  if (!id) return false
  return objectReadUnavailable(queryClient.getQueryState(['object', id])?.error)
}

function goneReadError(): ApiError {
  return new ApiError(410, 'deleted', { code: 'deleted', detail: 'deleted' })
}

const OBJECT_READ_QUERY_KEYS = (id: string): QueryKey[] => [
  ['object', id],
  ['object', id, 'deleted'],
  ['graph', id],
  ['history', id],
]

function missingReadError(): ApiError {
  return new ApiError(404, 'not found', { code: 'not_found', detail: 'not found' })
}

function pinObjectReadError(queryClient: QueryClient, id: string, error: ApiError): void {
  for (const queryKey of OBJECT_READ_QUERY_KEYS(id)) {
    void queryClient.cancelQueries({ queryKey, exact: true })
    const existing = queryClient.getQueryCache().find({ queryKey, exact: true })
    const query = existing ?? queryClient.getQueryCache().build(queryClient, {
      queryKey,
      queryFn: () => Promise.reject(error) as Promise<never>,
    })
    query.setState({
      data: undefined,
      error,
      status: 'error',
      fetchStatus: 'idle',
    })
  }
}

/** Pin a deleted id so reads stop refetching and panes show the deleted empty state. */
export function markObjectGone(queryClient: QueryClient, id: string): void {
  pinObjectReadError(queryClient, id, goneReadError())
}

/** Pin a permanently deleted id so Trash Detail cannot keep showing Restore. */
export function markObjectPurged(queryClient: QueryClient, id: string): void {
  pinObjectReadError(queryClient, id, missingReadError())
}

/** Pin a 404/410 read failure so background refetches stop (deleted or missing). */
export function markObjectUnavailable(queryClient: QueryClient, id: string, error?: unknown): void {
  const pinned = error instanceof ApiError && objectReadUnavailable(error)
    ? error
    : goneReadError()
  pinObjectReadError(queryClient, id, pinned)
}

export function clearObjectGone(queryClient: QueryClient, id: string): void {
  for (const queryKey of OBJECT_READ_QUERY_KEYS(id)) {
    queryClient.removeQueries({ queryKey, exact: true })
  }
}

/** Prefetched neighbors and a landed row stay fresh through fast arrow navigation. */
export const OBJECT_FETCH_STALE_MS = 60_000

/** Bounded retries so a persistent 5xx cannot spin forever on list-preview fetches. */
export const OBJECT_FETCH_MAX_RETRIES = 2

/** A hung object read must abort so Retry can be used again. */
export const OBJECT_READ_TIMEOUT_MS = 8_000

export class ObjectReadTimeoutError extends Error {
  constructor() {
    super('The object read timed out')
    this.name = 'ObjectReadTimeoutError'
  }
}

export function isAbortedRequest(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')
}

export function objectFetchQueryOptions() {
  return {
    staleTime: OBJECT_FETCH_STALE_MS,
    retry: (count: number, error: Error) =>
      !objectReadUnavailable(error)
      && !isAbortedRequest(error)
      && !(error instanceof ObjectReadTimeoutError)
      && count < OBJECT_FETCH_MAX_RETRIES,
    retryDelay: (attempt: number) => Math.min(1_000 * 2 ** attempt, 8_000),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  }
}