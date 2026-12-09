import { registerCommandRunner } from './command-registry'

export const REQUEST_OBJECT_TABLE_OPEN = 'braian:request-object-table-open'

export type ObjectTableOpenRequest = {
  viewId?: string
  objectId: string
}

let commandRegistered = false

/** Route Open to the object table that owns the row (workspaces may host several tables). */
export function requestObjectTableOpen(viewId: string | undefined, objectId: string) {
  const id = String(objectId ?? '').trim()
  if (!id || typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<ObjectTableOpenRequest>(REQUEST_OBJECT_TABLE_OPEN, {
    detail: { viewId: viewId ? String(viewId) : undefined, objectId: id },
  }))
}

export function ensureObjectOpenCommandRunner(): void {
  if (commandRegistered || typeof window === 'undefined') return
  commandRegistered = true
  registerCommandRunner('object:open', (target) => {
    const objectId = String(target.objectId ?? '')
    if (!objectId) return
    const viewId = target.viewId != null ? String(target.viewId) : undefined
    requestObjectTableOpen(viewId, objectId)
  })
}