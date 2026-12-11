import { copy } from './i18n'

const DISCARD_SIGNAL_PREFIX = 'braian.model-draft-discard.'

export function modelDraftDiscardSignalKey(userId: string, workspaceId: string) {
  return `${DISCARD_SIGNAL_PREFIX}${userId}.${workspaceId}`
}

/** Notify other tabs when a model draft was discarded without touching table storage. */
export function signalModelDraftDiscardCrossTab(userId: string, workspaceId: string, storage: Storage = localStorage) {
  try {
    storage.setItem(modelDraftDiscardSignalKey(userId, workspaceId), String(Date.now()))
  } catch {
    /* ignore quota or private mode */
  }
}

export function shouldWarnModelDraftDiscardSignal(
  event: Pick<StorageEvent, 'storageArea' | 'key' | 'newValue'>,
  signalKey: string,
  dirty: boolean,
): boolean {
  if (event.storageArea !== localStorage || event.key !== signalKey) return false
  if (!dirty) return false
  return event.newValue !== null
}

/** Whether a cross-tab storage event should surface the remote-change notice. */
export function shouldWarnModelTableDraftStorageEvent(
  event: Pick<StorageEvent, 'storageArea' | 'key' | 'newValue' | 'oldValue'>,
  storageKey: string,
  tableDirty: boolean,
): boolean {
  if (event.storageArea !== localStorage || event.key !== storageKey) return false
  if (!tableDirty) return false
  if (event.newValue) return true
  return Boolean(event.oldValue)
}

export type ModelTableDraftRemoteNotice = {
  text: string
  canLoadRemote: boolean
}

export function modelTableDraftRemoteNotice(cleared: boolean): ModelTableDraftRemoteNotice {
  return {
    text: copy.modelTableDraftRemoteChanged,
    canLoadRemote: !cleared,
  }
}