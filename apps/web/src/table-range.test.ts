import { describe, expect, it } from 'vitest'
import { idsForIndexRange, indexRange, pagesCovering } from './table-range'

describe('table range pages', () => {
  it('covers every page between two indexes, including the ends', () => {
    expect(pagesCovering(0, 249, 100)).toEqual([1, 2, 3])
    expect(pagesCovering(100, 100, 100)).toEqual([2])
    expect(pagesCovering(99, 100, 100)).toEqual([1, 2])
    expect(pagesCovering(5, 1, 100)).toEqual([])
  })

  it('uses the anchor when it is set and the focus when it is not', () => {
    expect(indexRange(0, 249)).toEqual({ start: 0, end: 249 })
    expect(indexRange(40, 10)).toEqual({ start: 10, end: 40 })
    expect(indexRange(-1, 4)).toEqual({ start: 4, end: 4 })
  })

  it('returns null while any index in the span is missing', () => {
    const rows = new Map<number, { id: string }>([
      [0, { id: 'a' }],
      [1, { id: 'b' }],
      [3, { id: 'd' }],
    ])
    expect(idsForIndexRange(rows, 0, 1)).toEqual(['a', 'b'])
    expect(idsForIndexRange(rows, 0, 3)).toBeNull()
  })
})