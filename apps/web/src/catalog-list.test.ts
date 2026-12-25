import { afterEach, describe, expect, it, vi } from 'vitest'
import { MASTER_CATALOG_ID } from './catalog-ref'
import { catalogKeyForType } from './catalog-list'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('catalogKeyForType', () => {
  it('returns the catalog key when exactly one catalog is bound to the type', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([
      { id: MASTER_CATALOG_ID, key: 'product', type_key: 'product' },
      { id: 'item-id', key: 'item', type_key: 'article' },
    ]), { status: 200, headers: { 'content-type': 'application/json' } })))
    await expect(catalogKeyForType('article')).resolves.toBe('item')
  })

  it('returns empty when the type is missing or two catalogs share it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([
      { id: 'a', key: 'one', type_key: 'article' },
      { id: 'b', key: 'two', type_key: 'article' },
    ]), { status: 200, headers: { 'content-type': 'application/json' } })))
    await expect(catalogKeyForType('')).resolves.toBe('')
    await expect(catalogKeyForType('article')).resolves.toBe('')
  })
})
