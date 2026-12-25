import { sessionStorageOrNull } from './lib/storage'

const STORAGE_KEY = 'braian.model-pane-notice'

export function stashModelPaneNotice(message: string) {
  const storage = sessionStorageOrNull()
  if (!message || !storage) return
  try {
    storage.setItem(STORAGE_KEY, message)
  } catch {
    /* ignore quota or private mode */
  }
}

export function takeModelPaneNotice(): string | null {
  const storage = sessionStorageOrNull()
  if (!storage) return null
  try {
    const value = storage.getItem(STORAGE_KEY)
    storage.removeItem(STORAGE_KEY)
    return value
  } catch {
    return null
  }
}