// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  modelDraftDiscardSignalKey,
  modelTableDraftRemoteNotice,
  shouldWarnModelDraftDiscardSignal,
  shouldWarnModelTableDraftStorageEvent,
} from './model-table-draft-cross-tab'
import { copy } from './i18n'

function event(partial: Partial<StorageEvent> & { key: string }) {
  return {
    storageArea: localStorage,
    newValue: null,
    oldValue: null,
    ...partial,
  } as StorageEvent
}

describe('model table draft cross-tab storage', () => {
  it('ignores unrelated keys and a clean table', () => {
    expect(shouldWarnModelTableDraftStorageEvent(event({ key: 'other' }), 'target', true)).toBe(false)
    expect(shouldWarnModelTableDraftStorageEvent(event({ key: 'target', newValue: '{}' }), 'target', false)).toBe(false)
  })

  it('warns when another tab writes or clears the same draft key', () => {
    expect(shouldWarnModelTableDraftStorageEvent(event({ key: 'target', newValue: '{}' }), 'target', true)).toBe(true)
    expect(shouldWarnModelTableDraftStorageEvent(event({ key: 'target', oldValue: '{}' }), 'target', true)).toBe(true)
    expect(shouldWarnModelTableDraftStorageEvent(event({ key: 'target' }), 'target', true)).toBe(false)
  })

  it('warns when another tab signals a server draft discard', () => {
    const signalKey = modelDraftDiscardSignalKey('user', 'workspace')
    expect(shouldWarnModelDraftDiscardSignal(event({ key: signalKey, newValue: '1' }), signalKey, true)).toBe(true)
    expect(shouldWarnModelDraftDiscardSignal(event({ key: signalKey, newValue: '1' }), signalKey, false)).toBe(false)
    expect(shouldWarnModelDraftDiscardSignal(event({ key: 'other', newValue: '1' }), signalKey, true)).toBe(false)
  })

  it('offers load only when the remote tab updated the draft', () => {
    expect(modelTableDraftRemoteNotice(false)).toEqual({
      text: copy.modelTableDraftRemoteChanged,
      canLoadRemote: true,
    })
    expect(modelTableDraftRemoteNotice(true)).toEqual({
      text: copy.modelTableDraftRemoteChanged,
      canLoadRemote: false,
    })
  })
})