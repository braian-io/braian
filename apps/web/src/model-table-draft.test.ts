// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cancelModelTableLeave,
  confirmModelTableLeaveDiscard,
  flushModelTableDraftToStaged,
  modelTableDraftDirty,
  modelTableLeaveRequest,
  registerModelTableDraft,
  tryChooseModelSelection,
  tryModelTableLeave,
} from './model-table-draft'
import { chooseModelSelection, getModelSelection } from './model-selection'

vi.mock('./model-selection', async () => {
  const actual = await vi.importActual<typeof import('./model-selection')>('./model-selection')
  return { ...actual, chooseModelSelection: vi.fn(actual.chooseModelSelection) }
})

describe('model table draft guard', () => {
  afterEach(() => {
    registerModelTableDraft(null)
    cancelModelTableLeave()
    vi.mocked(chooseModelSelection).mockClear()
  })

  it('passes through selection when the table is clean', () => {
    registerModelTableDraft({
      dirty: () => false,
      discard: () => undefined,
      review: async () => undefined,
    })
    tryChooseModelSelection({ kind: 'type', typeKey: 'article' })
    expect(chooseModelSelection).toHaveBeenCalledWith({ kind: 'type', typeKey: 'article' })
    expect(modelTableLeaveRequest()).toBeNull()
  })

  it('drops a pending leave request when the table unmounts', () => {
    registerModelTableDraft({
      dirty: () => true,
      discard: () => undefined,
      review: async () => undefined,
    })
    tryChooseModelSelection({ kind: 'type', typeKey: 'article' })
    expect(modelTableLeaveRequest()).toBeTruthy()
    registerModelTableDraft(null)
    expect(modelTableLeaveRequest()).toBeNull()
  })

  it('flushToDraft stages without calling review', async () => {
    let dirty = true
    const flush = vi.fn(async () => {
      dirty = false
    })
    const review = vi.fn(async () => undefined)
    registerModelTableDraft({
      dirty: () => dirty,
      discard: () => {
        dirty = false
      },
      review,
      flushToDraft: flush,
    })
    await expect(flushModelTableDraftToStaged()).resolves.toBe(true)
    expect(flush).toHaveBeenCalled()
    expect(review).not.toHaveBeenCalled()
  })

  it('blocks leaving the table when only leaveDirty is set', () => {
    const action = vi.fn()
    registerModelTableDraft({
      dirty: () => false,
      leaveDirty: () => true,
      discard: () => undefined,
      review: async () => undefined,
    })
    tryModelTableLeave(action)
    expect(action).not.toHaveBeenCalled()
    expect(modelTableLeaveRequest()).toBeTruthy()
  })

  it('switches type when only leaveDirty is set', () => {
    registerModelTableDraft({
      dirty: () => false,
      leaveDirty: () => true,
      discard: () => undefined,
      review: async () => undefined,
    })
    expect(modelTableDraftDirty()).toBe(true)
    tryChooseModelSelection({ kind: 'type', typeKey: 'article' })
    expect(chooseModelSelection).toHaveBeenCalledWith({ kind: 'type', typeKey: 'article' })
    expect(modelTableLeaveRequest()).toBeNull()
  })

  it('blocks selection and discard clears the draft before navigating', async () => {
    const discard = vi.fn()
    registerModelTableDraft({
      dirty: () => true,
      discard,
      review: async () => undefined,
    })
    chooseModelSelection({ kind: 'type', typeKey: 'product' })
    tryChooseModelSelection({ kind: 'type', typeKey: 'article' })
    expect(chooseModelSelection).not.toHaveBeenCalledWith({ kind: 'type', typeKey: 'article' })
    expect(modelTableLeaveRequest()).toBeTruthy()
    await confirmModelTableLeaveDiscard()
    expect(discard).toHaveBeenCalled()
    expect(getModelSelection()).toEqual({ kind: 'type', typeKey: 'article' })
  })

  it('keeps the leave dialog open when discard fails', async () => {
    const action = vi.fn()
    const discard = vi.fn(async () => {
      throw new Error('Could not discard the draft')
    })
    registerModelTableDraft({
      dirty: () => true,
      discard,
      review: async () => undefined,
    })
    tryModelTableLeave(action)
    await expect(confirmModelTableLeaveDiscard()).rejects.toThrow('Could not discard the draft')
    expect(action).not.toHaveBeenCalled()
    expect(modelTableLeaveRequest()).toBeTruthy()
  })

  it('runs the pending navigation after async discard re-registers the table', async () => {
    const action = vi.fn()
    let dirty = true
    const discard = vi.fn(async () => {
      dirty = false
      registerModelTableDraft({
        dirty: () => dirty,
        discard,
        review: async () => undefined,
      })
    })
    registerModelTableDraft({
      dirty: () => dirty,
      discard,
      review: async () => undefined,
    })
    tryModelTableLeave(action)
    await confirmModelTableLeaveDiscard()
    expect(discard).toHaveBeenCalled()
    expect(action).toHaveBeenCalled()
    expect(modelTableLeaveRequest()).toBeNull()
  })
})