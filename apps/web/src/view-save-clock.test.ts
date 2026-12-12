import { describe, expect, it } from 'vitest'
import { readViewClock, recordViewClock, resetViewClocksForTests, resolveViewExpectedAt } from './view-save-clock'

describe('view-save-clock', () => {
  it('records and reads the newest server receipt per view', () => {
    resetViewClocksForTests()
    expect(readViewClock('v1')).toBeUndefined()
    recordViewClock('v1', '2026-11-26T08:00:00Z')
    expect(readViewClock('v1')).toBe('2026-11-26T08:00:00Z')
    recordViewClock('v1', '2026-11-26T09:00:00Z')
    expect(readViewClock('v1')).toBe('2026-11-26T09:00:00Z')
  })

  it('prefers the shared clock over a stale render prop', () => {
    resetViewClocksForTests()
    recordViewClock('v1', '2026-11-26T09:00:00Z')
    expect(resolveViewExpectedAt('v1', '2026-11-26T07:00:00Z')).toBe('2026-11-26T09:00:00Z')
    expect(resolveViewExpectedAt('v2', '2026-11-26T07:00:00Z')).toBe('2026-11-26T07:00:00Z')
  })

  it('ignores older workspace GET receipts after a newer POST', () => {
    resetViewClocksForTests()
    recordViewClock('v1', '2026-11-26T09:00:00Z')
    recordViewClock('v1', '2026-11-26T08:00:00Z')
    expect(readViewClock('v1')).toBe('2026-11-26T09:00:00Z')
  })
})