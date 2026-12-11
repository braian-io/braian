import { afterEach, describe, expect, it } from 'vitest'
import { copy, resetUiLocaleForTests, setUiLocale } from './i18n'
import { localizedStoredViewTitle, localizedViewTitle } from './view-titles'
import type { TypeName } from './type-labels'

const types: TypeName[] = [
  { id: '1', key: 'product', singular: 'Produkt', plural: 'Produkter' },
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

  it('uses the bound type plural for object tables', () => {
    expect(
      localizedViewTitle(
        { type: 'object_table', title: 'Products', state: { type_key: 'product' } },
        types,
      ),
    ).toBe('Produkter')
  })
})