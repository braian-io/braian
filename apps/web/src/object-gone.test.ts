import { describe, expect, it } from 'vitest'
import { ApiError } from './api/client'
import {
  clearObjectGone,
  markObjectGone,
  objectGone,
  objectMissing,
  objectQueryGone,
} from './object-gone'
import { QueryClient } from '@tanstack/react-query'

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