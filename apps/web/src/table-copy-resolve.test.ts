import { describe, expect, it, vi } from 'vitest'
import { BATCH_GET_LIMIT } from './batch'
import { resolveTableCopyRows, tableCopyNeedsConfirm } from './table-copy-resolve'
import type { TableCopyRow } from './table-copy-tsv'
import type { SearchListPage } from './table-list-pages'

function row(id: string, name: string): TableCopyRow {
  return { id, key: id, type: 'product', version: '1', name, status: 'draft', doc: {} }
}

describe('tableCopyNeedsConfirm', () => {
  it('asks before very large copies', () => {
    expect(tableCopyNeedsConfirm(BATCH_GET_LIMIT)).toBe(false)
    expect(tableCopyNeedsConfirm(BATCH_GET_LIMIT + 1)).toBe(true)
  })
})

describe('resolveTableCopyRows', () => {
  it('loads missing rows from later search pages for all-matching selections', async () => {
    const pages: SearchListPage[] = [
      {
        found: 3,
        hits: [
          { document: { id: 'a', key: 'A' } },
          { document: { id: 'b', key: 'B' } },
        ],
      },
      {
        found: 3,
        hits: [{ document: { id: 'c', key: 'C' } }],
      },
    ]
    const loadPage = vi.fn(async (page: number) => pages[page - 1]!)
    const resolved = await resolveTableCopyRows({
      chosen: ['a', 'b', 'c'],
      known: [row('a', 'Alpha')],
      perPage: 2,
      loadPage,
      mapHit: (hit) => {
        const doc = (hit as { document?: { id?: string; key?: string } }).document
        const id = String(doc?.id ?? '')
        return id ? row(id, id.toUpperCase()) : null
      },
    })
    expect(resolved.map((item) => item.id)).toEqual(['a', 'b', 'c'])
    expect(loadPage).toHaveBeenCalledTimes(2)
  })

  it('copies nothing when a selected id never appears in search results', async () => {
    await expect(resolveTableCopyRows({
      chosen: ['a', 'missing'],
      known: [row('a', 'Alpha')],
      perPage: 100,
      loadPage: async () => ({ found: 1, hits: [{ document: { id: 'a' } }] }),
      mapHit: (hit) => {
        const doc = (hit as { document?: { id?: string } }).document
        const id = String(doc?.id ?? '')
        return id ? row(id, id) : null
      },
    })).rejects.toThrow(/Could not load every selected row/)
  })
})