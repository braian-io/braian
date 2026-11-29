import { beforeEach, describe, expect, it, vi } from 'vitest'
import { linkedPeerIds } from './peer-source'

const { get } = vi.hoisted(() => ({
  get: vi.fn(),
}))

vi.mock('./api', () => ({
  api: { get },
}))

function queryObject(options: unknown): string {
  const record = options as { params?: { query?: { object?: string } } }
  return String(record.params?.query?.object ?? '')
}

describe('linkedPeerIds', () => {
  beforeEach(() => {
    get.mockReset()
  })

  it('returns the union of peers for every source id without duplicates', async () => {
    get.mockImplementation(async (_path, options) => {
      const object = queryObject(options)
      if (object === 'p1') {
        return [{ link_type: 'product_articles', links: [{ peer_type: 'article', peer_id: 'a1' }, { peer_type: 'article', peer_id: 'a-shared' }] }]
      }
      if (object === 'p2') {
        return [{ link_type: 'product_articles', links: [{ peer_type: 'article', peer_id: 'a2' }, { peer_type: 'article', peer_id: 'a-shared' }] }]
      }
      return []
    })
    const ids = await linkedPeerIds(['p1', 'p2'], 'article', 'product_articles')
    expect(ids.sort()).toEqual(['a-shared', 'a1', 'a2'].sort())
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('skips failed lookups and still returns peers from the rest', async () => {
    get.mockImplementation(async (_path, options) => {
      if (queryObject(options) === 'bad') throw new Error('gone')
      return [{ links: [{ peer_type: 'article', peer_id: 'a1' }] }]
    })
    await expect(linkedPeerIds(['bad', 'p1'], 'article')).resolves.toEqual(['a1'])
  })

  it('filters by link type and target type', async () => {
    get.mockResolvedValue([
      {
        link_type: 'other',
        links: [{ peer_type: 'article', peer_id: 'skip' }],
      },
      {
        link_type: 'product_articles',
        links: [
          { peer_type: 'product', peer_id: 'skip' },
          { peer_type: 'article', peer_id: 'keep' },
        ],
      },
    ])
    await expect(linkedPeerIds(['p1'], 'article', 'product_articles')).resolves.toEqual(['keep'])
  })
})