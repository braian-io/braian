import { describe, expect, it } from 'vitest'
import { batchLogActionPhrase, formatBatchLogLine } from './batch-log'
import { setUiLocale } from './i18n'
import { en } from './messages/en'
import { sv } from './messages/sv'

const at = new Date(2026, 9, 27, 10, 42).toISOString()

describe('formatBatchLogLine', () => {
  it('prints actor, diff count, op and local time as a sentence', () => {
    const line = formatBatchLogLine({
      seq: 4178,
      at,
      op: 'definitions',
      actor: 'admin@braian.io',
      diff: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`key${index}`, index])),
    })
    expect(line).toContain('admin@braian.io')
    expect(line).toContain('changed 12 definitions')
    expect(line).toContain('· 10:42')
  })

  it('uses bare verbs when there is no diff object', () => {
    const line = formatBatchLogLine({ seq: 4178, at, op: 'definitions', actor: 'admin@braian.io' })
    expect(line).toBe('admin@braian.io changed definitions · 10:42')
  })

  it('does not start with the sequence number', () => {
    const line = formatBatchLogLine({ seq: 4178, at, op: 'definitions', actor: 'admin@braian.io', diff: { a: 1 } })
    expect(line.startsWith('#4178')).toBe(false)
    expect(line.startsWith('admin@braian.io')).toBe(true)
  })

  it('formats create, delete and update rows in English', () => {
    expect(batchLogActionPhrase('create', 1)).toBe(en.batchLogCreateOne)
    expect(batchLogActionPhrase('delete', 2)).toBe(en.batchLogDeleteMany.replace('{count}', '2'))
    expect(batchLogActionPhrase('update', 1)).toBe(en.batchLogUpdateOne)
  })

  it('formats all four ops in Swedish with natural grammar', () => {
    setUiLocale('sv')
    expect(batchLogActionPhrase('create', 1)).toBe(sv.batchLogCreateOne)
    expect(batchLogActionPhrase('create', 3)).toBe(sv.batchLogCreateMany.replace('{count}', '3'))
    expect(batchLogActionPhrase('delete', 1)).toBe(sv.batchLogDeleteOne)
    expect(batchLogActionPhrase('update', 2)).toBe(sv.batchLogUpdateMany.replace('{count}', '2'))
    expect(batchLogActionPhrase('definitions', 1)).toBe(sv.batchLogDefinitionsOne)
    expect(batchLogActionPhrase('definitions', 4)).toBe(sv.batchLogDefinitionsMany.replace('{count}', '4'))
    setUiLocale('en')
  })
})