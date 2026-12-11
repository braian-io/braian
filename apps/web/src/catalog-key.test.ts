import { describe, expect, it } from 'vitest'
import { isValidCatalogKey } from './catalog-key'

describe('isValidCatalogKey', () => {
  it('accepts hyphens and underscores', () => {
    expect(isValidCatalogKey('product')).toBe(true)
    expect(isValidCatalogKey('nordic-supplier')).toBe(true)
    expect(isValidCatalogKey('test_a')).toBe(true)
    expect(isValidCatalogKey('2catalog')).toBe(true)
  })

  it('rejects invalid keys', () => {
    expect(isValidCatalogKey('')).toBe(false)
    expect(isValidCatalogKey('_bad')).toBe(false)
    expect(isValidCatalogKey('Has Space')).toBe(false)
    expect(isValidCatalogKey('UPPER')).toBe(false)
  })
})