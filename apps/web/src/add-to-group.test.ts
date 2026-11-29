import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REQUEST_ADD_TO_GROUP,
  ensureAddToGroupCommandRunner,
  requestAddToGroup,
} from './add-to-group'
import { runCommand } from './command-registry'

describe('add to group command routing', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
    })
    ensureAddToGroupCommandRunner()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('dispatches to the focused table view', () => {
    const dispatch = vi.mocked(window.dispatchEvent)
    runCommand('table:add-to-group', {
      viewId: 'v1',
      objects: [{ id: 'a', typeKey: 'product' }, { id: 'b', typeKey: 'product' }],
    })
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: REQUEST_ADD_TO_GROUP }))
    const event = dispatch.mock.calls[0]![0] as CustomEvent<{ viewId: string; ids: string[] }>
    expect(event.detail).toEqual({ viewId: 'v1', ids: ['a', 'b'] })
  })

  it('requests by view id', () => {
    const dispatch = vi.mocked(window.dispatchEvent)
    requestAddToGroup('table-9', ['x', 'y', 'x'])
    const event = dispatch.mock.calls.at(-1)![0] as CustomEvent<{ viewId: string; ids: string[] }>
    expect(event.detail).toEqual({ viewId: 'table-9', ids: ['x', 'y'] })
  })
})