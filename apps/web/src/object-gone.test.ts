import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { ApiError } from './api/client'
import {
  clearObjectGone,
  markObjectGone,
  markObjectPurged,
  OBJECT_FETCH_MAX_RETRIES,
  OBJECT_FETCH_STALE_MS,
  isAbortedRequest,
  ObjectReadTimeoutError,
  objectFetchQueryOptions,
  objectGone,
  objectMissing,
  objectQueryGone,
  objectQueryUnavailable,
  objectReadUnavailable,
  markObjectUnavailable,
} from './object-gone'

describe('objectGone', () => {
  it('treats 410 and deleted 404 as gone', () => {
    expect(objectGone(new ApiError(410, 'deleted', { code: 'deleted' }))).toBe(true)
    expect(objectGone(new ApiError(404, 'not found', { code: 'deleted' }))).toBe(true)
    expect(objectGone(new ApiError(404, 'not found', { code: 'not_found' }))).toBe(false)
    expect(objectGone(new ApiError(422, 'bad', {}))).toBe(false)
  })
})

describe('objectMissing', () => {
  it('treats plain 404 as missing but not deleted', () => {
    expect(objectMissing(new ApiError(404, 'not found', { code: 'not_found' }))).toBe(true)
    expect(objectMissing(new ApiError(404, 'not found', { code: 'deleted' }))).toBe(false)
    expect(objectMissing(new ApiError(410, 'gone', { code: 'deleted' }))).toBe(false)
  })
})

describe('objectReadUnavailable', () => {
  it('covers gone and plain not_found reads', () => {
    expect(objectReadUnavailable(new ApiError(410, 'gone', { code: 'deleted' }))).toBe(true)
    expect(objectReadUnavailable(new ApiError(404, 'x', { code: 'not_found' }))).toBe(true)
    expect(objectReadUnavailable(new ApiError(422, 'bad', {}))).toBe(false)
  })
})

describe('objectFetchQueryOptions', () => {
  it('keeps prefetched object reads warm through fast table arrows', () => {
    expect(objectFetchQueryOptions().staleTime).toBe(OBJECT_FETCH_STALE_MS)
  })

  it('retries transient read failures a bounded number of times', () => {
    const { retry, retryDelay } = objectFetchQueryOptions()
    const error = new Error('server error')
    expect(retry?.(0, error)).toBe(true)
    expect(retry?.(OBJECT_FETCH_MAX_RETRIES - 1, error)).toBe(true)
    expect(retry?.(OBJECT_FETCH_MAX_RETRIES, error)).toBe(false)
    expect(retryDelay?.(0)).toBe(1_000)
    expect(retryDelay?.(1)).toBe(2_000)
    expect(retry?.(0, new DOMException('The operation was aborted', 'AbortError'))).toBe(false)
    expect(retry?.(0, new ObjectReadTimeoutError())).toBe(false)
    expect(isAbortedRequest(new DOMException('timed out', 'TimeoutError'))).toBe(true)
  })
})

describe('markObjectGone', () => {
  it('pins an error on object reads and stops retry', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    markObjectGone(client, 'obj-gone')
    expect(objectQueryGone(client, 'obj-gone')).toBe(true)
    const state = client.getQueryState(['object', 'obj-gone'])
    expect(state?.status).toBe('error')
    expect(objectGone(state?.error)).toBe(true)
    const error = state?.error ?? new Error('missing')
    expect(objectFetchQueryOptions().retry(1, error)).toBe(false)
    clearObjectGone(client, 'obj-gone')
    expect(objectQueryGone(client, 'obj-gone')).toBe(false)
  })
})

describe('objectQueryGone', () => {
  it('reads gone state from the object query cache', () => {
    const client = new QueryClient()
    const id = '018f0000-0000-7000-8000-000000000099'
    expect(objectQueryGone(client, id)).toBe(false)
    markObjectGone(client, id)
    expect(objectQueryGone(client, id)).toBe(true)
    clearObjectGone(client, id)
    expect(objectQueryGone(client, id)).toBe(false)
  })
})

describe('markObjectPurged', () => {
  it('pins not_found on live and trash detail reads', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const id = 'obj-purged'
    client.setQueryData(['object', id, 'deleted'], { id, key: 'TA-1' })
    markObjectPurged(client, id)
    expect(client.getQueryData(['object', id, 'deleted'])).toBeUndefined()
    const live = client.getQueryState(['object', id])
    const trash = client.getQueryState(['object', id, 'deleted'])
    expect(live?.status).toBe('error')
    expect(trash?.status).toBe('error')
    expect(objectMissing(live?.error)).toBe(true)
    expect(objectMissing(trash?.error)).toBe(true)
    clearObjectGone(client, id)
    expect(client.getQueryState(['object', id, 'deleted'])).toBeUndefined()
  })
})

describe('markObjectUnavailable', () => {
  it('pins not_found so proposal reads stop refetching', () => {
    const client = new QueryClient()
    const id = 'missing-object'
    const missing = new ApiError(404, 'not found', { code: 'not_found' })
    markObjectUnavailable(client, id, missing)
    expect(objectQueryUnavailable(client, id)).toBe(true)
    expect(objectFetchQueryOptions().retry(1, missing)).toBe(false)
    clearObjectGone(client, id)
    expect(objectQueryUnavailable(client, id)).toBe(false)
  })
})