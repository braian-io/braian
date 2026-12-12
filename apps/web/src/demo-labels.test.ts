import { afterEach, describe, expect, it } from 'vitest'
import { copy, resetUiLocaleForTests, setUiLocale } from './i18n'
import { workspaceDisplayName } from './demo-labels'

afterEach(() => {
  resetUiLocaleForTests()
})

describe('workspaceDisplayName', () => {
  it('follows UI locale for canonical share tokens', () => {
    setUiLocale('en')
    expect(workspaceDisplayName('Data model', 'braian-model')).toBe(copy.dataModel)
    setUiLocale('sv')
    const localized = copy.dataModel
    expect(workspaceDisplayName('Data model', 'braian-model')).toBe(localized)
    expect(localized).not.toBe('Data model')
    expect(workspaceDisplayName('Review', 'braian-review')).toBe(copy.reviewWorkspace)
  })
})