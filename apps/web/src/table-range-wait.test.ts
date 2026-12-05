import { describe, expect, it } from 'vitest'
import { bulkSelectionReady } from './table-range-wait'

describe('bulkSelectionReady', () => {
  const bounds = { start: 0, end: 99 }

  it('blocks while range bounds are still loading', () => {
    expect(bulkSelectionReady(bounds, null)).toBe(false)
    expect(bulkSelectionReady(bounds, 'success')).toBe(false)
  })

  it('allows actions when no load was in flight', () => {
    expect(bulkSelectionReady(null, null)).toBe(true)
  })

  it('allows actions after a successful range load', () => {
    expect(bulkSelectionReady(null, 'success')).toBe(true)
  })

  it('blocks after a failed or cancelled range load', () => {
    expect(bulkSelectionReady(null, 'failed')).toBe(false)
    expect(bulkSelectionReady(null, 'cancelled')).toBe(false)
  })
})