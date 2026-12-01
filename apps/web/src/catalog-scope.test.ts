import { describe, expect, it } from 'vitest'
import { MASTER_CATALOG_ID, SAP_CATALOG_ID } from './catalog-ref'
import { bindCatalog, catalogKeyOf, peerLinkCatalog, scopePath, workspaceCatalogRef } from './catalog-scope'

const keys = {
  [MASTER_CATALOG_ID]: 'master',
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
    expect(catalogKeyOf({ catalog: 'sap' }, { catalogId: MASTER_CATALOG_ID }, keys)).toBe('master')
  })

  it('is empty when workspace.catalog is missing', () => {
    expect(catalogKeyOf({}, null, keys)).toBe('')
    expect(workspaceCatalogRef({})).toBeNull()
  })

  it('does not fall back to master for an unmapped non-master id', () => {
    expect(catalogKeyOf({}, { catalogId: SAP_CATALOG_ID }, {})).toBe('')
  })
})

describe('peerLinkCatalog', () => {
  it('reads links in the source catalog and leaves the view catalog for search', () => {
    expect(peerLinkCatalog('products', 'articles')).toBe('products')
    expect(peerLinkCatalog('', 'articles')).toBe('articles')
  })
})

describe('scopePath', () => {
  it('leaves a data route unscoped when no catalog is bound', () => {
    expect(scopePath('/v1/search')).toBe('/v1/search')
  })

  it('prefixes data routes, including master, and leaves the rest alone', () => {
    bindCatalog('master')
    expect(scopePath('/v1/search')).toBe('/v1/catalogs/master/search')
    expect(scopePath('/v1/definitions')).toBe('/v1/catalogs/master/definitions')
    expect(scopePath('/v1/imports')).toBe('/v1/catalogs/master/imports')
    expect(scopePath('/v1/objects:batchGet')).toBe('/v1/catalogs/master/objects:batchGet')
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
