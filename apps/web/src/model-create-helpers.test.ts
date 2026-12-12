import { describe, expect, it } from 'vitest'
import { applyModelNameAutoFill, slugFromModelName } from './model-create-helpers'

describe('model create autofill', () => {
  it('slugifies the name into key until key is touched', () => {
    expect(slugFromModelName('Fresh Cheese')).toBe('fresh_cheese')
    const next = applyModelNameAutoFill('Fresh Cheese', { name: '', key: '', plural: '' }, { key: false, plural: false })
    expect(next.key).toBe('fresh_cheese')
    expect(next.plural).toBe('Fresh Cheeses')
  })

  it('stops auto key when the user edited key', () => {
    const next = applyModelNameAutoFill('Other', { name: 'X', key: 'mine', plural: '' }, { key: true, plural: false })
    expect(next.key).toBe('mine')
  })
})