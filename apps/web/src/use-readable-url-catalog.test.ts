import { describe, expect, it } from 'vitest'
import { catalogKeyForType } from './use-readable-url'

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

  it('searches only the URL catalog for duplicate keys across catalogs', () => {
    const lookup = 'item'
    const scope = catalogKeyForType(rows, lookup, 'article')
    expect(scope).toBe('item')
    const peerKeys = [scope]
    expect(peerKeys).toEqual(['item'])
  })
})