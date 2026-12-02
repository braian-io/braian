// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { bindCatalog, inCatalog } from '../catalog-scope'
import * as api from './client'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('scopes a call to the catalog even after the client awaits its middleware', async () => {
  bindCatalog('master')
  const seen: string[] = []
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    seen.push(url)
    return Promise.resolve(new Response(JSON.stringify({ mappings: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
  })

  await inCatalog('item', () => api.get('/v1/import-mappings'))
  await api.get('/v1/import-mappings')

  expect(seen[0]).toContain('/v1/catalogs/item/import-mappings')
  expect(seen[1]).toContain('/v1/catalogs/master/import-mappings')
})
