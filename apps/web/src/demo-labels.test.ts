import { afterEach, describe, expect, it } from 'vitest'
import { copy, resetUiLocaleForTests, setUiLocale } from './i18n'
import { jobTypeDisplayTitle, proposalDisplayTitle, workspaceDisplayName } from './demo-labels'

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

describe('jobTypeDisplayTitle', () => {
  it('localizes bulk write and import job types', () => {
    setUiLocale('sv')
    expect(jobTypeDisplayTitle('bulk_write')).toBe(copy.bulkWrite)
    expect(jobTypeDisplayTitle('Import')).toBe(copy.importJob)
  })
})

describe('proposalDisplayTitle', () => {
  it('localizes the seeded agent proposal title in Swedish', () => {
    setUiLocale('sv')
    expect(proposalDisplayTitle('Agent proposal')).toBe(copy.agentProposalTitle)
    expect(proposalDisplayTitle('Custom title')).toBe('Custom title')
  })
})