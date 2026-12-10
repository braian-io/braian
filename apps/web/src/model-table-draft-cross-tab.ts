import { copy } from './i18n'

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