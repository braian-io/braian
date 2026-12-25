import { describe, expect, it } from 'vitest'
import { uniqueNonEmpty, uniqueStrings } from './unique'

describe('unique string helpers', () => {
  it('keeps first-seen order and drops later duplicates', () => {
    expect(uniqueStrings(['b', 'a', 'b', 'c', 'a'])).toEqual(['b', 'a', 'c'])
  })

  it('drops empty values before uniquing', () => {
    expect(uniqueNonEmpty(['a', '', 'b', 'a', '', 'c'])).toEqual(['a', 'b', 'c'])
    expect(uniqueNonEmpty([])).toEqual([])
  })
})
