import { describe, expect, it } from 'vitest'
import {
  activityActionLabel,
  activityChangeText,
  activityDeltaText,
  activityFiltersFromState,
  activityQuery,
  activityRowOpensObject,
  activityValueText,
  dateBound,
  type ActivityItem,
} from './activity-model'
import { formatTimestamp } from './format'

const item = (patch: Partial<ActivityItem> = {}): ActivityItem => ({
  id: 'change:1',
  at: '2026-12-25T12:00:00Z',
  kind: 'edit',
  op: 'update',
  actor: 'ada',
  on_behalf_of: null,
  catalog: { id: 'c1', key: 'product', name: 'Product' },
  entity: { kind: 'object', id: 'o1', key: 'SKU-1', name: 'Chair', deleted: false, gone: false },
  delta: [{ field: 'name', before: 'Chair', after: 'Table' }],
  proposal_id: null,
  proposal_title: null,
  proposal_status: null,
  ...patch,
})

describe('activity filters', () => {
  it('reads known filters from view state and drops unknown kinds', () => {
    expect(activityFiltersFromState({ kind: 'edit', catalog: 'product', q: 'Chair', from: '2026-12-01', extra: 1 })).toEqual({
      kind: 'edit',
      catalog: 'product',
      q: 'Chair',
      from: '2026-12-01',
      to: '',
    })
    expect(activityFiltersFromState({ kind: 'nope' }).kind).toBe('')
  })

  it('builds a query from filters and a cursor', () => {
    const query = activityQuery({ kind: 'delete', catalog: 'product', q: 'Chair', from: '2026-12-01', to: '2026-12-02' }, 'cursor', 50)
    expect(query.kind).toBe('delete')
    expect(query.catalog).toBe('product')
    expect(query.q).toBe('Chair')
    expect(query.before).toBe('cursor')
    expect(String(query.from)).toBe(dateBound('2026-12-01', false))
    expect(String(query.to)).toBe(dateBound('2026-12-02', true))
  })
})

describe('activity rows', () => {
  it('uses exact action verbs and stored deltas', () => {
    expect(activityActionLabel(item(), { edit: 'Edited', accepted: 'Accepted', discarded: 'Discarded' })).toBe('Edited')
    expect(activityActionLabel(item({ kind: 'proposal', proposal_status: 'discarded', op: 'discarded' }), {
      edit: 'Edited',
      accepted: 'Accepted',
      discarded: 'Discarded',
    })).toBe('Discarded')
    expect(activityDeltaText([{ field: 'name', before: 'Chair', after: 'Table' }])).toBe('name Chair to Table')
    expect(activityDeltaText([{ field: '018f0000-0000-7000-8000-000000000101', before: 'Chair', after: 'Table' }])).toBe('Updated field Chair to Table')
    expect(activityDeltaText([
      { field: '018f0000-0000-7000-8000-000000000101', before: 'Chair', after: 'Table' },
      { field: '018f0000-0000-7000-8000-000000000103', before: 'draft', after: 'ready' },
    ])).toBe('Multiple fields Chair to Table, Multiple fields draft to ready')
  })

  it('unwraps localized JSON and value wrappers for the change column', () => {
    const jsonName = '{"en":"Mature cheddar (test)"}'
    const jsonAfter = '{"en":"Mature cheddar"}'
    expect(activityValueText(jsonName)).toBe('Mature cheddar (test)')
    expect(activityValueText('{"value":"7"}')).toBe('7')
    expect(activityDeltaText([{ field: 'Name', before: jsonName, after: jsonAfter }])).toBe(
      'Name Mature cheddar (test) to Mature cheddar',
    )
    expect(activityDeltaText([{ field: 'Sort order', before: '{"value":"7"}', after: '{"value":"0"}' }])).toBe(
      'Sort order 7 to 0',
    )
  })

  it('falls back when an edited row has no delta lines', () => {
    const empty = item({ delta: [] })
    expect(activityChangeText(empty, 'to', 'Updated field', 'Multiple fields', '—')).toBe('Updated field')
    expect(activityChangeText(item({ kind: 'delete', delta: [] }), 'to', 'Updated field', 'Multiple fields', '—')).toBe('—')
  })

  it('opens a live object and keeps a gone object closed', () => {
    expect(activityRowOpensObject(item())).toBe(true)
    expect(activityRowOpensObject(item({ entity: { kind: 'link', id: 'l1', key: null, name: 'Contains', deleted: false, gone: false } }))).toBe(true)
    expect(activityRowOpensObject(item({ entity: { kind: 'object', id: 'o1', key: 'SKU-1', name: 'Chair', deleted: true, gone: true } }))).toBe(false)
  })

  it('formats timestamps in local time', () => {
    const formatted = formatTimestamp('2026-12-25T12:00:00Z')
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    expect(formatted.includes('T')).toBe(false)
    expect(formatted.includes('Z')).toBe(false)
  })
})
