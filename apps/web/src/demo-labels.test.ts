import { afterEach, describe, expect, it } from 'vitest'
import { resetUiLocaleForTests, setUiLocale } from './i18n'
import { sv } from './messages/sv'
import { workspaceDisplayName, workspaceTabLabel } from './demo-labels'
import { typeShareToken } from './type-workspaces'

afterEach(() => {
  resetUiLocaleForTests()
})

describe('workspaceDisplayName', () => {
  it('follows UI locale for canonical share tokens', () => {
    setUiLocale('sv')
    expect(workspaceDisplayName('Data model', 'braian-model')).toBe(sv.dataModel)
    expect(workspaceDisplayName('Review', 'braian-review')).toBe(sv.reviewWorkspace)
  })
})

describe('workspaceTabLabel', () => {
  it('keeps type workspaces in Swedish when locale is sv', () => {
    setUiLocale('sv')
    const types = [{ id: '1', key: 'product', singular: 'Product', plural: 'Produkter', kind: 'entity' as const }]
    expect(workspaceTabLabel('Products', typeShareToken('product'), types)).toBe('Produkter')
  })
})