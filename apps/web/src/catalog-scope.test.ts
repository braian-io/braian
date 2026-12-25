import { describe, expect, it } from 'vitest'
import { MASTER_CATALOG_ID, SAP_CATALOG_ID } from './catalog-ref'
import { bindCatalog, catalogKeyOf, inCatalog, linkSearchCatalogs, peerLinkCatalog, scopePath, tableCatalogKey, takeRequestCatalog, workspaceCatalogRef } from './catalog-scope'

const keys = {
  [MASTER_CATALOG_ID]: 'product',
  [SAP_CATALOG_ID]: 'sap',
}

describe('catalogKeyOf via shared resolver', () => {
  it('uses catalogOverride when set', () => {
    expect(catalogKeyOf(
      { catalogOverride: { catalogId: SAP_CATALOG_ID } },
      { catalogId: MASTER_CATALOG_ID },
      keys,
    )).toBe('sap')
  })

  it('follows the workspace when there is no override', () => {
    expect(catalogKeyOf({}, { catalogId: SAP_CATALOG_ID }, keys)).toBe('sap')
  })

  it('ignores legacy state.catalog strings', () => {
    expect(catalogKeyOf({ catalog: 'sap' }, { catalogId: MASTER_CATALOG_ID }, keys)).toBe('product')
  })

  it('is empty when workspace.catalog is missing', () => {
    expect(catalogKeyOf({}, null, keys)).toBe('')
    expect(workspaceCatalogRef({})).toBeNull()
  })

  it('does not fall back to master for an unmapped non-master id', () => {
    expect(catalogKeyOf({}, { catalogId: SAP_CATALOG_ID }, {})).toBe('')
  })
})

describe('tableCatalogKey', () => {
  const catalogs = [
    { id: MASTER_CATALOG_ID, key: 'product', type_key: 'product' },
    { id: '018f1000-0000-7000-8000-00000000c011', key: 'item', type_key: 'article' },
    { id: SAP_CATALOG_ID, key: 'sap', type_key: 'article' },
  ]

  it('keeps an explicit override', () => {
    expect(tableCatalogKey(
      { type_key: 'article', catalogOverride: { catalogId: SAP_CATALOG_ID } },
      { catalogId: MASTER_CATALOG_ID },
      catalogs,
    )).toBe('sap')
  })

  it('reads the only catalog bound to a type the workspace does not store', () => {
    const one = catalogs.filter((row) => row.key !== 'sap')
    expect(tableCatalogKey(
      { type_key: 'article' },
      { catalogId: MASTER_CATALOG_ID },
      one,
    )).toBe('item')
  })

  it('stays on the workspace when two catalogs share the view type', () => {
    expect(tableCatalogKey(
      { type_key: 'article' },
      { catalogId: MASTER_CATALOG_ID },
      catalogs,
    )).toBe('product')
  })

  it('stays on the workspace when the view type matches', () => {
    expect(tableCatalogKey(
      { type_key: 'product' },
      { catalogId: MASTER_CATALOG_ID },
      catalogs,
    )).toBe('product')
  })

  it('uses the resolved type key when the saved view stores a type id', () => {
    const one = catalogs.filter((row) => row.key !== 'sap')
    expect(tableCatalogKey(
      { type_key: '018f0000-0000-7000-8000-000000000201' },
      { catalogId: MASTER_CATALOG_ID },
      one,
      'article',
    )).toBe('item')
  })
})

describe('peerLinkCatalog', () => {
  it('reads links in the source catalog and leaves the view catalog for search', () => {
    expect(peerLinkCatalog('products', 'articles')).toBe('products')
    expect(peerLinkCatalog('', 'articles')).toBe('articles')
  })
})

describe('linkSearchCatalogs', () => {
  const rows = [
    { key: 'product', type_key: 'product' },
    { key: 'item', type_key: 'article' },
    { key: 'supplier', type_key: 'supplier' },
  ]

  it('stays on the active catalog when that catalog stores the target type', () => {
    expect(linkSearchCatalogs(rows, 'item', ['article'])).toEqual(['item'])
  })

  it('searches the catalogs bound to the target type', () => {
    expect(linkSearchCatalogs(rows, 'product', ['article'])).toEqual(['item'])
    expect(linkSearchCatalogs(rows, 'item', ['product', 'supplier'])).toEqual(['product', 'supplier'])
  })

  it('searches every catalog when the relation names no type', () => {
    expect(linkSearchCatalogs(rows, 'product', undefined)).toEqual(['product', 'item', 'supplier'])
    expect(linkSearchCatalogs(undefined, 'product', undefined)).toEqual(['product'])
  })
})

describe('inCatalog request slots', () => {
  it('hands each request the catalog that started it, in order', () => {
    const seen: string[] = []
    inCatalog('item', () => {
      seen.push(takeRequestCatalog() ?? '')
      return Promise.resolve()
    })
    inCatalog('supplier', () => {
      seen.push(takeRequestCatalog() ?? '')
      return Promise.resolve()
    })
    expect(seen).toEqual(['item', 'supplier'])
    expect(takeRequestCatalog()).toBeUndefined()
  })

  it('drops a slot when the call does not start a request', () => {
    inCatalog('item', () => Promise.resolve())
    expect(takeRequestCatalog()).toBeUndefined()
  })
})

describe('scopePath', () => {
  it('leaves a data route unscoped when no catalog is bound', () => {
    expect(scopePath('/v1/search')).toBe('/v1/search')
  })

  it('prefixes data routes, including the installation catalog, and leaves the rest alone', () => {
    bindCatalog('product')
    expect(scopePath('/v1/search')).toBe('/v1/catalogs/product/search')
    expect(scopePath('/v1/definitions')).toBe('/v1/catalogs/product/definitions')
    expect(scopePath('/v1/imports')).toBe('/v1/catalogs/product/imports')
    expect(scopePath('/v1/channels')).toBe('/v1/catalogs/product/channels')
    expect(scopePath('/v1/channels/c1/status')).toBe('/v1/catalogs/product/channels/c1/status')
    expect(scopePath('/v1/objects:batchGet')).toBe('/v1/catalogs/product/objects:batchGet')
    expect(scopePath('/v1/objects/018f0000-0000-7000-8000-0000000000a1')).toBe(
      '/v1/objects/018f0000-0000-7000-8000-0000000000a1',
    )
    expect(scopePath('/v1/proposals/018f0000-0000-7000-8000-0000000000a1/accept')).toBe(
      '/v1/proposals/018f0000-0000-7000-8000-0000000000a1/accept',
    )
    expect(scopePath('/v1/views/view/column-prefs')).toBe('/v1/views/view/column-prefs')
    expect(scopePath('/v1/assortments')).toBe('/v1/assortments')
    expect(scopePath('/v1/catalogs')).toBe('/v1/catalogs')
  })
})
