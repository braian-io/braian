// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { REQUEST_ASK_AGENT, ensureAskAgentCommandRunner, requestAskAgent } from './ask-agent'
import { runCommand } from './command-registry'
import {
  agentContextForTable,
  publishFrame,
  publishSelectionScope,
  publishTable,
  readUiContext,
  resetUiContext,
  type SelectedObject,
} from './ui-context'

describe('ask agent from table selection', () => {
  beforeEach(() => {
    resetUiContext()
    vi.restoreAllMocks()
    ensureAskAgentCommandRunner()
  })

  it('pins context to the source table and keeps every selected id', () => {
    publishFrame({
      workspace: { id: 'ws', name: 'Products' },
      panes: [
        { id: 'v-table', type: 'object_table', title: 'Products', focused: true },
        { id: 'v-agent', type: 'agent', title: 'Agent', focused: false },
      ],
      focused: 'v-agent',
      language: 'en',
    })
    publishTable('v-table', 'tents', 'key:asc', 'type_key:=product', 'tents')
    const rows: SelectedObject[] = [
      { id: 'a', key: 'A-1', name: 'One', type: 'product' },
      { id: 'b', key: 'A-2', name: 'Two', type: 'product' },
    ]
    const context = agentContextForTable('v-table', rows)
    expect(context.focused).toBe('v-table')
    expect(context.q).toBe('tents')
    expect(context.filterExpression).toBe('type_key:=product')
    expect(context.selection.map((row) => row.id)).toEqual(['a', 'b'])
    expect(readUiContext().focused).toBe('v-agent')
  })

  it('records all-matching scope with filter instead of trimming to one row', () => {
    publishFrame({
      workspace: { id: 'ws', name: 'Products' },
      panes: [{ id: 'v-table', type: 'object_table', title: 'Products', focused: true }],
      focused: 'v-table',
      language: 'en',
    })
    publishTable('v-table', 'summer', 'key:asc', 'label:summer', 'summer')
    publishSelectionScope('v-table', { allMatching: true, total: 1200 })
    const context = agentContextForTable('v-table', [{ id: 'only', key: 'X', name: 'X', type: 'product' }])
    expect(context.selectionAllMatching).toBe(true)
    expect(context.selectionTotal).toBe(1200)
    expect(context.selection).toHaveLength(1)
    expect(context.q).toBe('summer')
  })

  it('dispatches compose without sending a user message', () => {
    const handler = vi.fn()
    window.addEventListener(REQUEST_ASK_AGENT, handler)
    requestAskAgent('v-table', [{ id: 'one', key: '1', name: 'One', type: 'product' }])
    expect(handler).toHaveBeenCalledTimes(1)
    const detail = (handler.mock.calls[0]?.[0] as CustomEvent).detail
    expect(detail.context.selection[0]?.id).toBe('one')
    window.removeEventListener(REQUEST_ASK_AGENT, handler)
  })

  it('routes table:ask-agent through the command registry', () => {
    const handler = vi.fn()
    window.addEventListener(REQUEST_ASK_AGENT, handler)
    runCommand('table:ask-agent', {
      viewId: 'v-table',
      objects: [{ id: 'x', typeKey: 'product' }, { id: 'y', typeKey: 'product' }],
    })
    expect(handler).toHaveBeenCalledTimes(1)
    const detail = (handler.mock.calls[0]?.[0] as CustomEvent).detail
    expect(detail.context.selection.map((row: SelectedObject) => row.id)).toEqual(['x', 'y'])
    window.removeEventListener(REQUEST_ASK_AGENT, handler)
  })
})