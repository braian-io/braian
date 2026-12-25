import { getUiLocale } from './i18n'

export type SelectedObject = { id: string; key: string; name: string; type: string; version?: string }

export type UiPane = { id: string; type: string; title: string; focused: boolean }

/** A table column in display order. `id` is the key `ui.hide_column` and `ui.show_column` take. */
export type UiColumn = { id: string; header: string; hidden: boolean }

export type UiSelectionScope = {
  /** Rows were chosen through Select all matching, not only the loaded page. */
  allMatching?: boolean
  total: number
}

export type UiContextSnapshot = {
  workspace: { id: string; name: string; type?: string } | null
  panes: UiPane[]
  focused: string | null
  selection: SelectedObject[]
  /** When `selection` is capped, the full selected count (including all-matching scope). */
  selectionTotal?: number
  /** The selection covers every row matching the table search, not only listed ids. */
  selectionAllMatching?: boolean
  filter: string
  /** Typesense filter expression the focused table sends with its search. */
  filterExpression: string
  /** Free-text search (`q`) the focused table sends with its search. */
  q: string
  sort: string
  columns: UiColumn[]
  /** Header the user last clicked in the focused table (for Move column left/right). */
  activeColumn: string | null
  /** The focused table has a personal column-prefs override that can be reset. */
  columnPrefsOverride: boolean
  language: string
  /** Chrome language (`en` or `sv`), separate from the data `language`. */
  uiLocale: string
}

export type ReadUiContextOptions = {
  /** Pin snapshot metadata to one object table (for example Ask agent about a selection). */
  viewId?: string
  /** Read that table's marked rows only; do not fold in the detail pane's active object. */
  tableSelectionOnly?: boolean
}

type Frame = {
  workspace: UiContextSnapshot['workspace']
  panes: UiPane[]
  focused: string | null
  language: string
}

const blankFrame = (): Frame => ({ workspace: null, panes: [], focused: null, language: 'en' })

let frame: Frame = blankFrame()
let markedId: string | null = null
let markedObject: SelectedObject | null = null
const tables = new Map<string, { filter: string; sort: string; filterExpression: string; q: string }>()
const tableColumns = new Map<string, UiColumn[]>()
const columnPrefsOverrides = new Map<string, boolean>()
const activeColumns = new Map<string, string>()
let lastActiveColumnViewId: string | null = null
const selections = new Map<string, SelectedObject[]>()
const selectionScopes = new Map<string, UiSelectionScope>()
const selectionHints = new Map<string, { objectId: string; count: number }>()
const enriched = new Map<string, SelectedObject>()

/** Selected tree node in one view, used as a live peer source (Notion 103 PR 2). */
export type TreeNodeSelection = { structureId: string; structureKey: string; groupKey: string }
const treeNodes = new Map<string, TreeNodeSelection>()
export type TrashActiveRow = { kind: string; id: string; name: string }
let trashActive: TrashActiveRow | null = null
export type ChannelActiveRow = { id: string; name: string }
let channelActive: ChannelActiveRow | null = null
export const EMPTY_SELECTION: SelectedObject[] = []
const selectionListeners = new Set<() => void>()
let selectionVersion = 0

function bumpSelection() {
  selectionVersion += 1
  for (const listener of selectionListeners) listener()
}

/** Subscribe to row/tree selection changes across views. */
export function subscribeUiSelections(listener: () => void) {
  selectionListeners.add(listener)
  return () => {
    selectionListeners.delete(listener)
  }
}

/** Snapshot for useSyncExternalStore; bumps on every published selection. */
export function uiSelectionVersion() {
  return selectionVersion
}

export function readSelection(viewId: string): SelectedObject[] {
  return selections.get(viewId) ?? EMPTY_SELECTION
}

export function readTreeNode(viewId: string): TreeNodeSelection | null {
  return treeNodes.get(viewId) ?? null
}

export function resetUiContext() {
  frame = blankFrame()
  markedId = null
  markedObject = null
  tables.clear()
  tableColumns.clear()
  columnPrefsOverrides.clear()
  activeColumns.clear()
  lastActiveColumnViewId = null
  selections.clear()
  selectionScopes.clear()
  selectionHints.clear()
  enriched.clear()
  treeNodes.clear()
  trashActive = null
  bumpSelection()
}

export function panesFromCatalog(
  openIds: string[],
  focused: string | null,
  catalog: Array<{ id: string; type: string; title: string }>,
): UiPane[] {
  const byId = new Map(catalog.map((view) => [view.id, view]))
  return openIds.map((id) => {
    const view = byId.get(id)
    return { id, type: view?.type ?? '', title: view?.title ?? id, focused: id === focused }
  })
}

export function publishFrame(next: Frame) {
  frame = next
}

export function publishMarked(id: string | null, type: string | null = null) {
  markedId = id
  markedObject = id ? { id, key: '', name: '', type: type ?? '' } : null
  bumpSelection()
}

/** The object open in detail, with its type when the object body has loaded. */
export function readMarkedSelection(): SelectedObject | null {
  return markedObject
}

export function publishTable(viewId: string, filter: string, sort: string, filterExpression = '', q = '') {
  tables.set(viewId, { filter, sort, filterExpression, q })
}

export function publishColumns(viewId: string, columns: UiColumn[]) {
  tableColumns.set(viewId, columns)
}

/** Publish whether this view currently has a personal column override. */
export function publishColumnPrefsOverride(viewId: string, hasOverride: boolean) {
  columnPrefsOverrides.set(viewId, hasOverride)
}

export function publishActiveColumn(viewId: string, columnId: string | null) {
  if (!columnId) {
    // A table reports no local active column only before its first activation
    // or after a remount. Keep the last activation so a keyboard move still
    // targets the header/cell the user clicked last, never another pane.
    return
  }
  activeColumns.set(viewId, columnId)
  lastActiveColumnViewId = viewId
}

/** The header last activated in this exact view, never another pane's header. */
export function readActiveColumn(viewId: string | null | undefined): string | null {
  if (!viewId) return null
  return activeColumns.get(viewId) ?? null
}

/** The most recently activated header and the view that owns it. */
export function readLastActiveColumn(): { viewId: string; column: string } | null {
  if (!lastActiveColumnViewId) return null
  const column = activeColumns.get(lastActiveColumnViewId)
  return column ? { viewId: lastActiveColumnViewId, column } : null
}

/** Columns published by one exact table, for a command that names that table. */
export function readColumns(viewId: string | null | undefined): UiColumn[] {
  if (!viewId) return []
  return (tableColumns.get(viewId) ?? []).map((column) => ({ ...column }))
}

export function publishSelection(viewId: string, rows: SelectedObject[]) {
  const previous = selections.get(viewId)
  if (previous && sameSelection(previous, rows)) return
  selections.set(viewId, rows)
  bumpSelection()
}

/** Wide selection metadata for agent context (Select all matching and large sets). */
export function publishSelectionScope(viewId: string, scope: UiSelectionScope | null) {
  if (!scope || scope.total < 1) {
    if (!selectionScopes.has(viewId)) return
    selectionScopes.delete(viewId)
    bumpSelection()
    return
  }
  const previous = selectionScopes.get(viewId)
  if (previous && previous.total === scope.total && Boolean(previous.allMatching) === Boolean(scope.allMatching)) return
  selectionScopes.set(viewId, { allMatching: scope.allMatching === true, total: scope.total })
  bumpSelection()
}

export function readSelectionScope(viewId: string): UiSelectionScope | null {
  return selectionScopes.get(viewId) ?? null
}

/** Max rows with ids and labels sent to the agent; scope fields cover the rest. */
export const AGENT_SELECTION_CAP = 200

/** Detail hint for one table: the open object and how many rows that table has marked. */
export function publishSelectionHint(viewId: string, objectId: string, count: number) {
  const previous = selectionHints.get(viewId)
  if (previous && previous.objectId === objectId && previous.count === count) return
  selectionHints.set(viewId, { objectId, count })
  bumpSelection()
}

/** Largest marked set whose active row is this object. */
export function selectionHintForObject(objectId: string | null | undefined): number {
  if (!objectId) return 0
  let count = 0
  for (const hint of selectionHints.values()) {
    if (hint.objectId === objectId && hint.count > count) count = hint.count
  }
  return count
}

export function publishTreeNode(viewId: string, node: TreeNodeSelection) {
  const previous = treeNodes.get(viewId)
  if (
    previous
    && previous.structureId === node.structureId
    && previous.structureKey === node.structureKey
    && previous.groupKey === node.groupKey
  ) return
  treeNodes.set(viewId, node)
  bumpSelection()
}

function sameSelection(left: SelectedObject[], right: SelectedObject[]) {
  if (left.length !== right.length) return false
  return left.every((row, index) => {
    const other = right[index]
    if (!other) return false
    return row.id === other.id
      && row.key === other.key
      && row.name === other.name
      && row.type === other.type
      && (row.version ?? '') === (other.version ?? '')
  })
}

export function enrichSelection(object: SelectedObject) {
  const previous = enriched.get(object.id)
  const next: SelectedObject = {
    id: object.id,
    key: object.key || previous?.key || '',
    name: object.name || previous?.name || '',
    type: object.type || previous?.type || '',
  }
  const version = object.version || previous?.version || ''
  if (version) next.version = version
  enriched.set(object.id, next)
}

function mergeObject(object: SelectedObject): SelectedObject {
  const extra = enriched.get(object.id)
  if (!extra) return object
  const merged: SelectedObject = {
    id: object.id,
    key: object.key || extra.key,
    name: object.name || extra.name,
    type: object.type || extra.type,
  }
  const version = object.version || extra.version || ''
  if (version) merged.version = version
  return merged
}

export function readUiContext(options?: ReadUiContextOptions): UiContextSnapshot {
  const pinnedView = options?.viewId?.trim() || null
  const focused = pinnedView || frame.focused
  const table = (focused && tables.get(focused)) || [...tables.values()][0]
  const columns = (focused && tableColumns.get(focused)) || [...tableColumns.values()][0] || []
  const activeColumn =
    (focused && activeColumns.get(focused)) || [...activeColumns.values()][0] || null
  const columnPrefsOverride = focused ? columnPrefsOverrides.get(focused) === true : false
  const chosen = pinnedView
    ? (selections.get(pinnedView) ?? EMPTY_SELECTION)
    : (focused && selections.get(focused)) || [...selections.values()].find((rows) => rows.length > 0) || []
  let selection = chosen.map(mergeObject)
  if (!options?.tableSelectionOnly) {
    if (selection.length === 0 && markedId) {
      selection = [mergeObject({ id: markedId, key: '', name: '', type: '' })]
    } else if (markedId && !selection.some((item) => item.id === markedId)) {
      selection = [mergeObject({ id: markedId, key: '', name: '', type: '' }), ...selection]
    }
  }
  const scope = focused ? selectionScopes.get(focused) : undefined
  let selectionTotal: number | undefined
  let selectionAllMatching: boolean | undefined
  const rawCount = scope?.total ?? selection.length
  if (scope?.allMatching) {
    selectionTotal = scope.total
    selectionAllMatching = true
  } else if (rawCount > AGENT_SELECTION_CAP) {
    selectionTotal = rawCount
  }
  if (selection.length > AGENT_SELECTION_CAP) {
    selection = selection.slice(0, AGENT_SELECTION_CAP)
  }
  return {
    workspace: frame.workspace,
    panes: frame.panes,
    focused,
    selection,
    selectionTotal,
    selectionAllMatching,
    filter: table?.filter ?? '',
    filterExpression: table?.filterExpression ?? '',
    q: table?.q ?? '',
    sort: table?.sort ?? '',
    columns: columns.map((column) => ({ ...column })),
    activeColumn,
    columnPrefsOverride,
    language: frame.language || 'en',
    uiLocale: getUiLocale(),
  }
}

/** Agent context for a table selection, including rows not yet published to ui-context. */
export function agentContextForTable(viewId: string, rows: SelectedObject[]): UiContextSnapshot {
  const merged = rows.map(mergeObject)
  const scope = selectionScopes.get(viewId)
  let selection = merged
  let selectionTotal: number | undefined
  let selectionAllMatching: boolean | undefined
  const rawCount = scope?.total ?? merged.length
  if (scope?.allMatching) {
    selectionTotal = scope.total
    selectionAllMatching = true
  } else if (rawCount > AGENT_SELECTION_CAP) {
    selectionTotal = rawCount
  }
  if (selection.length > AGENT_SELECTION_CAP) {
    selection = selection.slice(0, AGENT_SELECTION_CAP)
  }
  return {
    ...readUiContext({ viewId, tableSelectionOnly: true }),
    focused: viewId,
    selection,
    selectionTotal,
    selectionAllMatching,
  }
}

/** Active row in the Trash table for Ctrl+K command targets. */
export function publishTrashActive(row: TrashActiveRow | null) {
  trashActive = row
  bumpSelection()
}

export function readTrashActive(): TrashActiveRow | null {
  return trashActive
}

/** Active channel in the Channels table for Ctrl+K command targets. */
export function publishChannelActive(row: ChannelActiveRow | null) {
  channelActive = row
  bumpSelection()
}

export function readChannelActive(): ChannelActiveRow | null {
  return channelActive
}
