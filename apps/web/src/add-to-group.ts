import { registerCommandRunner, type CommandTarget } from './command-registry'
import { uniqueNonEmpty } from './lib/unique'
import { focusedTableViewId } from './set-field'

export const REQUEST_ADD_TO_GROUP = 'braian:request-add-to-group'

export type AddToGroupRequest = {
  viewId: string
  ids: string[]
}

function idsFromCommandTarget(target: CommandTarget): string[] {
  const rows = Array.isArray(target.objects) ? target.objects : []
  const ids = rows
    .map((row) => (row && typeof row === 'object' ? String((row as { id?: unknown }).id ?? '') : ''))
    .filter(Boolean)
  if (ids.length === 0 && target.objectId) ids.push(String(target.objectId))
  return ids
}

/** The table that owns `viewId` opens the group picker. Several object tables share one command. */
export function requestAddToGroup(viewId: string, ids: string[]) {
  const unique = uniqueNonEmpty(ids)
  const target = globalThis.window
  if (!viewId || unique.length === 0 || !target) return
  target.dispatchEvent(new CustomEvent<AddToGroupRequest>(REQUEST_ADD_TO_GROUP, {
    detail: { viewId, ids: unique },
  }))
}

let commandRegistered = false

export function ensureAddToGroupCommandRunner(): void {
  if (commandRegistered || !globalThis.window) return
  commandRegistered = true
  registerCommandRunner('table:add-to-group', (target) => {
    const viewId = String(target.viewId ?? '') || focusedTableViewId()
    requestAddToGroup(viewId, idsFromCommandTarget(target))
  })
}