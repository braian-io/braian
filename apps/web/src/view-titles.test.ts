import { afterEach, describe, expect, it } from 'vitest'
import { copy, resetUiLocaleForTests, setUiLocale } from './i18n'
import { localizedStoredViewTitle, localizedViewTitle } from './view-titles'
import type { TypeName } from './type-labels'

const types: TypeName[] = [
  { id: '1', key: 'product', singular: 'Product', plural: 'Products' },
]

describe('localizedViewTitle', () => {
  afterEach(() => {
    resetUiLocaleForTests()
  })

  it('maps seeded view types to Swedish copy', () => {
    setUiLocale('sv')
    expect(localizedStoredViewTitle('History', 'history')).toBe(copy.history)
    expect(localizedViewTitle({ type: 'history', title: 'History' }, types)).toBe(copy.history)
  })

  it('keeps custom structure tree titles for peer source labels', () => {
    expect(
      localizedViewTitle({ type: 'structure_tree', title: 'Renamed pantry', state: {} }, types),
    ).toBe('Renamed pantry')
  })

  it('keeps the model graph tab title', () => {
    expect(localizedViewTitle({ type: 'graph', title: 'Model graph', state: { source: 'data_model' } }, types)).toBe(
      copy.modelGraph,
    )
  })

  it('keeps data model pane titles distinct from the workspace name', () => {
    expect(
      localizedViewTitle({ type: 'data_model', title: 'Structures', state: { mode: 'tree' } }, types),
    ).toBe(copy.structures)
    expect(
      localizedViewTitle({ type: 'data_model', title: 'Type attributes', state: { mode: 'classes' } }, types),
    ).toBe(copy.typeAttributes)
  })

  it('uses the bound type plural for object tables', () => {
    expect(
      localizedViewTitle(
        { type: 'object_table', title: 'Products', state: { type_key: 'product' } },
        types,
      ),
    ).toBe('Products')
  })
})