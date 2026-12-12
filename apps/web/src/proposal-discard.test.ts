import { describe, expect, it, vi, beforeEach } from 'vitest'
import { api } from './api'
import { discardProposalOnce, resetProposalAutoDiscardState } from './proposal-discard'

describe('discardProposalOnce', () => {
  beforeEach(() => {
    resetProposalAutoDiscardState()
    vi.restoreAllMocks()
  })

  it('deduplicates concurrent discard POSTs for one proposal', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({}))
    await Promise.all([
      discardProposalOnce('p1', { status: 'open' }),
      discardProposalOnce('p1', { status: 'open' }),
    ])
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('auto-discard runs once per proposal per session', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({}))
    await discardProposalOnce('p1', { auto: true, status: 'open' })
    await discardProposalOnce('p1', { auto: true, status: 'open' })
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('skips discard when the proposal is not open', async () => {
    const post = vi.spyOn(api, 'post').mockImplementation(async () => ({}))
    await discardProposalOnce('p1', { auto: true, status: 'discarded' })
    expect(post).not.toHaveBeenCalled()
  })
})