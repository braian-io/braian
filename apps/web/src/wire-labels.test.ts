import { describe, expect, it } from 'vitest'
import { wireStatusLabel } from './wire-labels'

describe('wireStatusLabel', () => {
  it('keeps unknown wire values and localizes known statuses', () => {
    expect(wireStatusLabel('accepted')).toBe('Accepted')
    expect(wireStatusLabel('succeeded')).toBe('Succeeded')
    expect(wireStatusLabel('custom_status')).toBe('custom_status')
  })
})