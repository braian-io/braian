import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './client'
import { fetchJson } from './fetch-json'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchJson', () => {
  it('returns parsed JSON from a same-origin GET', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('/v1/catalogs')
      expect(init?.credentials).toBe('include')
      return new Response(JSON.stringify([{ key: 'product' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }))
    await expect(fetchJson('/v1/catalogs')).resolves.toEqual([{ key: 'product' }])
  })

  it('throws ApiError with the problem detail when the response is not ok', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      detail: 'missing or unknown token',
      code: 'unauthorized',
    }), { status: 401, statusText: 'Unauthorized' })))
    await expect(fetchJson('/v1/catalogs')).rejects.toMatchObject({
      status: 401,
      message: 'missing or unknown token',
    })
    await expect(fetchJson('/v1/catalogs')).rejects.toBeInstanceOf(ApiError)
  })

  it('falls back to status text when the error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500, statusText: 'Internal Server Error' })))
    await expect(fetchJson('/v1/workspace-templates')).rejects.toMatchObject({
      status: 500,
      message: 'Internal Server Error',
    })
  })
})
