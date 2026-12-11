import { describe, expect, it, vi } from 'vitest'
import {
  fetchAllOpenProposalIds,
  OPEN_PROPOSAL_PAGE,
  PROPOSAL_LIST_PAGE,
  suggestionIndex,
  fetchProposalListPage,
} from './proposals-list'

vi.mock('./api', () => ({
  api: {
    get: vi.fn(),
  },
}))

import { api } from './api'

describe('suggestionIndex', () => {
  it('maps pending object counts by id', () => {
    const map = suggestionIndex({
      pending: {
        objects: [
          { object_id: 'obj-a', count: 2 },
          { object_id: 'obj-b', count: 1 },
        ],
      },
    })
    expect(map.get('obj-a')).toBe(2)
    expect(map.get('obj-b')).toBe(1)
  })
})

describe('fetchAllOpenProposalIds', () => {
  it('paginates past the default first page', async () => {
    const get = vi.mocked(api.get)
    const open = (offset: number, count: number, total: number) => ({
      total,
      proposals: Array.from({ length: count }, (_, index) => ({
        id: `open-${offset + index}`,
        status: 'open',
      })),
    })
    get.mockImplementation(async (_path, options) => {
      const offset = Number((options as { params?: { query?: { offset?: number } } })?.params?.query?.offset ?? 0)
      if (offset === 0) return open(0, OPEN_PROPOSAL_PAGE, 250) as never
      if (offset === OPEN_PROPOSAL_PAGE) return open(OPEN_PROPOSAL_PAGE, 50, 250) as never
      return open(offset, 0, 250) as never
    })
    const ids = await fetchAllOpenProposalIds()
    expect(ids).toHaveLength(250)
    expect(get).toHaveBeenCalledTimes(2)
  })
})

describe('fetchProposalListPage', () => {
  it('requests offset and limit', async () => {
    const get = vi.mocked(api.get)
    get.mockResolvedValueOnce({ proposals: [], total: 0 } as never)
    await fetchProposalListPage(50, PROPOSAL_LIST_PAGE)
    expect(get).toHaveBeenCalledWith('/v1/proposals', {
      params: { query: { offset: 50, limit: PROPOSAL_LIST_PAGE } },
    })
  })
})