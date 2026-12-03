import { describe, expect, it } from 'vitest'
import type { Json } from './api'
import { commandTitle } from './command-registry'
import { buildRowContextMenu } from './row-context-menu'

const defs: Json = {
  types: [
    { id: '200', key: 'product', kind: 'entity', singular: { en: 'Product' } },
    { id: '201', key: 'article', kind: 'entity', singular: { en: 'Article' } },
    { id: '202', key: 'supplier', kind: 'entity', singular: { en: 'Supplier' } },
    {
      id: '210',
      key: 'product_articles',
      kind: 'link',
      link: {
        from_types: ['200'],
        to_types: ['201'],
        from_label: { key: 'product', labels: { en: 'Product' } },
        to_label: { key: 'articles', labels: { en: 'Articles' } },
      },
    },
    {
      id: '211',
      key: 'supplier_articles',
      kind: 'link',
      link: {
        from_types: ['202'],
        to_types: ['201'],
        from_label: { key: 'supplier', labels: { en: 'Supplier' } },
        to_label: { key: 'articles', labels: { en: 'Articles' } },
      },
    },
    {
      id: '212',
      key: 'product_articles',
      kind: 'link',
      link: {
        from_types: ['200', '200'],
        to_types: ['201'],
        from_label: { key: 'product', labels: { en: 'Product' } },
        to_label: { key: 'articles', labels: { en: 'Articles' } },
      },
    },
    {
      id: '213',
      key: 'replaces',
      kind: 'link',
      link: {
        from_types: ['201'],
        to_types: ['201'],
        from_label: { key: 'replaces', labels: { en: 'Replaces' } },
        to_label: { key: 'replaced_by', labels: { en: 'Replaced by' } },
      },
    },
  ],
}

function menu(rowType: string) {
  const { target, items } = buildRowContextMenu({
    context: 'row',
    defs,
    rowType,
    target: { objectId: 'o1' },
  })
  const linkRoot = items.find((item) => item.id === 'link:to')
  return {
    items,
    titles: items.map((item) => commandTitle(item, target)),
    linkRoot,
    linkTitles: (linkRoot?.children ?? []).map((item) => commandTitle(item, target)),
  }
}

describe('row context menu', () => {
  it('nests link destinations under a single Link to row', () => {
    expect(menu('product').titles.filter((title) => title.startsWith('Link to')).length).toBe(1)
    expect(menu('product').linkTitles).toEqual(['Articles'])
    expect(menu('article').linkTitles).toEqual([
      'Product',
      'Supplier',
      'Replaced by',
      'Replaces',
    ])
    expect(menu('article').titles).toContain('Link to')
    expect(menu('article').titles).not.toContain('Link to Product')
  })

  it('labels Open from the clicked row type', () => {
    expect(menu('product').titles).toContain('Add to selection…')
    expect(menu('product').titles).not.toContain('Remove from selection')
    expect(menu('product').titles).toContain('Open Product')
    expect(menu('article').titles).toContain('Open Article')
    expect(menu('article').titles).not.toContain('Open Product')
  })

  it('offers Ask the agent when the menu has selected rows', () => {
    const { items } = buildRowContextMenu({
      context: 'row',
      defs,
      rowType: 'product',
      target: {
        objectId: 'o1',
        objects: [{ id: 'o1', typeKey: 'product' }],
      },
      selectedCount: 1,
    })
    expect(items.map((item) => item.id)).toContain('table:ask-agent')
  })

  it('offers Set field when the menu has selected rows', () => {
    const { items } = buildRowContextMenu({
      context: 'row',
      defs,
      rowType: 'product',
      target: {
        objectId: 'o1',
        objects: [
          { id: 'o1', typeKey: 'product' },
          { id: 'o2', typeKey: 'product' },
        ],
      },
      selectedCount: 2,
    })
    expect(items.map((item) => item.id)).toContain('table:set-field')
    expect(menu('product').items.map((item) => item.id)).not.toContain('table:set-field')
  })

  it('offers add to group when the menu has selected rows', () => {
    const { items } = buildRowContextMenu({
      context: 'row',
      defs,
      rowType: 'product',
      target: {
        objectId: 'o1',
        objects: [{ id: 'o1', typeKey: 'product' }],
      },
      selectedCount: 1,
    })
    expect(items.map((item) => item.id)).toContain('table:add-to-group')
  })

  it('offers Edit cell only for an editable cell', () => {
    const hidden = buildRowContextMenu({
      context: 'cell',
      defs,
      rowType: 'product',
      target: { objectId: 'o1', column: 'name' },
    })
    expect(hidden.items.map((item) => item.id)).not.toContain('cell:edit')
    const shown = buildRowContextMenu({
      context: 'cell',
      defs,
      rowType: 'product',
      target: { objectId: 'o1', column: 'name', columnEditable: true },
    })
    expect(shown.items.map((item) => item.id)).toContain('cell:edit')
    const command = shown.items.find((item) => item.id === 'cell:edit')
    expect(command).toBeTruthy()
    expect(commandTitle(command!, shown.target)).toBe('Edit cell')
  })

  it('offers to link the selection when several rows are selected', () => {
    const { items } = buildRowContextMenu({
      context: 'cell',
      defs,
      rowType: 'article',
      target: { objectId: 'o1' },
      selectedCount: 3,
    })
    expect(items.map((item) => commandTitle(item, { objectId: 'o1' }))).toContain('Link selected to…')
    expect(menu('article').titles).not.toContain('Link selected to…')
  })

  it('uses the reverse label for reverse-direction link entries', () => {
    const titles = menu('article').linkTitles
    expect(titles).toContain('Product')
    expect(titles).not.toContain('Articles')
  })
})
