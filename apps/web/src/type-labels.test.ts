import { afterEach, describe, expect, it } from 'vitest'
import { copy, resetUiLocaleForTests, setUiLocale } from './i18n'
import type { Json } from './api'
import { visibleRows } from './palette-model'
import {
  affectedLabel,
  commandPlaceholder,
  defaultPlural,
  displayViewTitle,
  emptyDetail,
  emptyGraph,
  indefiniteArticle,
  migrateSavedWorkspace,
  pluralOf,
  newObjectTitle,
  singularOf,
  typeNames,
  typeNamesFromSets,
  typeViewPaletteItems,
  withIndefinite,
} from './type-labels'

const defs: Json = {
  types: [
    {
      id: '200',
      key: 'product',
      labels: { en: 'Product', sv: 'Product sv' },
      plural: { sv: 'Products sv' },
    },
    {
      id: '201',
      key: 'article',
      labels: { en: 'Article' },
      singular: { en: 'Article' },
      plural: { en: 'Articles' },
    },
  ],
}

describe('type labels', () => {
  afterEach(() => {
    resetUiLocaleForTests()
  })

  it('maps demo catalog types to Swedish UI copy without sv labels in definitions', () => {
    setUiLocale('sv')
    const demo: Json = {
      types: [{ id: '200', key: 'product', labels: { en: 'Product' }, plural: { en: 'Products' } }],
    }
    expect(pluralOf(demo, 'product', 'sv')).toBe(copy.demoCatalogProductPlural)
  })

  it('keeps a type that only the other catalog defines', () => {
    const item: Json = { types: [{ id: '201', key: 'article', labels: { en: 'Article' }, plural: { en: 'Articles' } }] }
    const product: Json = { types: [{ id: '200', key: 'product', labels: { en: 'Product' }, plural: { en: 'Products' } }] }
    const names = typeNamesFromSets([item, product])
    expect(names.map((item) => item.key)).toEqual(['article', 'product'])
    expect(typeNamesFromSets([product, item]).find((item) => item.id === '201')?.plural).toBe('Articles')
  })

  it('names a new object in sentence case', () => {
    expect(newObjectTitle('Product')).toBe('New product')
    expect(newObjectTitle('Article')).toBe('New article')
    expect(newObjectTitle()).toBe('New object')
  })

  it('derives a plural and falls back to the singular label', () => {
    expect(defaultPlural('Product')).toBe('Products')
    expect(defaultPlural('Article')).toBe('Articles')
    expect(defaultPlural('Category')).toBe('Categories')
    expect(defaultPlural('Bus')).toBe('Buses')
    expect(defaultPlural('')).toBe('Objects')
    const names = typeNames(defs, 'en')
    expect(names[0]).toMatchObject({ key: 'product', singular: 'Product', plural: 'Products' })
    expect(singularOf(defs, 'product', 'sv')).toBe('Product sv')
    expect(pluralOf(defs, 'product', 'sv')).toBe('Products sv')
    expect(pluralOf(defs, 'article', 'en')).toBe('Articles')
  })

  it('offers one Open view entry per type and finds product', () => {
    const items = typeViewPaletteItems(typeNames(defs, 'en'))
    expect(items.map((item) => item.title)).toEqual(['Products view', 'Articles view'])
    expect(items.every((item) => item.subtitle === 'Open view')).toBe(true)
    const product = visibleRows('product', items, [], {})
    expect(product.some((row) => row.title === 'Products view' && row.subtitle === 'Open view')).toBe(true)
    const key = visibleRows('product', items, [], {})
    expect(key.some((row) => row.title === 'Products view')).toBe(true)
    expect(visibleRows('article', items, [], {}).some((row) => row.title === 'Articles view')).toBe(true)
  })

  it('migrates a generic Objects workspace onto the primary type', () => {
    const types = typeNames(defs, 'en')
    const first = migrateSavedWorkspace(
      { name: 'Enrich objects' },
      [
        { id: 'table', type: 'object_table', title: 'Objects', state: { columns: ['number'] } },
        { id: 'suppliers', type: 'object_table', title: 'Suppliers', state: {} },
        { id: 'detail', type: 'object_detail', title: 'Detail', state: {} },
      ],
      types,
    )
    expect(first.changed).toBe(true)
    expect(first.name).toBeUndefined()
    expect(first.views).toEqual([
      {
        id: 'table',
        title: 'Products',
        state: { columns: ['number'], object_type: '200', type_key: 'product' },
      },
    ])
    const again = migrateSavedWorkspace(
      { name: 'Enrich' },
      [{ id: 'table', type: 'object_table', title: 'Products', state: first.views[0]?.state }],
      types,
    )
    expect(again.changed).toBe(false)
    expect(again.views).toEqual([])

    const custom = migrateSavedWorkspace(
      { name: 'Catalog' },
      [{ id: 'table', type: 'object_table', title: 'Custom', state: {} }],
      types,
    )
    expect(custom.name).toBeUndefined()
    expect(custom.views).toEqual([])

    const renamed = migrateSavedWorkspace(
      { name: 'Catalog' },
      [{ id: 'table', type: 'object_table', title: 'Objects', state: {} }],
      types,
    )
    expect(renamed.name).toBeUndefined()
    expect(renamed.views[0]?.state).toMatchObject({ type_key: 'product' })
    expect(migrateSavedWorkspace({ name: 'Enrich objects' }, [], types).name).toBeUndefined()
  })

  it('labels link types distinctly and remaps link-bound tables', () => {
    const linkDefs: Json = {
      ...defs,
      types: [
        ...(defs.types as Json[]),
        {
          id: '210',
          key: 'product_articles',
          kind: 'link',
          singular: { en: 'Product' },
          plural: { en: 'Products' },
          link: {
            from_types: ['200'],
            to_types: ['201'],
            from_label: { key: 'product', labels: { en: 'Product' } },
            to_label: { key: 'articles', labels: { en: 'Articles' } },
          },
        },
      ],
    }
    const types = typeNames(linkDefs, 'en')
    const link = types.find((item) => item.key === 'product_articles')
    expect(link?.plural).toBe('Product–Articles')
    expect(link?.linkFrom).toEqual({ id: '200', key: 'product' })
    expect(typeViewPaletteItems(types).map((item) => item.id)).not.toContain('type-view:210')

    const migration = migrateSavedWorkspace(
      { name: 'Articles' },
      [{ id: 'products', type: 'object_table', title: 'Products', state: { object_type: '210', type_key: 'product_articles' } }],
      types,
    )
    expect(migration.changed).toBe(true)
    expect(migration.views).toEqual([
      { id: 'products', title: 'Products', state: { object_type: '200', type_key: 'product' } },
    ])
  })

  it('chooses a or an from the first letter and lowercases the word', () => {
    expect(indefiniteArticle('Article')).toBe('an')
    expect(indefiniteArticle('Product')).toBe('a')
    expect(indefiniteArticle('empty')).toBe('an')
    expect(withIndefinite('Article')).toBe('an article')
    expect(withIndefinite('Product')).toBe('a product')
  })

  it('names list and detail views from the open type', () => {
    const types = typeNames(defs, 'en')
    expect(displayViewTitle({ type: 'object_table', title: 'Objects', state: { type_key: 'article' } }, types)).toBe('Articles')
    expect(displayViewTitle({ type: 'object_table', title: 'Objects', state: {} }, types)).toBe('Products')
    expect(displayViewTitle({ type: 'object_detail', title: 'Detail', state: {} }, types, 'article')).toBe('Article')
    expect(displayViewTitle({ type: 'object_detail', title: 'Detail', state: {} }, types)).toBe('Detail')
    expect(displayViewTitle({ type: 'object_detail', title: 'Detail', state: {} }, [types[0]!])).toBe('Product')
    expect(emptyDetail(types, 'product')).toBe('Select a product to see its details.')
    expect(emptyDetail(types, 'article')).toBe('Select an article to see its details.')
    expect(emptyGraph(types, 'article')).toBe('Select an article to see its graph.')
    expect(emptyDetail(types)).toBe('Select a row to see its details.')
    expect(commandPlaceholder([types[0]!])).toBe('Search products, open views, or ask AI')
    expect(commandPlaceholder(types)).toBe('Search, open views, or ask AI')
    expect(affectedLabel(['article', 'article'], types)).toBe('Affected Articles')
    expect(affectedLabel(['article', 'product'], types)).toBe('Affected objects')
  })
})
