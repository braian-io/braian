import { describe, expect, it, beforeEach } from 'vitest'
import {
  agentContextForTable,
  AGENT_SELECTION_CAP,
  enrichSelection,
  panesFromCatalog,
  publishFrame,
  publishMarked,
  publishSelection,
  publishSelectionScope,
  publishTable,
  readMarkedSelection,
  readUiContext,
  resetUiContext,
} from './ui-context'

const id = '018f1000-0000-7000-8000-000000000011'

describe('ui context', () => {
  beforeEach(() => resetUiContext())

  it('resolves a marked row to the object open in detail', () => {
    publishFrame({
      workspace: { id: 'ws', name: 'Enrich objects' },
      panes: panesFromCatalog(['v-table', 'v-detail', 'v-graph'], 'v-table', [
        { id: 'v-table', type: 'object_table', title: 'Objects' },
        { id: 'v-detail', type: 'object_detail', title: 'Detail' },
        { id: 'v-graph', type: 'graph', title: 'Graph' },
      ]),
      focused: 'v-table',
      language: 'sv',
    })
    publishTable('v-table', '', 'key:asc', 'type_key:=article')
    publishMarked(id)
    publishSelection('v-table', [{ id, key: 'SYN-000001', name: '', type: 'article' }])
    enrichSelection({ id, key: 'SYN-000001', name: 'Insulation 2', type: 'article' })
    const snap = readUiContext()
    expect(snap.selection).toEqual([{ id, key: 'SYN-000001', name: 'Insulation 2', type: 'article' }])
    expect(snap.panes.map((pane) => pane.type)).toEqual(['object_table', 'object_detail', 'graph'])
    expect(snap.panes.find((pane) => pane.focused)?.id).toBe('v-table')
    expect(snap.filter).toBe('')
    expect(snap.filterExpression).toBe('type_key:=article')
    expect(snap.sort).toBe('key:asc')
    expect(snap.language).toBe('sv')
    expect(snap.workspace?.name).toBe('Enrich objects')
  })

  it('caps agent selection with a total count instead of shrinking to the active row', () => {
    publishFrame({
      workspace: { id: 'ws', name: 'Demo' },
      panes: [{ id: 'v-table', type: 'object_table', title: 'Objects', focused: true }],
      focused: 'v-table',
      language: 'en',
    })
    const rows = Array.from({ length: AGENT_SELECTION_CAP + 5 }, (_, index) => ({
      id: `id-${index}`,
      key: `K-${index}`,
      name: `Row ${index}`,
      type: 'product',
    }))
    const context = agentContextForTable('v-table', rows)
    expect(context.selection).toHaveLength(AGENT_SELECTION_CAP)
    expect(context.selectionTotal).toBe(AGENT_SELECTION_CAP + 5)
    expect(context.selection[0]?.id).toBe('id-0')
  })

  it('reports all-matching scope on the agent context', () => {
    publishFrame({
      workspace: { id: 'ws', name: 'Demo' },
      panes: [{ id: 'v-table', type: 'object_table', title: 'Products', focused: true }],
      focused: 'v-table',
      language: 'en',
    })
    publishTable('v-table', 'ham', '', 'name:=ham', 'ham')
    publishSelectionScope('v-table', { allMatching: true, total: 42 })
    const context = agentContextForTable('v-table', [{ id: 'a', key: 'A', name: 'A', type: 'product' }])
    expect(context.selectionAllMatching).toBe(true)
    expect(context.selectionTotal).toBe(42)
    expect(context.q).toBe('ham')
  })

  it('keeps the marked object type so a table can restore a URL selection', () => {
    publishMarked(id, 'product')
    expect(readMarkedSelection()).toEqual({ id, key: '', name: '', type: 'product' })
    publishMarked(null)
    expect(readMarkedSelection()).toBeNull()
  })
})
