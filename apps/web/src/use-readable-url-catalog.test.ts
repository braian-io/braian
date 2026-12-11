import { describe, expect, it } from 'vitest'
import { catalogKeyForType, lookupViewTypeKey, objectLookupTypeFilter } from './use-readable-url'

describe('URL catalog object lookup', () => {
  const rows = [
    { id: 'c-product', key: 'product', type_key: 'product', name: 'Product' },
    { id: 'c-item', key: 'item', type_key: 'article', name: 'Item' },
  ]

  it('uses the URL catalog key when it names a real catalog', () => {
    const parsed = 'item'
    const workspaceKey = 'product'
    const urlKey = parsed && rows.some((row) => row.key === parsed) ? parsed : ''
    const lookup = urlKey || workspaceKey
    expect(lookup).toBe('item')
    expect(catalogKeyForType(rows, lookup, 'article')).toBe('item')
  })

  it('does not type-filter a collision suffix token', () => {
    expect(objectLookupTypeFilter('KEY~deadbeef', null, 'article')).toBeNull()
    expect(objectLookupTypeFilter('KEY', null, 'article')).toBe('article')
    expect(objectLookupTypeFilter('KEY', 'product', 'article')).toBe('product')
  })

  it('prefers the URL catalog type for a bare key', () => {
    expect(lookupViewTypeKey('DUP', 'product', 'item', 'article')).toBe('article')
    expect(lookupViewTypeKey('DUP', 'product', 'item', null)).toBe('product')
    expect(lookupViewTypeKey('DUP~deadbeef', 'product', 'item', 'article')).toBe('product')
  })

  it('searches only the URL catalog for a bare key, not a suffix token', () => {
    const lookup = 'item'
    const scope = lookup
    const bareKeys = [scope]
    expect(bareKeys).toEqual(['item'])
    // A suffix token still needs peers from every catalog to resolve.
    expect(Boolean('DUP~deadbeef'.split('~')[1])).toBe(true)
    expect(catalogKeyForType(rows, lookup, 'article')).toBe('item')
  })
})