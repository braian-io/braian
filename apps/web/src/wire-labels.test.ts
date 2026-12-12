import { describe, expect, it } from 'vitest'
import { batchOpLabel, wireStatusLabel } from './wire-labels'

describe('wireStatusLabel', () => {
  it('keeps unknown wire values and localizes known statuses', () => {
    expect(wireStatusLabel('accepted')).toBe('Accepted')
    expect(wireStatusLabel('succeeded')).toBe('Succeeded')
    expect(wireStatusLabel('custom_status')).toBe('custom_status')
    expect(wireStatusLabel('pending')).toBe('Pending')
  })
})

describe('batchOpLabel', () => {
  it('localizes known batch log operation names', () => {
    expect(batchOpLabel('definitions')).toBe('definitions')
    expect(batchOpLabel('create')).toBe('create')
    expect(batchOpLabel('update')).toBe('update')
  })
})