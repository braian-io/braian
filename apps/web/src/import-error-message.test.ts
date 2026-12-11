import { afterEach, describe, expect, it } from 'vitest'
import { copy } from './i18n'
import { resetUiLocaleForTests, setUiLocale } from './i18n'
import { importErrorLines, importErrorMessage } from './import-error-message'

afterEach(() => {
  resetUiLocaleForTests()
})

describe('importErrorMessage', () => {
  it('localizes known codes in English', () => {
    expect(importErrorMessage({ code: 'unknown_type', message: 'That object type does not exist.' }))
      .toBe(copy.importErrorUnknownType)
    expect(importErrorMessage({ code: 'duplicate_id', message: 'Same id as row 2', row: 2 }))
      .toBe('Same id as row 2')
  })

  it('localizes duplicate_id in Swedish', () => {
    setUiLocale('sv')
    expect(importErrorMessage({ code: 'duplicate_id', row: 4 }))
      .toBe('Samma id som rad 4')
  })

  it('collects localized lines', () => {
    setUiLocale('sv')
    expect(importErrorLines([{ code: 'unknown_type', message: 'ignored' }]))
      .toEqual(['Den objekttypen finns inte.'])
  })
})