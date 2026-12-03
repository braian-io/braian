/** The object-table cell Ctrl+K and the Edit command act on. */

import { registerCommandRunner, type CommandTarget } from './command-registry'

export type ObjectTableFocus = {
  viewId: string
  objectId: string
  column: string
  header: string
  editable: boolean
}

type BeginCellEdit = (objectId: string, column: string) => void

let focus: ObjectTableFocus | null = null
const begins = new Map<string, BeginCellEdit>()

export function setObjectTableFocus(next: ObjectTableFocus | null): void {
  focus = next
}

export function objectTableFocus(): ObjectTableFocus | null {
  return focus
}

/** Each mounted object table registers the edit its own rows can start. */
export function setObjectTableCellEdit(viewId: string, begin: BeginCellEdit | null): void {
  if (begin) begins.set(viewId, begin)
  else begins.delete(viewId)
}

function editCell(target: CommandTarget): void {
  const current = focus
  const viewId = String(target.viewId || current?.viewId || '')
  const objectId = String(target.objectId || current?.objectId || '')
  const column = String(target.column || current?.column || '')
  const begin = begins.get(viewId)
  if (!begin || !objectId || !column) return
  begin(objectId, column)
}

registerCommandRunner('cell:edit', editCell)
