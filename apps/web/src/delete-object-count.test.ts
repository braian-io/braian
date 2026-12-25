import { describe, expect, it, vi, afterEach } from 'vitest'
import { deleteCountErrorMessage, loadDeleteCounts } from './delete-object-count'
import { ObjectReadTimeoutError } from './object-gone'

const mock = vi.hoisted(() => {
  const get = vi.fn()
  const del = vi.fn()
  return { get, del }
})

vi.mock('./api', () => ({
  api: {
    get: (...args: unknown[]) => mock.get(...args),
    delete: (...args: unknown[]) => mock.del(...args),
  },
}))

afterEach(() => {
  mock.get.mockReset()
  mock.del.mockReset()
  vi.useRealTimers()
})

describe('loadDeleteCounts', () => {
  it('returns merged counts when dry-run and object reads succeed', async () => {
    mock.get.mockResolvedValue({ id: 'a', links: [] })
    mock.del.mockResolvedValue({ objects: 1, links: 0, sentence: '', detail: [] })
    const result = await loadDeleteCounts(['a'], new AbortController().signal)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.counts.objects).toBe(1)
      expect(result.counts.sentence).toContain('1 object')
    }
  })

  it('surfaces failures instead of hanging', async () => {
    mock.get.mockResolvedValue({ id: 'a', links: [] })
    mock.del.mockRejectedValue(new Error('Server said no'))
    const result = await loadDeleteCounts(['a'], new AbortController().signal)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('Server said no')
  })

  it('keeps counts for the ids that loaded when one dry-run fails', async () => {
    mock.get.mockImplementation(async (_path: string, init: { params: { path: { id: string } } }) => ({
      id: init.params.path.id,
      links: [],
    }))
    mock.del.mockImplementation(async (_path: string, init: { params: { path: { id: string } } }) => {
      if (init.params.path.id === 'b') throw new Error('Server said no')
      return { objects: 1, links: 0, sentence: '', detail: [] }
    })
    const result = await loadDeleteCounts(['a', 'b'], new AbortController().signal)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.counts.objects).toBe(2)
      expect(result.warning).toContain('1')
    }
  })

  it('maps read timeouts to a stable message', () => {
    expect(deleteCountErrorMessage(new ObjectReadTimeoutError())).toContain('timed out')
  })
})