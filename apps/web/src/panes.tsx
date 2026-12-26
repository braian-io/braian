import { isValidElement, useMemo, useEffect, useLayoutEffect, useCallback, useRef, useState, useSyncExternalStore, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Bot, ClipboardCopy, FolderPlus, History as HistoryIcon, Link2, Pencil, RotateCcw, Table2, Trash2, X } from 'lucide-react'
import { ensureAskAgentCommandRunner, requestAskAgent } from './ask-agent'
import { toast } from 'sonner'
import { ApiError, api, catalogName, failureLines, freeObject, jsonRecord, recordNumber, recordTitle, searchQuery, textValue, type Json } from './api'
import { messageFromErrorBody, reportWriteError, writeErrorMessage } from './write-error'
import { copyText } from './clipboard'
import { acknowledgeWriteError, writeSettled } from './write-status'
import { useOnline } from './status-bar'
import { recordViewClock, resolveViewExpectedAt } from './view-save-clock'
import { saveVersionedViewKeys, saveViewChange, viewStateRecord, type ViewState } from './view-state-save'
import { viewCanEdit } from './view-share'
import { activeCatalog, catalogKeyOf, inCatalog, isTypeId, peerLinkCatalog, tableCatalogKey, workspaceCatalogRef } from './catalog-scope'
import { parseUrlState } from './url-state'
import { resolvePublicToken, type NamedId } from './url-public'
import { useCatalogsQuery } from './catalog-list'
import { CreateDialog, requireText, type CreateDialogField } from './create-dialog'
import { createObjectFields, createObjectFieldValues } from './create-object-fields'
import { newObjectBody } from './new-object'
import { attributeByKey, headerSortState, readIndexed, sortKeyForColumnId } from './index-fields'
import { idsForIndexRange, indexRange, pagesCovering } from './table-range'
import { bulkSelectionReady, type RangeLoadOutcome } from './table-range-wait'
import { coerceTableGroupBy, coerceTableSort } from './table-prefs-coerce'
import {
  cellEditShouldPatch,
  cellEditValuesBody,
  commitMeasureEdit,
  inlineMeasureEditContext,
  isEditingCell,
  booleanEditSeed,
  columnValueKind,
  isEditableColumn,
  measureEditInitialDraft,
  measureEditContext,
  measureEditProposedText,
  measureEditShouldPatch,
  measureEditStoredValue,
  resolveCellEditInitial,
  valueListKeyForColumn,
  columnBaseKey,
  type MeasureEditDraft,
} from './cell-edit'
import { MeasureCellEditor } from './measure-cell-editor'
import { batchGetObjects } from './batch'
import { MetaChip, optionLabel, statusTone, typeLabel } from './chips'
import { groupMemberships } from './detail-fields'
import { AddToGroupFlow } from './add-to-group-flow'
import { ensureAddToGroupCommandRunner, REQUEST_ADD_TO_GROUP, type AddToGroupRequest } from './add-to-group'
import { SetFieldFlow } from './set-field-dialog'
import {
  commitSetField,
  ensureSetFieldCommandRunner,
  loadSetFieldTargets,
  REQUEST_SET_FIELD,
  setFieldChoices,
  setFieldFailureMessage,
  setFieldGroups,
  setFieldNoun,
  versionsFromRows,
  type SetFieldRequest,
} from './set-field'
import { Button } from './components/ui/button'
import { AttributeFieldLabel } from './attribute-field-label'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './components/ui/tooltip'
import { Dialog, DialogContent } from './components/ui/dialog'
import { Slider } from './components/ui/slider'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'
import { Switch } from './components/ui/switch'
import { assortmentDisplayName, jobTypeDisplayTitle, proposalDisplayTitle } from './demo-labels'
import { wireStatusLabel } from './wire-labels'
import { onFlash } from './flash'
import { GraphMap } from './graph-map'
import { exportPayload, runExport, saveWorkbook } from './export'
import { openImport } from './import/controller'
import { diffLines, historyWho, isCreate, proposedValues, relativeTime, sourceLabel, suggestionLines, valuesFromKept, type DiffLine } from './field-diff'
import { formatCount, formatMeasure, formatMeasureEditNumber, formatMeasureStorageNumber, formatTimestamp, parseDecimalInput } from './format'
import { PathMenu, type ListedPath } from './path-picker'
import { publishFieldsHost } from './fields-host'
import { fieldCatalogForType, withSystemViewFields } from './fields/catalog'
import { SortableColumnHeader } from './sortable-column-header'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy } from '@dnd-kit/sortable'
import {
  columnTitle,
  columnWidthStorageKey,
  defaultColumnIdsForType,
  fieldPathForPath,
  isUnitDisplaySibling,
  makeViewColumn,
  normalizeColumnSizes,
  parseColumnId,
  type ViewColumn,
} from './fields/columns'
import { EMPTY_CELL } from './fields/qualifiers'
import { columnPrefsHasOverride, fetchColumnPrefs, isHopPath, orderHiddenToDocument, ensureSystemColumns,
  prefsToOrderHidden, saveColumnPrefsKeepalive, type ColumnPrefsDocument, type SystemViewColumn } from './column-prefs'
import { columnPrefsMutationKey, columnPrefsQueryKey, resetColumnPrefs, useSaveColumnPrefs } from './column-prefs-mutation'
import { createTablePrefsSaver, tablePrefsBody, type TablePrefsSnapshot } from './table-prefs-save'
import { readPathFromDoc, summarizePathValues } from './path-cell'
import { cellPathValues, fetchPathValues, type PathValuesResponse } from './path-values'
import { applyObjectWrite, currentSearchWaitSeq, reconcileObjectWrite } from './object-write'
import {
  clearObjectGone,
  markObjectGone,
  markObjectUnavailable,
  objectFetchQueryOptions,
  objectGone,
  objectMissing,
  objectQueryGone,
  objectQueryUnavailable,
  objectReadUnavailable,
} from './object-gone'
import {
  buildListPreviewFromRow,
  isListPreview,
  loadObjectDetail,
  objectQueryStaleTime,
  OBJECT_NAV_DEBOUNCE_MS,
  OBJECT_PREFETCH_RADIUS,
  prefetchObjectDetails,
  seedObjectListPreview,
} from './object-list-preview'
import { commitImmediateTableNavLand, scheduleDebouncedTableNavLand } from './object-table-nav'
import { scrollObjectTableActiveColumn } from './object-table-column-scroll'
import { scrollObjectTableActiveRow, type ObjectTableRowScrollDirection } from './object-table-row-scroll'
import { clearObjectNavReplace, markObjectNavReplace } from './object-nav-signal'
import { useObjectLand } from './use-object-land'
import {
  discardObjectAttribute,
  discardObjectDraft,
  displayOf,
  draftBaseVersion,
  draftEditorSeed,
  editBaseVersion,
  getDetailDraftOwner,
  getObjectDraftSnapshot,
  objectDraftCells,
  overlayValues,
  paintObjectCell,
  proposalCellsForTableBar,
  reviewCapabilities,
  roleCanWrite,
  savedOverlayValues,
  setDetailDraftOwner,
  stageObjectCell,
  subscribeDetailDraftOwner,
  subscribeObjectDrafts,
} from './object-draft'
import { CellDiff, detailProposalBarLabel, ObjectDraftBar, tableProposalBarLabel, UnmappedDraftLinks } from './object-draft-bar'
import { getSelectionBarActive, subscribeSelectionDraft } from './selection-draft'
import { acceptProposal, draftSavePlan, isDraftSaveInFlight, runDraftDiscard, runDraftSave, whenDraftSaveIdle } from './object-draft-save'
import { reloadConflictedCell } from './table-cell-save'
import { setObjectTableCellEdit, setObjectTableFocus } from './object-table-focus'
import { useObjectDraftSaving } from './use-object-draft-saving'
import { useOpenObjectProposals } from './use-open-proposals'
import {
  fetchAllOpenProposalIds,
  fetchProposalListPage,
  usePendingSuggestionCounts,
  useProposalListInfinite,
} from './proposals-list'
import { shouldHoldTablePaint, shouldRefreshTableSnapshot } from './table-live-paint'
import { searchPeerArticles, type PeerPickOption } from './peer-search'
import { linkedPeerIds } from './peer-source'
import { clearExplicitAllSource, clearPeerSource, isExplicitAllSource, isSourceLocked, peerEmptyState, peerIdsFilter, peerRowSelectionCaption, peerSourceOf, sourcePinOf, structurePeerFilter } from './view-source'
import { discardProposalOnce } from './proposal-discard'
import { FieldDiff } from './field-diff-view'
import { fetchAgentRun, proposeInAgentSession, requestOpenAgent } from './agent-runs'
import { viewingAgentRunId } from './agent-session'
import { copy, uiLanguage } from './i18n'
import { openSharedContextMenu, prefersNativeContextMenu } from './shared-context-menu'
import { buildRowContextMenu } from './row-context-menu'
import { OBJECTS_DELETED, requestDeleteObjects, type ObjectsDeletedDetail } from './delete-objects'
import { BulkWriteConfirm } from './bulk-write'
import {
  resolveTableCopyRows,
  tableCopyConfirmMessage,
  tableCopyNeedsConfirm,
} from './table-copy-resolve'
import { collectMatchingIds, documentFromSearchHit } from './table-list-pages'
import {
  ensureObjectOpenCommandRunner,
  REQUEST_OBJECT_TABLE_OPEN,
  type ObjectTableOpenRequest,
} from './object-table-open'
import { buildTableCopyTsv, ensureTableCopyCommandRunner, REQUEST_TABLE_COPY, type TableCopyRequest } from './table-copy-tsv'
import { StandardTableChrome } from './standard-table'
import { StandardEditableTable, type StandardColumn } from './standard-editable-table'
import { registerCommandRunner, runCommand } from './command-registry'
import { structureCaption } from './graph-scene'
import {
  displayViewTitle,
  emptyDetail,
  emptyGraph,
  isGenericObjectTitle,
  newObjectLabel,
  newObjectTitle,
  pluralOf,
  singularOf,
  typeNames,
  typeOfView,
  withIndefinite,
} from './type-labels'
import { publishProposal } from './proposal-bus'
import { ProposalBulkActions } from './proposal-actions'
import { DiscardProposalDialog } from './discard-proposal-dialog'
import { acceptPendingLine, pendingLines, pendingRowsForObject, rejectPendingRow } from './proposal-focus'
import { ImportWorkspace } from './import/view'
import { rollbackTargetSeq } from './history-rollback'
import { historyRestoreErrorMessage, restoreHistoryVersion } from './history-restore'
import { StateNote } from './states'
import { classSections } from './class-sections'
import { LinkSections } from './link-section'
import { ObjectChannelsSection } from './object-channels-section'
import { DetailMeta } from './detail-meta'
import { applicableDetailKeys, splitDetailKeys } from './detail-fields'
import { DetailFieldDraftHost, type DetailFieldDraftHandle } from './detail-field-draft'
import { DETAIL_FLUSH_EVENT } from './detail-autosave'
import { DetailCommitText } from './detail-commit-text'
import { validateDetailField } from './detail-field-validate'
import { DetailNumberMeasureField } from './detail-number-measure-field'
import { beginLinkDrag, dispatchLinkDrop, endLinkDrag, linkDragActive, linkDragContains, linkDragLabel, linkDragMime, linkDragObjects, linkDragPayload, linkDropDecision, readLinkDrag, setLinkDragHint, setLinkDragMatchingIdsResolver } from './link-drag'
import { EMPTY_MANUAL_FILTER, isHandPickedQuery, labelCodes, memberIdFilter, memberIdsOf, publishSelectionLabels, SELECTION_APPLIED_EVENT, selectionKind, selectionMatchesType } from './assortment-filter'
import { selectionDropHandlers } from './selection-picker'
import { SELECTION_MEMBERS_EVENT, finishSelectionDrop, saveSelectionMembers, selectionDragActive, setMemberError, memberErrorSnapshot, subscribeMemberError, type SelectionMembersDetail } from './selection-members'
import { appendPathFilter, objectTableFilter } from './table-filter'
import { assortmentChipActive, planSelectionApply, selectionChipContext, type AssortmentChipContext, type SelectionApplyMode } from './table-filters'
import { dispatchUi, onUi } from './ui-bus'
import { columnMoveAppliesTo, uiCommandAppliesToView } from './column-move'
import {
  EMPTY_SELECTION,
  enrichSelection,
  publishActiveColumn,
  publishColumns,
  publishColumnPrefsOverride,
  publishSelection,
  publishSelectionHint,
  publishSelectionScope,
  readSelectionScope,
  publishTable,
  readMarkedSelection,
  readSelection,
  readTreeNode,
  selectionHintForObject,
  subscribeUiSelections,
} from './ui-context'

export type PanesSession = {
  group: string | null
  objectId: string | null
  objectAllowDeleted?: boolean
  proposalId: string | null
  language: string
  listType?: string | null
  setListType?: (value: string | null) => void
  setGroup: (value: string | null) => void
  setObjectId: (value: string | null) => void
  setProposalId: (value: string | null) => void
  push: (line: string) => void
  clearActivity?: () => void
}

export type PanesView = {
  id: string
  type: string
  title: string
  pane?: string
  position?: number
  state: Json
  updated_at?: string | null
  can_edit?: boolean
}

export type PanesWorkspace = {
  id: string
  locked?: boolean
  catalog?: { catalogId?: string } | null
  /** Workspace views, used to type-filter a peer source's live selection. */
  views?: PanesView[] | null
}

type ObjRow = { id: string; key: string; type: string; version: string; name: string; status: string; doc: Json }

const columns = [
  { id: 'key', header: 'Number', size: 160, sort: 'a_number' },
  { id: 'name', header: 'Name', size: 220, sort: 'a_name__en' },
  { id: 'type', header: 'Type', size: 108, sort: 'type_key' },
  { id: 'status', header: 'Status', size: 128, sort: 'a_status' },
  { id: 'version', header: 'Version', size: 72, sort: 'version' },
]

/** Builtin column titles follow the UI language. Read during render, not at module load. */
function builtinHeader(id: string): string {
  if (id === 'key' || id === 'number') return copy.number
  if (id === 'name') return copy.name
  if (id === 'type') return copy.type
  if (id === 'status') return copy.status
  if (id === 'version') return copy.columnVersion
  return ''
}

const pageSize = 100

/** Prefs not applied yet: mutate against builtin chrome, not []. */
function orderBase(current: string[]) {
  return current.length > 0 ? current : columns.map((column) => column.id)
}

/** Saved table prefs to apply when the view mounts. The free-text quick filter is
 * never restored from the view row (row 242): a query saved earlier must not hide
 * rows when the view is opened again. */
export function savedTable(view: PanesView, defs?: Json) {
  const table = (view.state.table as Json | undefined) ?? {}
  const sort = table.sort ?? 'a_number:asc'
  return {
    filter: '',
    sort: coerceTableSort(sort, defs),
    groupBy: coerceTableGroupBy(table.groupBy, defs),
    order: Array.isArray(table.order) ? table.order.map(String) : columns.map((column) => column.id),
    sizes: normalizeColumnSizes((table.sizes as Record<string, number> | undefined) ?? {}),
  }
}

function objectRowId(id: string) {
  return `object-row-${id}`
}

function toRow(doc: Json, defs?: Json): ObjRow {
  return {
    id: String(doc.id ?? ''),
    key: String(doc.key ?? ''),
    type: String(doc.type_key ?? ''),
    version: String(doc.version ?? ''),
    name: catalogName(doc, defs),
    status: readIndexed(doc, defs, 'status'),
    doc,
  }
}

export function ObjectTable({
  session,
  view,
  workspace,
}: {
  session: PanesSession
  view: PanesView
  workspace: PanesWorkspace
}) {
  const initial = savedTable(view)
  const [filter, setFilter] = useState(initial.filter)
  const [selectionFilter, setSelectionFilter] = useState('')
  const [activeSelectionId, setActiveSelectionId] = useState('')
  const [labelFilter, setLabelFilter] = useState('')
  // Group half of a selection that must not move the workspace group.
  const [localGroup, setLocalGroup] = useState<string | null>(null)
  const [pathFilters, setPathFilters] = useState<string[]>([])
  const [exportPaths, setExportPaths] = useState<Array<{ id: string; header: string }>>([])
  const [picker, setPicker] = useState<null | 'filter' | 'export' | { text: string; label: string }>(null)
  const [pathValue, setPathValue] = useState('')
  const [queryText, setQueryText] = useState(initial.filter)
  const [sort, setSort] = useState(initial.sort)
  const [groupBy, setGroupBy] = useState(initial.groupBy)
  // Empty until prefs resolve — never flash builtin defaults over a saved layout.
  const [order, setOrder] = useState<string[]>([])
  const [sizes, setSizes] = useState<Record<string, number>>(initial.sizes)
  const [selected, setSelected] = useState<string[]>([])
  const selectedRef = useRef<string[]>([])
  selectedRef.current = selected
  /** Shift span whose ids are still loading. The count is the index length, never the loaded subset. */
  const [rangeBounds, setRangeBounds] = useState<{ start: number; end: number } | null>(null)
  const rangeBoundsRef = useRef<{ start: number; end: number } | null>(null)
  rangeBoundsRef.current = rangeBounds
  const rangeWait = useRef<Promise<RangeLoadOutcome> | null>(null)
  const [rangeSelectionError, setRangeSelectionError] = useState('')
  const heldRows = useRef(new Map<string, ObjRow>())
  const committedRange = useRef<{ start: number; rows: ObjRow[] } | null>(null)
  const defsRef = useRef<Json | undefined>(undefined)
  const pendingFollowKeepsRange = useRef(false)
  const listQueryRef = useRef({ q: '', filter: '', sort: '', group: '', catalog: '' })
  const [selectAllOffer, setSelectAllOffer] = useState(false)
  /** Index the next Shift+click / Shift+Arrow range starts from. */
  const anchorIndex = useRef(-1)
  const selectAllGen = useRef(0)
  const withSelection = (run: (ids: string[]) => void) => {
    void (async () => {
      const pending = rangeWait.current
      let outcome: RangeLoadOutcome | null = null
      if (pending) outcome = await pending
      if (!bulkSelectionReady(rangeBoundsRef.current, outcome)) return
      const ids = selectedRef.current
      if (ids.length === 0) return
      run(ids)
    })()
  }
  const failRangeSelection = (error?: unknown) => {
    if (error !== undefined) console.error('selection range load failed', error)
    setRangeSelectionError(copy.selectionRangeLoadFailed)
    anchorIndex.current = -1
    committedRange.current = null
    selectedRef.current = []
    rangeBoundsRef.current = null
    rangeWait.current = null
    setRangeBounds(null)
    setSelected([])
    setSelectAllOffer(false)
    publishSelectionScope(view.id, null)
  }
  const cancelPendingRange = () => {
    selectAllGen.current += 1
    rangeWait.current = null
    rangeBoundsRef.current = null
    setRangeBounds(null)
    setRangeSelectionError('')
  }
  const clearPaintedSelection = useCallback((options?: { dropObject?: boolean }) => {
    cancelPendingRange()
    anchorIndex.current = -1
    committedRange.current = null
    setSelectAllOffer(false)
    publishSelectionScope(view.id, null)
    selectedRef.current = []
    setSelected([])
    if (options?.dropObject && session.objectId) session.setObjectId(null)
  }, [view.id, session])
  const rememberRows = (rows: ObjRow[]) => {
    const next = new Map<string, ObjRow>()
    for (const row of rows) if (row.id) next.set(row.id, row)
    heldRows.current = next
  }
  const commitRows = (rows: ObjRow[], start: number) => {
    rememberRows(rows)
    committedRange.current = { start, rows }
    const ids = rows.map((row) => row.id)
    selectedRef.current = ids
    rangeBoundsRef.current = null
    rangeWait.current = null
    setRangeBounds(null)
    publishSelectionScope(view.id, null)
    setSelected(ids)
  }
  const commitOne = (row: ObjRow) => {
    rememberRows([row])
    committedRange.current = null
    selectedRef.current = [row.id]
    rangeBoundsRef.current = null
    rangeWait.current = null
    setRangeBounds(null)
    publishSelectionScope(view.id, null)
    setSelected([row.id])
  }
  /** Create sets the search to the new number and must keep that row selected. */
  const keepSelectionRef = useRef<string | null>(null)
  const userFilterScopeRef = useRef<string | null>(null)
  const [linkDropId, setLinkDropId] = useState<string | null>(null)
  useEffect(() => {
    const clear = () => setLinkDropId(null)
    window.addEventListener('braian-link-dragend', clear)
    return () => window.removeEventListener('braian-link-dragend', clear)
  }, [])
  const [hidden, setHidden] = useState<string[]>([])
  const [prefsReady, setPrefsReady] = useState(false)
  const [prefsLoadFailed, setPrefsLoadFailed] = useState(false)
  // Single focused row. Arrows move focus and selection together; Detail follows at once.
  const [active, setActive] = useState(-1)
  const [createOpen, setCreateOpen] = useState(false)
  const [pendingSelectId, setPendingSelectId] = useState<string | null>(null)
  // The active cell's column, by key. Left and Right move it; the keyboard menu acts on it.
  const [activeColumn, setActiveColumn] = useState('')
  const [moving, setMoving] = useState<string | null>(null)
  const [setFieldOpen, setSetFieldOpen] = useState(false)
  const [copyTableConfirm, setCopyTableConfirm] = useState<{ count: number; ids?: string[] } | null>(null)
  const [setFieldIds, setSetFieldIds] = useState<string[]>([])
  const [setFieldError, setSetFieldError] = useState('')
  const [addToGroupOpen, setAddToGroupOpen] = useState(false)
  const [addToGroupIds, setAddToGroupIds] = useState<string[]>([])
  const [flashId, setFlashId] = useState('')
  const [tableSaveError, setTableSaveError] = useState('')
  const [filterSetupError, setFilterSetupError] = useState('')
  const [editingCell, setEditingCell] = useState<{ rowId: string; columnId: string } | null>(null)
  const [editingDraft, setEditingDraft] = useState('')
  const [cellUi, setCellUi] = useState<Record<string, { state: 'saving' | 'saved' | 'error'; message: string }>>({})
  useEffect(() => {
    const saved = Object.entries(cellUi).filter(([, ui]) => ui.state === 'saved').map(([key]) => key)
    if (saved.length === 0) return
    const timer = window.setTimeout(() => {
      setCellUi((current) => {
        const next = { ...current }
        for (const key of saved) {
          if (next[key]?.state === 'saved') delete next[key]
        }
        return next
      })
    }, 1600)
    return () => window.clearTimeout(timer)
  }, [cellUi])
  const [editingMeasureDraft, setEditingMeasureDraft] = useState<MeasureEditDraft | null>(null)
  const [editingMeasureError, setEditingMeasureError] = useState<'empty' | 'invalid' | null>(null)
  const editingMeasureRef = useRef<MeasureEditDraft | null>(null)
  const editingOriginalRef = useRef('')
  const skipBlurCommitRef = useRef(false)
  const drafts = useSyncExternalStore(subscribeObjectDrafts, getObjectDraftSnapshot, getObjectDraftSnapshot)
  const selectionOwnsSave = useSyncExternalStore(subscribeSelectionDraft, getSelectionBarActive, getSelectionBarActive)
  const draftSaving = useObjectDraftSaving()
  const openProposals = useOpenObjectProposals()
  const queryClient = useQueryClient()
  const online = useOnline()
  const objectNavTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Object id when the current arrow burst started. Returning to it drops a pending URL replace. */
  const navBurstOrigin = useRef<string | null | undefined>(undefined)
  const pendingFollowIndex = useRef<number | null>(null)
  const activeScrollDir = useRef<ObjectTableRowScrollDirection>('nearest')
  const parent = useRef<HTMLDivElement>(null)
  /** Remote ui.filter must not stomp text the user is entering locally. */
  const searchFocusedRef = useRef(false)
  const prefsApplied = useRef(false)
  /** dataUpdatedAt we last applied; re-apply when invalidate lands a newer fetch. */
  const prefsAppliedAt = useRef(0)
  /** Definitions we last applied with; defaults change once the type is known. */
  const prefsAppliedDefs = useRef<unknown>(undefined)
  const prefsSnapshot = useRef<string | null>(null)
  const latestPrefsDocument = useRef<ColumnPrefsDocument | null>(null)
  const prefsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Unsaved local column-pref edits in this tab (shell.tsx dirtyRef pattern). */
  const prefsDirtyRef = useRef(false)
  const copyTableTextImpl = useRef<(ids?: string[], options?: { confirmed?: boolean }) => void>(() => undefined)
  useEffect(() => {
    const onDeleted = (event: Event) => {
      const detail = (event as CustomEvent<ObjectsDeletedDetail>).detail
      const gone = new Set((detail?.ids ?? []).filter(Boolean))
      if (gone.size === 0) return
      setSelected((current) => {
        const next = current.filter((id) => !gone.has(id))
        selectedRef.current = next
        for (const id of gone) heldRows.current.delete(id)
        const span = committedRange.current
        if (span) {
          committedRange.current = { start: span.start, rows: span.rows.filter((row) => !gone.has(row.id)) }
        }
        return next
      })
    }
    window.addEventListener(OBJECTS_DELETED, onDeleted)
    return () => window.removeEventListener(OBJECTS_DELETED, onDeleted)
  }, [])
  const prefsSaveGen = useRef(0)
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get('/v1/me'), retry: false })
  const prefsMutation = useSaveColumnPrefs(view.id, me.data?.user_id ?? '')
  const flushPrefsRef = useRef<(opts?: { keepalive?: boolean }) => void>(() => undefined)
  flushPrefsRef.current = (opts) => {
    if (!viewCanEdit(view)) return
    const document = latestPrefsDocument.current
    if (!document || document.columns.length === 0) return
    // Never replay a settled snapshot on tab hide — that overwrites other tabs.
    if (!prefsDirtyRef.current) return
    if (prefsSaveTimer.current != null) {
      clearTimeout(prefsSaveTimer.current)
      prefsSaveTimer.current = null
    }
    if (opts?.keepalive) {
      // Unload-safe sync PUT, dirty-gated like workspace layout flush in shell.tsx.
      // Do not clear dirty here (shell.tsx does not): a visibility flicker must not
      // look "clean" to onVisible while the keepalive/mutation is still in flight.
      saveColumnPrefsKeepalive(view.id, document)
      return
    }
    const gen = prefsSaveGen.current
    prefsMutation.mutate(
      { document },
      {
        onSuccess: () => {
          if (prefsSaveGen.current !== gen) return
          prefsDirtyRef.current = false
          // dataUpdatedAt latch in the apply effect re-applies after onSettled's
          // invalidate (isMutating === 1), including other tabs' writes.
        },
      },
    )
  }

  const virtualizerRef = useRef<{
    scrollToIndex: (index: number, options?: { align?: 'start' | 'center' | 'end' | 'auto' }) => void
  }>({ scrollToIndex: () => {} })
  const locateRef = useRef<(id: string) => number>(() => -1)
  const selectTries = useRef(0)
  useEffect(() => onFlash(setFlashId), [])

  useEffect(() => {
    const timer = setTimeout(() => setQueryText(filter), 120)
    return () => clearTimeout(timer)
  }, [filter])

  const latestTableSave = useRef<TablePrefsSnapshot>({
    view,
    workspaceId: workspace.id,
    table: { sort, groupBy, sizes },
    updatedAt: view.updated_at,
  })
  latestTableSave.current = {
    view,
    workspaceId: workspace.id,
    table: { sort, groupBy, sizes },
    updatedAt: view.updated_at,
  }
  const tableSaver = useRef<ReturnType<typeof createTablePrefsSaver> | null>(null)
  if (!tableSaver.current) {
    tableSaver.current = createTablePrefsSaver(async (body, signal) => {
      const post = (patch: ViewState, expected: string | null | undefined) =>
        api.post('/v1/views', {
          body: {
            id: body.id,
            workspace_id: body.workspace_id,
            type: body.type,
            title: body.title,
            pane: body.pane,
            position: body.position,
            state: freeObject(patch),
            ...(expected !== undefined ? { expected_updated_at: expected } : {}),
          },
          signal,
        })
      if (body.expected_updated_at === undefined) return post(viewStateRecord(body.state), undefined)
      return saveVersionedViewKeys({
        viewId: body.id,
        baseUpdatedAt: resolveViewExpectedAt(body.id, body.expected_updated_at),
        pending: viewStateRecord(body.state),
        latestPending: () => viewStateRecord(tablePrefsBody(latestTableSave.current).state),
        post,
        refetch: async () => {
          const snapshot = latestTableSave.current
          const fresh = await api.get('/v1/workspaces/{id}', { params: { path: { id: snapshot.workspaceId } } })
          const found = fresh.views?.find((item) => item.id === snapshot.view.id)
          if (found?.updated_at) {
            latestTableSave.current = { ...latestTableSave.current, updatedAt: found.updated_at }
            recordViewClock(snapshot.view.id, found.updated_at)
          }
          return { state: viewStateRecord(found?.state), updated_at: found?.updated_at ?? null }
        },
        isConflict: (error) => error instanceof ApiError && error.status === 409,
        onConflict: () => acknowledgeWriteError(409),
      })
    }, {
      onSaved: (_snapshot, result) => {
        const updatedAt = result && typeof result === 'object' && 'updated_at' in result
          ? (result as { updated_at?: string }).updated_at
          : undefined
        if (updatedAt !== undefined) {
          latestTableSave.current = { ...latestTableSave.current, updatedAt }
          recordViewClock(latestTableSave.current.view.id, updatedAt)
        }
      },
    })
  }

  useEffect(() => {
    if (workspace.locked || !viewCanEdit(view)) return
    tableSaver.current?.schedule(() => latestTableSave.current)
    return () => tableSaver.current?.cancel()
  }, [sort, groupBy, sizes, view, workspace])

  const prefs = useQuery({
    queryKey: ['column-prefs', view.id],
    queryFn: () => fetchColumnPrefs(view.id),
    enabled: Boolean(view.id),
    retry: false,
    // Concurrent optimistic saves invalidate on settle; refetch after stale / focus.
    staleTime: 30_000,
  })
  const hasColumnOverride = columnPrefsHasOverride(prefs.data)

  const catalogs = useCatalogsQuery()
  const workspaceCatalog = workspaceCatalogRef(workspace)
  const catalogIds = useMemo(() => {
    const map: Record<string, string> = {}
    for (const row of catalogs.data ?? []) {
      if (row.id && row.key) map[row.id] = row.key
    }
    return map
  }, [catalogs.data])
  // Definitions of the workspace catalog still name every type. A saved view
  // stores the type id, so the table catalog is chosen only after that id
  // becomes a key. Keying this query on the final catalog would flip back
  // while the other catalog's definitions load.
  const baseCatalogKey = catalogKeyOf(view.state, workspaceCatalog, catalogIds)
  const baseDefs = useQuery({
    queryKey: ['definitions', baseCatalogKey],
    queryFn: () => inCatalog(baseCatalogKey, () => api.get('/v1/definitions')),
    enabled: baseCatalogKey.length > 0,
  })
  const storedTypeToken = view.state && typeof view.state === 'object' && typeof (view.state as { type_key?: unknown }).type_key === 'string'
    ? (view.state as { type_key: string }).type_key
    : ''
  const baseResolved = typeOfView(view, typeNames(baseDefs.data, uiLanguage))?.key ?? ''
  // A peer table's type id is not in the workspace catalog's projection.
  // The type key lives on the catalog that is bound to that type.
  const scanKeys = useMemo(
    () => (!baseResolved && isTypeId(storedTypeToken)
      ? (catalogs.data ?? []).flatMap((row) => (row.key && row.key !== baseCatalogKey ? [row.key] : []))
      : []),
    [baseResolved, storedTypeToken, catalogs.data, baseCatalogKey],
  )
  const scannedDefs = useQueries({
    queries: scanKeys.map((key) => ({
      queryKey: ['definitions', key],
      queryFn: () => inCatalog(key, () => api.get('/v1/definitions')),
      staleTime: 30_000,
    })),
  })
  const scannedKey = scannedDefs
    .map((query) => typeOfView(view, typeNames(query.data, uiLanguage))?.key ?? '')
    .find((key) => key.length > 0) ?? ''
  const resolvedTypeKey = baseResolved || scannedKey
  const catalogKey = tableCatalogKey(view.state, workspaceCatalog, catalogs.data, resolvedTypeKey)
  const catalogReady = catalogKey.length > 0
  const defs = useQuery({
    queryKey: ['definitions', catalogKey],
    queryFn: () => inCatalog(catalogKey, () => api.get('/v1/definitions')),
    enabled: catalogReady,
  })
  // Align restored view-row sort tokens with Typesense fields once definitions load.
  useEffect(() => {
    if (!defs.data) return
    const coercedSort = coerceTableSort(sort, defs.data)
    if (coercedSort !== sort) setSort(coercedSort)
    const coercedGroup = coerceTableGroupBy(groupBy, defs.data)
    if (coercedGroup !== groupBy) setGroupBy(coercedGroup)
  }, [defs.data, sort, groupBy])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      const field = document.querySelector<HTMLInputElement>('.pane.focused [data-testid="quick-filter"]')
        ?? document.querySelector<HTMLInputElement>('[data-testid="quick-filter"]')
      if (!field) return
      event.preventDefault()
      field.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const names = typeNames(defs.data, uiLanguage)
  const bound = typeOfView(view, names) ?? (isGenericObjectTitle(view.title) ? names[0] : undefined)
  const storedTypeId = view.state && typeof view.state === 'object' && typeof (view.state as { object_type?: unknown }).object_type === 'string'
    ? (view.state as { object_type: string }).object_type
    : ''
  const showAllTypeId = bound?.id || storedTypeId
  const typeKey = bound?.key ?? ''
  const assortments = useQuery({
    queryKey: ['assortments', typeKey],
    queryFn: () => api.get('/v1/assortments', { params: { query: { type: typeKey } } }),
    enabled: Boolean(typeKey),
  })
  const selectionRows = (assortments.data?.assortments ?? []).filter((item) =>
    selectionMatchesType(item, typeKey, bound?.id ?? ''),
  )
  const activeManual = selectionRows.find((item) => String(item.id) === activeSelectionId)
  const activeManualSelectionId = activeManual
    && selectionKind(activeManual.kind) !== 'dynamic'
    && (memberIdsOf(activeManual).length > 0 || isHandPickedQuery(activeManual.query))
    ? String(activeManual.id)
    : ''
  const memberError = useSyncExternalStore(subscribeMemberError, memberErrorSnapshot, memberErrorSnapshot)
  useEffect(() => {
    if (!activeSelectionId || !assortments.isSuccess) return
    if (selectionRows.some((item) => String(item.id) === activeSelectionId)) return
    // The applied chip was deleted (or no longer belongs to this type): fall
    // back to All at once instead of leaving the table on the stale filter.
    setActiveSelectionId('')
    setFilter('')
    setQueryText('')
    setSelectionFilter('')
    setLocalGroup(null)
    if (!workspace.locked) session.setGroup(null)
    setLabelFilter('')
  }, [activeSelectionId, assortments.isSuccess, selectionRows, session, workspace.locked])
  useEffect(() => {
    session.setListType?.(typeKey || null)
  }, [session, typeKey])
  useEffect(() => {
    const open = () => {
      if (session.objectId) setMoving(session.objectId)
    }
    window.addEventListener('braian-move-group', open)
    return () => window.removeEventListener('braian-move-group', open)
  }, [session.objectId])
  useEffect(() => {
    publishSelectionLabels(labelCodes(labelFilter.split(' && ').map((part) => part.replace(/^a_[A-Za-z0-9_]+:=/, ''))))
  }, [labelFilter])
  // A peer source replaces the global group filter: the view follows the other
  // view's row/node, not whatever group happens to be selected in the tree.
  const peerSource = peerSourceOf(view.state)
  const sourceLocked = isSourceLocked(view.state)
  const sourcePin = sourceLocked ? sourcePinOf(view.state) : null
  const explicitAll = isExplicitAllSource(view.state)
  const groupFilterApplies = !peerSource && !explicitAll
  const peerKey = peerSource ? `${peerSource.viewId}:${peerSource.selection}:${peerSource.linkType ?? ''}` : ''
  useEffect(() => {
    if (peerKey) setActiveSelectionId('')
  }, [peerKey])
  const peerSourceView = peerSource
    ? ((workspace.views as PanesView[] | null | undefined) ?? []).find((item) => item.id === peerSource.viewId)
    : undefined
  const peerSourceType = peerSourceView ? typeOfView(peerSourceView, names) : undefined
  const peerSourceTypeId = peerSourceType?.id ?? ''
  const peerSourceTypeKey = peerSourceType?.key ?? ''
  const livePeerRows = useSyncExternalStore(
    subscribeUiSelections,
    () => (peerSource ? readSelection(peerSource.viewId) : EMPTY_SELECTION),
    () => (peerSource ? readSelection(peerSource.viewId) : EMPTY_SELECTION),
  )
  // A table publishes the globally marked object as a fallback when it has no
  // active row. Keep only rows that really belong to the source view's type.
  const peerRows = useMemo(
    () => (!peerSourceTypeId && !peerSourceTypeKey
      ? livePeerRows
      : livePeerRows.filter((row) => !row.type || row.type === peerSourceTypeId || row.type === peerSourceTypeKey)),
    [livePeerRows, peerSourceTypeId, peerSourceTypeKey],
  )
  const livePeerNode = useSyncExternalStore(
    subscribeUiSelections,
    () => (peerSource?.selection === 'node' ? readTreeNode(peerSource.viewId) : null),
    () => (peerSource?.selection === 'node' ? readTreeNode(peerSource.viewId) : null),
  )
  const pinnedPeerNode = sourcePin?.selection === 'node'
    ? { structureKey: sourcePin.structureKey, groupKey: sourcePin.groupKey }
    : null
  const peerNode = sourceLocked ? pinnedPeerNode : livePeerNode
  const markedPeerRow = useSyncExternalStore(
    subscribeUiSelections,
    () => readMarkedSelection(),
    () => readMarkedSelection(),
  )
  const storedPeerRows = peerSource?.selection === 'row' && (peerSource.objectIds?.length ?? 0) > 0
    ? peerSource.objectIds!.map((id) => ({ id, key: '', name: '', type: '' }))
    : []
  const reloadPeerRows = peerRows.length > 0
    ? peerRows
    : storedPeerRows.length > 0
      ? storedPeerRows
      : (!markedPeerRow?.id || !peerSource || peerSource.selection !== 'row'
          ? peerRows
          : (markedPeerRow.type === peerSourceTypeId || markedPeerRow.type === peerSourceTypeKey
              ? [markedPeerRow]
              : peerRows))
  const effectivePeerRows = sourcePin?.selection === 'row'
    ? sourcePin.ids.map((id) => ({ id, key: '', name: '', type: '' }))
    : reloadPeerRows
  const sourceTypeKey = peerSourceView
    ? (typeOfView(peerSourceView, typeNames(baseDefs.data, uiLanguage))?.key
      ?? typeOfView(peerSourceView, names)?.key
      ?? '')
    : ''
  const sourceCatalogKey = peerSourceView
    ? tableCatalogKey(peerSourceView.state, workspaceCatalog, catalogs.data, sourceTypeKey)
    : ''
  const peerIds = useQuery({
    queryKey: [
      'peer-links',
      peerLinkCatalog(sourceCatalogKey, catalogKey),
      peerSource?.viewId ?? '',
      typeKey,
      peerSource?.linkType ?? '',
      effectivePeerRows.map((row) => row.id).join(','),
      sourceLocked ? 'locked' : 'live',
    ],
    queryFn: () => inCatalog(
      peerLinkCatalog(sourceCatalogKey, catalogKey),
      () => linkedPeerIds(effectivePeerRows.map((row) => row.id), typeKey, peerSource?.linkType),
    ),
    enabled: Boolean(catalogReady && typeKey && peerSource?.selection === 'row' && effectivePeerRows.length > 0),
    staleTime: 5_000,
  })
  // A structure-tree peer with no node yet lists the whole type. A chosen node
  // includes that group and its descendants. A row peer with no row stays empty.
  const nodeAwaitingGroup = peerSource?.selection === 'node' && !peerNode
  const peerFilter = peerSource
    ? peerSource.selection === 'node'
      ? structurePeerFilter(peerNode, defs.data)
      : (peerIds.isSuccess ? peerIdsFilter(peerIds.data) : peerIdsFilter([]))
    : ''
  const handPicked = selectionFilter.startsWith('id:=[') || selectionFilter === EMPTY_MANUAL_FILTER
  const selectionMode: SelectionApplyMode = peerSource
    ? peerSource.selection === 'node' ? 'node' : 'peer'
    : explicitAll ? 'explicit-all' : 'follow'
  const chipContext = selectionChipContext({
    sessionGroup: session.group,
    activeLabelFilter: labelFilter,
    activeSelectionFilter: selectionFilter,
    activeSelectionId,
    activeFilter: filter,
    sessionGroupApplies: groupFilterApplies,
    localGroup,
    defs: defs.data,
  })
  const filterBy = [objectTableFilter(typeKey, !handPicked && chipContext.groupFilterApplies ? chipContext.activeGroup : null, defs.data), peerFilter, selectionFilter, labelFilter, ...pathFilters]
    .filter(Boolean)
    .join(' && ')
  const enableGroupAssortmentFilter = useCallback(async () => {
    if (!explicitAll || workspace.locked || !viewCanEdit(view)) return
    const prevState = view.state
    const nextState = clearExplicitAllSource(view.state)
    const surface = queryClient.getQueryData<Json>(['workspace', workspace.id])
    if (surface && typeof surface === 'object' && !Array.isArray(surface)) {
      const views = (surface.views as Json[] | undefined) ?? []
      queryClient.setQueryData(['workspace', workspace.id], {
        ...surface,
        views: views.map((item) => (String(item.id) === view.id ? { ...item, state: nextState } : item)),
      })
    }
    try {
      await saveViewChange({
        id: view.id,
        workspaceId: workspace.id,
        type: view.type,
        title: view.title,
        pane: view.pane ?? 'center',
        position: view.position ?? 0,
        baseState: viewStateRecord(prevState),
        nextState: viewStateRecord(nextState),
        updatedAt: view.updated_at,
        post: (body) => api.post('/v1/views', {
          body: {
            id: body.id,
            workspace_id: body.workspace_id,
            type: body.type,
            title: body.title,
            pane: body.pane,
            position: body.position,
            state: freeObject(body.state),
            ...(body.expected_updated_at !== undefined ? { expected_updated_at: body.expected_updated_at } : {}),
          },
        }),
        refetch: async () => {
          const fresh = await api.get('/v1/workspaces/{id}', { params: { path: { id: workspace.id } } })
          const found = fresh.views?.find((item) => item.id === view.id)
          return { state: viewStateRecord(found?.state), updated_at: found?.updated_at ?? null }
        },
        isConflict: (error) => error instanceof ApiError && error.status === 409,
        onConflict: () => acknowledgeWriteError(409),
      })
    } catch (reason) {
      if (surface && typeof surface === 'object' && !Array.isArray(surface)) {
        const views = (surface.views as Json[] | undefined) ?? []
        queryClient.setQueryData(['workspace', workspace.id], {
          ...surface,
          views: views.map((item) => (String(item.id) === view.id ? { ...item, state: prevState } : item)),
        })
      }
      const message = writeErrorMessage(reason) ?? copy.saveFailed
      setFilterSetupError(message)
      throw reason
    }
  }, [explicitAll, workspace.id, workspace.locked, view, queryClient])
  const commitSelection = (patch: { filter: string; selectionFilter: string; labelFilter: string; selectionId: string; localGroup: string | null; globalGroup?: string | null }) => {
    setFilter(patch.filter)
    setSelectionFilter(patch.selectionFilter)
    setLabelFilter(patch.labelFilter)
    setActiveSelectionId(patch.selectionId)
    setLocalGroup(patch.localGroup)
    if (patch.globalGroup !== undefined && !workspace.locked) session.setGroup(patch.globalGroup)
  }
  useEffect(() => {
    const onMembers = (event: Event) => {
      const detail = (event as CustomEvent<SelectionMembersDetail>).detail
      if (!detail?.id || detail.id !== activeSelectionId) return
      setSelectionFilter(memberIdFilter(detail.memberIds))
      setLabelFilter('')
      setLocalGroup(null)
      if (!workspace.locked) session.setGroup(null)
    }
    window.addEventListener(SELECTION_MEMBERS_EVENT, onMembers)
    return () => window.removeEventListener(SELECTION_MEMBERS_EVENT, onMembers)
  }, [activeSelectionId, session, workspace.locked])
  // Click and a selection broadcast from another view share this commit.
  const applySavedSelection = async (item: Json) => {
    const plan = planSelectionApply({
      item,
      ctx: chipContext,
      mode: selectionMode,
      locked: Boolean(workspace.locked),
    })
    if (plan.action === 'ignore') return
    if (plan.action === 'clear') {
      setFilterSetupError('')
      commitSelection({
        filter: '',
        selectionFilter: '',
        labelFilter: '',
        selectionId: '',
        localGroup: null,
        ...(plan.globalGroup !== undefined ? { globalGroup: plan.globalGroup } : {}),
      })
      return
    }
    if (plan.action === 'leave-all') {
      try {
        await enableGroupAssortmentFilter()
      } catch {
        return
      }
    }
    setFilterSetupError('')
    commitSelection(plan.patch)
  }
  useEffect(() => {
    const onApply = (event: Event) => {
      const item = (event as CustomEvent<Json>).detail
      if (!item || !selectionMatchesType(item, typeKey, bound?.id ?? '')) return
      void applySavedSelection(item)
    }
    window.addEventListener(SELECTION_APPLIED_EVENT, onApply)
    return () => window.removeEventListener(SELECTION_APPLIED_EVENT, onApply)
  }, [applySavedSelection, typeKey, bound?.id])
  const typeIdForPaths = bound?.id ?? ''
  const attributePaths = useQuery({
    queryKey: ['attribute-paths', catalogKey, typeIdForPaths],
    queryFn: () =>
      inCatalog(catalogKey, () =>
        api.get('/v1/types/{id}/attribute-paths', { params: { path: { id: typeIdForPaths } } })),
    enabled: Boolean(catalogReady && typeIdForPaths),
  })
  const systemColumns = attributePaths.data?.system_columns ?? []


  useEffect(() => {
    if (prefs.isPending || prefs.isFetching) return
    // Wait for system_columns when the type is known so injection uses the API allowlist.
    if (typeIdForPaths && attributePaths.isPending) return
    // Local edits and in-flight saves win over a refetch that landed mid-edit.
    if (prefsDirtyRef.current) return
    if (queryClient.isMutating({ mutationKey: columnPrefsMutationKey(view.id) }) > 0) return
    // Defaults for a type come from /v1/definitions (Brand is only there). Until
    // that GET lands, defaultColumnIdsForType falls back to builtin columns; wait
    // instead of latching those. Saved v2 prefs are usable without definitions.
    const saved = prefs.isSuccess ? prefs.data?.document : null
    const savedColumns = Array.isArray(saved?.columns) ? saved.columns : []
    const hasSavedPrefs = Number(saved?.version ?? 0) === 2 && savedColumns.length > 0
    const expectsType = Boolean(typeKey || view.state?.object_type || view.state?.type_key)
    const definitionsSettled = defs.data !== undefined || defs.isError || !catalogReady
    if (!hasSavedPrefs && expectsType && !definitionsSettled) return
    const updatedAt = prefs.dataUpdatedAt ?? 0
    // Same snapshot we already applied (unless onVisible/onSuccess cleared the latch).
    // Definitions are part of the key: defaults must be recomputed when the type
    // becomes known, without touching a saved prefs document.
    if (
      prefsApplied.current
      && prefsAppliedAt.current === updatedAt
      && prefsAppliedDefs.current === defs.data
    ) return
    prefsApplied.current = true
    prefsAppliedAt.current = updatedAt
    prefsAppliedDefs.current = defs.data
    const seedDefaults = () => {
      // Same defaults as an empty prefs document (never flash before prefsReady).
      const viewOrder = (view.state as { table?: { order?: unknown } } | undefined)?.table?.order
      if (Array.isArray(viewOrder)) {
        const orderIds = viewOrder.map(String)
        const ensured = ensureSystemColumns(orderIds, [], systemColumns)
        setOrder((current) => (current.length > 0 ? current : ensured.order))
        setHidden((current) => (current.length > 0 ? current : ensured.hidden))
        prefsSnapshot.current = JSON.stringify([ensured.order, ensured.hidden])
      } else if (typeKey) {
        const defaults = defaultColumnIdsForType(typeKey, defs.data)
        const ensured = ensureSystemColumns(defaults, [], systemColumns)
        setOrder((current) => (current.length > 0 ? current : ensured.order))
        setHidden((current) => (current.length > 0 ? current : ensured.hidden))
        prefsSnapshot.current = JSON.stringify([ensured.order, ensured.hidden])
      } else {
        // Harness / untitled view: seed builtin chrome once (never clobber a local move).
        const builtinIds = columns.map((column) => column.id)
        setOrder((current) => (current.length > 0 ? current : builtinIds))
        setHidden((current) => (current.length > 0 ? current : []))
        prefsSnapshot.current = JSON.stringify([builtinIds, []])
      }
    }
    const applied =
      prefs.isSuccess
        ? prefsToOrderHidden(prefs.data, systemColumns, typeKey, defs.data)
        : null
    if (applied) {
      setPrefsLoadFailed(false)
      setOrder(applied.order)
      setHidden(applied.hidden)
      // Align baseline so this apply does not schedule a PUT.
      prefsSnapshot.current = JSON.stringify([applied.order, applied.hidden])
    } else if (prefs.isSuccess && !prefs.data?.document) {
      // No saved prefs row: defaults only after load (never as a flash).
      setPrefsLoadFailed(false)
      seedDefaults()
    } else if (prefs.isError) {
      // Failed GET: seed defaults so Fields › / drag mutate a real order, not [].
      setPrefsLoadFailed(true)
      seedDefaults()
    }
    setPrefsReady(true)
  }, [prefs.isPending, prefs.isFetching, prefs.isSuccess, prefs.isError, prefs.data, prefs.dataUpdatedAt, typeKey, attributePaths.isPending, systemColumns, defs.data, defs.isError, catalogReady, view.state, view.id, queryClient])

  // Other tabs' saves: when this tab becomes visible again and is clean, drop the
  // one-shot latch and invalidate so React Query refetches and apply can run.
  // Do not listen to window focus — that fires on ordinary clicks and races saves.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      // Hidden before the mutate timer: only keepalive ran and dirty stayed true, so
      // we would never sync other tabs. Finish via TanStack mutate (clears dirty on
      // success; onSettled still invalidates when isMutating === 1).
      if (prefsDirtyRef.current) {
        flushPrefsRef.current()
        return
      }
      if (queryClient.isMutating({ mutationKey: columnPrefsMutationKey(view.id) }) > 0) return
      prefsApplied.current = false
      void queryClient.invalidateQueries({ queryKey: columnPrefsQueryKey(view.id) })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [queryClient, view.id])
  useLayoutEffect(() => {
    if (!prefsReady) return
    const snapshot = JSON.stringify([order, hidden])
    // The first run after the GET is the baseline: never PUT the load itself.
    if (prefsSnapshot.current === null) {
      prefsSnapshot.current = snapshot
      return
    }
    if (prefsSnapshot.current === snapshot) return
    const document = orderHiddenToDocument(
      order,
      hidden,
      attributePaths.data?.paths.map((path) => path.text),
      systemColumns,
    )
    if (document.columns.length === 0) return
    latestPrefsDocument.current = document
    prefsDirtyRef.current = true
    prefsSaveGen.current += 1
    prefsSnapshot.current = snapshot
    if (prefsSaveTimer.current != null) clearTimeout(prefsSaveTimer.current)
    prefsSaveTimer.current = setTimeout(() => {
      prefsSaveTimer.current = null
      flushPrefsRef.current()
    }, 0)
    return () => {
      if (prefsSaveTimer.current != null) {
        clearTimeout(prefsSaveTimer.current)
        prefsSaveTimer.current = null
      }
      // Leaving the effect (nav away / unmount / superseded edit): flush.
      flushPrefsRef.current()
    }
  }, [order, hidden, prefsReady, attributePaths.data, systemColumns, view.id])
  useEffect(() => {
    const flush = () => flushPrefsRef.current({ keepalive: true })
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('beforeunload', flush)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('beforeunload', flush)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])
  const sortBy = defs.data ? coerceTableSort(sort, defs.data) : ''
  const groupField = groupBy && defs.data ? coerceTableGroupBy(groupBy, defs.data) : ''
  listQueryRef.current = { q: queryText, filter: filterBy, sort: sortBy, group: groupField, catalog: catalogKey }
  defsRef.current = defs.data
  const probe = useQuery({
    queryKey: ['objects', catalogKey, queryText, filterBy, sortBy, groupField, 1],
    queryFn: () => inCatalog(catalogKey, () => loadPage(queryText, filterBy, sortBy, groupField, 1)),
    enabled: catalogReady && online && Boolean(defs.data),
    placeholderData: (previous) => previous,
  })
  const wasOffline = useRef(false)
  useEffect(() => {
    if (!online) {
      wasOffline.current = true
      return
    }
    if (!wasOffline.current) return
    wasOffline.current = false
    if (probe.isError || probe.isFetched) {
      void probe.refetch()
      void queryClient.invalidateQueries({ queryKey: ['objects', catalogKey] })
    }
  }, [online, probe, queryClient, catalogKey])
  const found = Number(probe.data?.found ?? 0)
  const virtualizer = useVirtualizer({
    count: groupBy ? 0 : found,
    getScrollElement: () => parent.current,
    estimateSize: () => 28,
    overscan: 16,
    // The sticky header is in normal flow ahead of the virtual rows, so item
    // offsets already start below it. Padding here would hide an extra row
    // and make ArrowUp jump past the top edge.
  })
  const visible = virtualizer.getVirtualItems()
  const start = visible[0]?.index ?? 0
  const end = visible.at(-1)?.index ?? start
  const pages = groupBy ? [] : [...new Set([Math.floor(start / pageSize) + 1, Math.floor(end / pageSize) + 1])]
  const windows = useQueries({
    queries: pages.map((page) => ({
      queryKey: ['objects', catalogKey, queryText, filterBy, sortBy, groupField, page],
      queryFn: () => inCatalog(catalogKey, () => loadPage(queryText, filterBy, sortBy, groupField, page)),
      enabled: catalogReady && Boolean(defs.data),
      placeholderData: (previous: Awaited<ReturnType<typeof loadPage>> | undefined) => previous,
    })),
  })
  const byIndex = new Map<number, ObjRow>()
  const rowsRef = useRef(byIndex)
  for (const result of windows) {
    const page = Number(result.data?.page ?? 0)
    const hits = (result.data?.hits as Json[] | undefined) ?? []
    hits.forEach((hit, offset) => {
      const doc = (hit.document as Json) ?? hit
      byIndex.set((page - 1) * pageSize + offset, toRow(doc, defs.data))
    })
  }
  const groups = ((probe.data?.groups as Json[] | undefined) ?? []).map((group) => ({
    key: String(group.key ?? ''),
    found: Number(group.found ?? 0),
    hits: ((group.hits as Json[]) ?? []).map((hit) => toRow((hit.document as Json) ?? hit, defs.data)),
  }))
  const groupedRows = groups.flatMap((group) => group.hits)
  // A peer source with nothing to follow shows an empty state, never every row.
  const peerSelectionLabel = sourcePin?.caption
    ?? (peerSource?.selection === 'node'
      ? (peerNode ? structureCaption(peerNode.groupKey, defs.data, peerNode.structureKey) || peerNode.groupKey : '')
      : peerRowSelectionCaption(effectivePeerRows, peerSourceType?.plural))
  const peerHasSelection = peerSource?.selection === 'node' ? Boolean(peerNode) : effectivePeerRows.length > 0
  const tableQueryLabel = (
    queryText
    || filter
    || labelFilter
    || (selectionFilter === EMPTY_MANUAL_FILTER ? '' : selectionFilter)
  ).trim()
  const peerLinkedCount = peerSource?.selection === 'node'
    ? (probe.isSuccess && !probe.isFetching ? found : null)
    : (peerIds.isSuccess ? peerIds.data.length : null)
  const peerEmpty = nodeAwaitingGroup || tableQueryLabel
    ? null
    : peerEmptyState({
      source: peerSource,
      sourceView: peerSourceView,
      targetType: bound,
      hasSelection: peerHasSelection,
      selectionLabel: peerSelectionLabel,
      linkedCount: peerLinkedCount,
    })
  const listCount = groupBy ? groupedRows.length : found
  const matchCount = groupBy ? groups.reduce((sum, group) => sum + group.found, 0) : found
  const rowAt = (index: number) => (groupBy ? groupedRows[index] : byIndex.get(index))
  const rowFromId = (id: string): ObjRow | undefined => {
    const held = heldRows.current.get(id)
    if (held) return held
    if (groupBy) return groupedRows.find((row) => row.id === id)
    for (const row of rowsRef.current.values()) if (row.id === id) return row
    return undefined
  }
  const rowsForIds = (ids: string[]) => {
    const rows: ObjRow[] = []
    for (const id of ids) {
      const row = rowFromId(id)
      if (row) rows.push(row)
    }
    return rows
  }
  const selectionCount = rangeBounds ? rangeBounds.end - rangeBounds.start + 1 : selected.length
  useEffect(() => {
    let dialogOpenOnEscape = false
    const onCapture = (event: KeyboardEvent) => {
      dialogOpenOnEscape = event.key === 'Escape' && Boolean(document.querySelector('[role="dialog"]'))
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (dialogOpenOnEscape) return
      const target = event.target
      if (
        target instanceof Element
        && target.closest(
          '.graph-wrap, [data-testid="graph-full"], canvas[data-testid="graph"], [data-testid="object-detail"], [data-testid="context-menu"], [data-testid="standard-cell-editor"], .standard-cell-editor-stack, .cell-editor',
        )
      ) return
      if (selected.length === 0 && selectionCount === 0) return
      clearPaintedSelection({ dropObject: true })
    }
    window.addEventListener('keydown', onCapture, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onCapture, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [selected.length, selectionCount, clearPaintedSelection])
  const paintedSelection = (() => {
    if (!rangeBounds) return selected
    const ids: string[] = []
    for (let index = rangeBounds.start; index <= rangeBounds.end; index += 1) {
      const row = rowAt(index)
      if (row?.id) ids.push(row.id)
    }
    return ids
  })()
  const activeRow = active >= 0 ? rowAt(active) : undefined
  virtualizerRef.current = virtualizer
  locateRef.current = (id: string) => {
    if (groupBy) {
      const byGroup = groupedRows.findIndex((row) => row.id === id || row.key === id)
      if (byGroup >= 0) return byGroup
    }
    for (const [index, row] of byIndex) {
      if (row.id === id || row.key === id) return index
    }
    return -1
  }

  rowsRef.current = byIndex
  const knownStamp = [...byIndex.values()].map((row) => `${row.id}:${row.key}:${row.name}:${row.type}`).join('|')
  const [selectTick, setSelectTick] = useState(0)
  // Search is a few seconds behind the write. Keep asking until the new row is on the page.
  useEffect(() => {
    if (!pendingSelectId) {
      selectTries.current = 0
      return
    }
    const index = locateRef.current(pendingSelectId)
    if (index >= 0) {
      setActive(index)
      setSelected([pendingSelectId])
      session.setObjectId(pendingSelectId)
      setPendingSelectId(null)
      virtualizerRef.current.scrollToIndex(index)
      return
    }
    if (selectTries.current >= 40) return
    const timer = setTimeout(() => {
      selectTries.current += 1
      void queryClient.invalidateQueries({ queryKey: ['objects'] })
      setSelectTick((tick) => tick + 1)
    }, 500)
    return () => clearTimeout(timer)
  }, [pendingSelectId, knownStamp, selectTick, session, queryClient])
  const clearedForUrlObject = useRef<string | null>(null)
  const urlObjectBootSync = useRef(false)
  const urlObjectParam = useRef<string | null>(null)
  const urlObjectToken =
    typeof window === 'undefined'
      ? ''
      : (parseUrlState(Object.fromEntries(new URLSearchParams(window.location.search))).object ?? '')
  useEffect(() => {
    const id = session.objectId
    if (!id || !knownStamp) return
    const url = parseUrlState(typeof window === 'undefined' ? {} : Object.fromEntries(new URLSearchParams(window.location.search)))
    if (!url.object) {
      urlObjectParam.current = null
      return
    }
    if (urlObjectParam.current !== url.object) {
      urlObjectParam.current = url.object
      urlObjectBootSync.current = false
      clearedForUrlObject.current = null
    }
    if (url.ws) {
      const body = queryClient.getQueryData<{ workspaces?: Array<{ id: string; share_token?: string | null; name?: string | null }> }>(['workspaces'])
      const listed: NamedId[] = (body?.workspaces ?? []).map((row) => ({
        id: row.id,
        label: String(row.share_token ?? row.name ?? row.id),
      }))
      const urlWorkspaceId = resolvePublicToken(listed, url.ws)
      if (urlWorkspaceId && urlWorkspaceId !== workspace.id) return
    }
    if (url.catalog && catalogKey && url.catalog !== catalogKey) return
    const opened = queryClient.getQueryData<Json>(['object', id])
    const openedKey = opened ? String(opened.key ?? '') : ''
    if (openedKey && openedKey !== url.object && id !== url.object) return
    const openedTypeKey = opened ? String(opened.type_key ?? '') : ''
    if (openedTypeKey && typeKey && openedTypeKey !== typeKey) return
    const rowIndex = locateRef.current(id)
    const urlIndex = url.object && url.object !== id ? locateRef.current(url.object) : -1
    const index = rowIndex >= 0 ? rowIndex : urlIndex
    if (index >= 0) {
      const row = rowAt(index)
      const rowId = row?.id ?? id
      if (clearedForUrlObject.current === id) {
        clearedForUrlObject.current = null
        setSelected([rowId])
        setActive(index)
        virtualizerRef.current.scrollToIndex(index, { align: 'center' })
        return
      }
      if (!urlObjectBootSync.current) {
        urlObjectBootSync.current = true
        setSelected((current) => (current.length > 1 ? current : [rowId]))
        setActive(index)
        virtualizerRef.current.scrollToIndex(index, { align: 'center' })
      }
      return
    }
    if (peerSource && !openedTypeKey && peerSourceView?.type === 'object_table') return
    const narrowed = chipContext.groupFilterApplies && Boolean(chipContext.activeGroup)
    const blockedByLabel = Boolean(labelFilter)
    const blockedBySelection = Boolean(selectionFilter) && !handPicked
    const blockedByQuick = Boolean(queryText.trim() || filter.trim())
    const blockedByPeer = Boolean(peerSource && peerFilter)
    if ((!narrowed && !blockedByLabel && !blockedBySelection && !blockedByQuick && !blockedByPeer) || clearedForUrlObject.current === id) return
    if (urlObjectBootSync.current) return
    clearedForUrlObject.current = id
    setLocalGroup(null)
    // Clear the structure tree only on the first deep-link reveal, or when a peer
    // filter hides the URL object. After the row has synced once, respect later
    // tree picks (row 273) instead of undoing them.
    const clearTreeForUrlObject = !workspace.locked && (blockedByPeer || (!urlObjectBootSync.current && narrowed))
    commitSelection({
      filter: '',
      selectionFilter: '',
      labelFilter: '',
      selectionId: '',
      localGroup: null,
      ...(clearTreeForUrlObject ? { globalGroup: null } : {}),
    })
    if (peerSource && !workspace.locked && viewCanEdit(view)) {
      const prevState = view.state
      const nextState = clearPeerSource(view.state)
      if (JSON.stringify(prevState) !== JSON.stringify(nextState)) {
        const surface = queryClient.getQueryData<Json>(['workspace', workspace.id])
        if (surface && typeof surface === 'object' && !Array.isArray(surface)) {
          const views = (surface.views as Json[] | undefined) ?? []
          queryClient.setQueryData(['workspace', workspace.id], {
            ...surface,
            views: views.map((item) => (String(item.id) === view.id ? { ...item, state: nextState } : item)),
          })
        }
        void saveViewChange({
          id: view.id,
          workspaceId: workspace.id,
          type: view.type,
          title: view.title,
          pane: view.pane ?? 'center',
          position: view.position ?? 0,
          baseState: viewStateRecord(prevState),
          nextState: viewStateRecord(nextState),
          updatedAt: view.updated_at,
          post: (body) => api.post('/v1/views', {
            body: {
              id: body.id,
              workspace_id: body.workspace_id,
              type: body.type,
              title: body.title,
              pane: body.pane,
              position: body.position,
              state: freeObject(body.state),
              ...(body.expected_updated_at !== undefined ? { expected_updated_at: body.expected_updated_at } : {}),
            },
          }),
          refetch: async () => {
            const fresh = await api.get('/v1/workspaces/{id}', { params: { path: { id: workspace.id } } })
            const found = fresh.views?.find((item) => item.id === view.id)
            return { state: viewStateRecord(found?.state), updated_at: found?.updated_at ?? null }
          },
          isConflict: (error) => error instanceof ApiError && error.status === 409,
          onConflict: () => acknowledgeWriteError(409),
        }).catch((reason: unknown) => reportWriteError(reason))
      }
    }
  }, [
    session.objectId,
    urlObjectToken,
    knownStamp,
    chipContext.activeGroup,
    chipContext.groupFilterApplies,
    labelFilter,
    selectionFilter,
    handPicked,
    queryText,
    filter,
    catalogKey,
    typeKey,
    queryClient,
    session,
    commitSelection,
    peerFilter,
    peerSource,
    peerSourceView?.type,
    view,
    workspace.id,
    workspace.locked,
  ])
  // Rows picked under an old peer filter are out of scope once the source
  // changes. Do not publish them, and drop the local pick so the table cannot
  // keep an invisible selection.
  const peerScope = peerSource
    ? `${peerSource.viewId}:${peerSource.selection}:${peerSource.linkType ?? ''}:${peerFilter}`
    : ''
  const peerScopeRef = useRef(peerScope)
  // Reload restores the open object from the URL, but a fresh table starts with
  // no row selection, so a peer view that follows it would show its empty state.
  // Adopt the marked object once it belongs to this table's type and the user
  // has not picked a row here. A row peer never adopts it: its rows come from
  // another table. A structure-node peer still lists this type, so the open
  // product stays selected after reload.
  const markedSelection = readMarkedSelection()
  const markedForTable = Boolean(
    markedSelection
    && markedSelection.id
    && markedSelection.type
    && bound
    && (markedSelection.type === bound.id || markedSelection.type === bound.key),
  )
  const adoptsMarkedObject = !peerSource || peerSource.selection === 'node'
  // Set when this mount adopted the URL object, so the tree node arriving
  // (empty filter → group filter) does not drop that restored row.
  const restoredMark = useRef<string | null>(null)
  // Adopt once. A later empty selection is a clear (X, filter, or the last
  // toggle), and must not snap the open object back into the table.
  const adoptedMark = useRef(false)
  useEffect(() => {
    if (adoptedMark.current || !adoptsMarkedObject) return
    if (selected.length > 0) {
      adoptedMark.current = true
      return
    }
    if (!markedForTable || !markedSelection) return
    adoptedMark.current = true
    restoredMark.current = markedSelection.id
    setSelected([markedSelection.id])
    setActive(locateRef.current(markedSelection.id))
  }, [adoptsMarkedObject, markedForTable, markedSelection, selected])
  useEffect(() => {
    const previous = peerScopeRef.current
    const scopeChanged = previous !== peerScope
    peerScopeRef.current = peerScope
    const nodeJustResolved = Boolean(
      scopeChanged
      && peerSource
      && peerSource.selection === 'node'
      && previous === `${peerSource.viewId}:node:${peerSource.linkType ?? ''}:`
      && peerFilter !== '',
    )
    const restoredId = restoredMark.current
    const keepRestored = Boolean(
      nodeJustResolved
      && restoredId
      && (selected.length === 0 || (selected.length === 1 && selected[0] === restoredId)),
    )
    if (keepRestored && restoredId && selected[0] !== restoredId) {
      setSelected([restoredId])
      setActive(locateRef.current(restoredId))
    }
    if (scopeChanged && !keepRestored) {
      restoredMark.current = null
      anchorIndex.current = -1
      selectAllGen.current += 1
      rangeWait.current = null
      rangeBoundsRef.current = null
      setRangeBounds(null)
      setSelectAllOffer(false)
      selectedRef.current = []
      setSelected([])
      setActive(-1)
    } else if (keepRestored) {
      restoredMark.current = null
    }
    // The search box clears on the typed value, not the debounced query.
    // A click in the 120ms before the query commits must keep its rows.
    // Path, label, and selection chips, and a non-peer group, drop the mark
    // too. A peer tree node is already handled above and must keep a restored
    // row when the node filter first arrives.
    const userFilterScope = [
      filter,
      labelFilter,
      selectionFilter,
      pathFilters.join('\n'),
      peerSource ? '' : (chipContext.activeGroup ?? ''),
    ].join('\0')
    const filterChanged = userFilterScopeRef.current !== null && userFilterScopeRef.current !== userFilterScope
    userFilterScopeRef.current = userFilterScope
    const keepId = filterChanged ? keepSelectionRef.current : null
    if (filterChanged) keepSelectionRef.current = null
    const dropForFilter = filterChanged && !keepId
    if (dropForFilter) {
      anchorIndex.current = -1
      selectAllGen.current += 1
      rangeWait.current = null
      rangeBoundsRef.current = null
      setRangeBounds(null)
      setSelectAllOffer(false)
      publishSelectionScope(view.id, null)
      selectedRef.current = []
      setSelected([])
      setActive(-1)
    } else if (filterChanged && keepId) {
      const at = locateRef.current(keepId)
      anchorIndex.current = at
      setSelected([keepId])
      if (at >= 0) setActive(at)
    }
    const known = [...rowsRef.current.values()]
    const described = (id: string) => {
      const row = heldRows.current.get(id) ?? known.find((item) => item.id === id)
      return row
        ? { id: row.id, key: row.key, name: row.name, type: row.type, version: row.version }
        : { id, key: '', name: '', type: '', version: '' }
    }
    // Publish committed selections. Detail and peer panes follow `selected`.
    const publishedIds = (scopeChanged && !keepRestored) || dropForFilter
      ? []
      : filterChanged && keepId
        ? [keepId]
        : selected.length > 0
          ? selected
          : keepRestored && restoredId
            ? [restoredId]
            : []
    const marked = publishedIds.map(described)
    publishTable(view.id, [queryText, filterBy].filter(Boolean).join(' '), sort, filterBy, queryText)
    publishSelection(view.id, marked)
    const dropped = (scopeChanged && !keepRestored) || dropForFilter
    const hintTotal = rangeBounds ? rangeBounds.end - rangeBounds.start + 1 : publishedIds.length
    const published = new Set(publishedIds)
    const detailId = session.objectId && published.has(session.objectId) ? session.objectId : ''
    const hintCount = detailId && hintTotal > 1 ? hintTotal : 0
    publishSelectionHint(view.id, detailId, hintCount)
  }, [active, chipContext.activeGroup, filter, labelFilter, pathFilters, peerFilter, peerScope, peerSource, queryText, rangeBounds, selected, selectionFilter, session, sort, view.id, knownStamp, filterBy])

  const pathList = attributePaths.data?.paths ?? []
  const columnFor = (id: string) => {
    const sort = sortKeyForColumnId(id, defs.data)
    const builtin = columns.find((column) => column.id === id)
    if (builtin) return { ...builtin, header: builtinHeader(builtin.id), sort: sort || builtin.sort }
    // Prefs use `number`; the legacy builtin id is `key`.
    if (id === 'number' || parseColumnId(id).path === 'number') {
      return { id, header: copy.number, size: 128, sort: sort || 'a_number' }
    }
    const { path, qualifiers } = parseColumnId(id)
    const pathLabel =
      systemColumns.find((column) => column.key === id || column.key === path)?.label
      ?? pathList.find((item) => item.text === path)?.label
      ?? path
    // Prefer qualifier-aware title when we can rebuild the column from the catalog.
    const catalog = fieldCatalogForType(defs.data ?? {}, typeKey)
    const fieldPath = fieldPathForPath(path, catalog)
    const rebuilt = makeViewColumn(fieldPath, qualifiers, catalog)
    const header = rebuilt ? columnTitle(rebuilt) : pathLabel
    const wide = path.includes('>') || qualifiers.length > 0
    return { id, header, size: wide ? 260 : 160, sort }
  }
  const columnDefs = [
    ...columns,
    ...pathList
      .filter((path) => !columns.some((column) => column.id === path.text))
      .map((path) => ({ id: path.text, header: path.label, size: 160, sort: '' })),
  ]
  const ordered = order.filter(Boolean)
  // Before prefsReady, render no real columns (skeleton instead). After load, empty
  // order means defaults were applied in the prefs effect — still never flash builtins early.
  const all = !prefsReady ? [] : ordered.length > 0 ? ordered : columns.map((column) => column.id)
  const shown = all.filter((id) => !hidden.includes(id))
  const cellColumn = shown.includes(activeColumn) ? activeColumn : shown[0] ?? ''
  const columnHeader = (id: string) => columnFor(id).header
  const columnStamp = all.map((id) => `${id}:${hidden.includes(id) ? 1 : 0}`).join('|')
  useEffect(() => {
    publishColumns(view.id, all.map((id) => ({ id, header: columnHeader(id), hidden: hidden.includes(id) })))
  }, [columnStamp, view.id])
  useEffect(() => {
    publishColumnPrefsOverride(view.id, hasColumnOverride)
  }, [view.id, hasColumnOverride])
  // Record every activation directly, in the event that caused it. Publishing
  // from a passive effect here would land after the next pane's header click
  // when a body click and a Detail open commit later, and the stale publish
  // would steal the keyboard move target from the header the user clicked last.
  const activateColumn = (column: string) => {
    setActiveColumn(column)
    publishActiveColumn(view.id, column)
  }
  const exportVisible = () => {
    const startExport = (ids: string[]) => {
    const body = exportPayload({
      columns: columnDefs,
      hidden,
      order,
      q: queryText,
      filter: filterBy,
      sort,
      ids,
      lang: session.language,
    })
    const known = new Set(body.columns.map((column) => column.id))
    for (const column of exportPaths) {
      if (!known.has(column.id)) body.columns.push(column)
    }
    session.push(copy.exportStarted)
    void runExport(body)
      .then((blob) => {
        saveWorkbook(blob)
        session.push(copy.exportReady)
      })
      .catch((error: unknown) => {
        reportWriteError(error)
      })
    }
    withSelection(startExport)
  }
  const openSetField = (ids: string[]) => {
    if (ids.length === 0) return
    setSetFieldIds(ids)
    setSetFieldError('')
    setSetFieldOpen(true)
  }

  const openAddToGroup = (ids: string[]) => {
    if (ids.length === 0) return
    setAddToGroupIds(ids)
    setAddToGroupOpen(true)
  }

  const addToGroupTypeKeys = () => {
    return addToGroupIds.map((id) => rowFromId(id)?.type ?? typeKey ?? '')
  }

  const openLinkSelected = () => {
    withSelection((ids) => {
      const objects = ids.map((id) => {
        const row = rowFromId(id)
        return row ? endpointOf(row) : { id, typeKey: typeKey || '', name: '', key: '' }
      }).filter((item) => item.id)
      if (objects.length < 2) return
      window.dispatchEvent(new CustomEvent('braian-link-pick', { detail: { objects } }))
    })
  }

  /**
   * Reset to the type default: drop the personal prefs row and paint defaults
   * optimistically. The snapshot is aligned first so the diff effect does not
   * save a lookalike default document on the way out.
   */
  const resetColumnsToDefault = () => {
    const viewOrder = (view.state as { table?: { order?: unknown } } | undefined)?.table?.order
    const defaults = typeKey
      ? defaultColumnIdsForType(typeKey, defs.data)
      : Array.isArray(viewOrder)
        ? viewOrder.map(String)
        : columns.map((column) => column.id)
    const ensured = ensureSystemColumns(defaults, [], systemColumns)
    if (prefsSaveTimer.current != null) {
      clearTimeout(prefsSaveTimer.current)
      prefsSaveTimer.current = null
    }
    prefsDirtyRef.current = false
    latestPrefsDocument.current = null
    prefsSnapshot.current = JSON.stringify([ensured.order, ensured.hidden])
    setOrder(ensured.order)
    setHidden(ensured.hidden)
    void resetColumnPrefs(queryClient, view.id).catch((reason: unknown) => {
      reportWriteError(reason)
    })
  }

  useEffect(() => onUi((event) => {
    const args = event.args
    if (event.name === 'ui.reset_columns') {
      const target = String(args.view ?? args.view_id ?? '')
      if (target && target !== view.id) return
      resetColumnsToDefault()
      return
    }
    if (event.name === 'ui.filter') {
      if (!uiCommandAppliesToView(args, view.id)) return
      if (searchFocusedRef.current) return
      setFilter(String(args.q ?? args.text ?? args.filter ?? ''))
    }
    if (event.name === 'ui.group') {
      if (!uiCommandAppliesToView(args, view.id)) return
      setGroupBy(String(args.group ?? args.by ?? ''))
    }
    if (event.name === 'ui.sort' && args.sort) {
      if (!uiCommandAppliesToView(args, view.id)) return
      setSort(String(args.sort))
    }
    if (event.name === 'ui.select' && args.id) {
      const target = String(args.view ?? '')
      if (target && target !== view.id) return
      const id = String(args.id)
      session.setObjectId(id)
      setSelectAllOffer(false)
      cancelPendingRange()
      publishSelectionScope(view.id, null)
      selectedRef.current = [id]
      committedRange.current = null
      setSelected([id])
      const index = locateRef.current(id)
      anchorIndex.current = index
      if (index >= 0) setActive(index)
    }
    if (event.name === 'ui.select_rows' && Array.isArray(args.ids)) {
      setSelectAllOffer(false)
      cancelPendingRange()
      publishSelectionScope(view.id, null)
      const ids = args.ids.map(String)
      selectedRef.current = ids
      committedRange.current = null
      setSelected(ids)
    }
    if (event.name === 'ui.show_column') {
      const column = String(args.column ?? args.id ?? '')
      // A re-shown column must land last (same rule as Fields toggleField).
      setOrder((current) => [...orderBase(current).filter((id) => id !== column), column])
      setHidden((current) => current.filter((id) => id !== column))
    }
    if (event.name === 'ui.hide_column') setHidden((current) => [...new Set([...current, String(args.column ?? args.id ?? '')])])
    if (event.name === 'ui.move_column') {
      if (!columnMoveAppliesTo(args, view.id)) return
      const from = String(args.from ?? args.column ?? '')
      if (!from) return
      const direction = String(args.direction ?? '')
      if (direction === 'left' || direction === 'right') {
        const delta = direction === 'left' ? -1 : 1
        setOrder((current) => {
          const next = [...orderBase(current)]
          if (!next.includes(from)) next.push(from)
          const at = next.indexOf(from)
          const to = Math.min(next.length - 1, Math.max(0, at + delta))
          if (at === to) return next
          next.splice(at, 1)
          next.splice(to, 0, from)
          return next
        })
        return
      }
      const to = String(args.to ?? '')
      setOrder((current) => {
        const next = orderBase(current).filter((item) => item !== from)
        const at = to ? next.indexOf(to) : next.length
        next.splice(at < 0 ? next.length : at, 0, from)
        return next
      })
    }
    if (event.name === 'ui.export') exportVisible()
  }), [exportPaths, filterBy, hidden, order, queryText, resetColumnsToDefault, selected, session, sort])
  useEffect(() => {
    const onFilter = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string; label?: string }>).detail
      if (detail?.text) {
        setPathValue('')
        setPicker({ text: detail.text, label: detail.label || detail.text })
      } else {
        setPicker('filter')
      }
    }
    const onExport = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string; label?: string }>).detail
      if (detail?.text) {
        const text = detail.text
        const label = detail.label || text
        setExportPaths((current) => current.some((item) => item.id === text) ? current : [...current, { id: text, header: label }])
      } else {
        setPicker('export')
      }
    }
    window.addEventListener('braian-path-filter', onFilter)
    window.addEventListener('braian-export-column', onExport)
    return () => {
      window.removeEventListener('braian-path-filter', onFilter)
      window.removeEventListener('braian-export-column', onExport)
    }
  }, [])

  const followRowImpl = useRef<(row: ObjRow, index: number, fetch: 'immediate' | 'debounced') => void>(() => undefined)

  const loadRangeRows = async (start: number, end: number, gen: number): Promise<ObjRow[] | null> => {
    const query = listQueryRef.current
    const loaded = new Map(rowsRef.current)
    const missing = pagesCovering(start, end, pageSize).filter((page) => {
      const base = (page - 1) * pageSize
      for (let offset = 0; offset < pageSize; offset += 1) {
        const index = base + offset
        if (index < start || index > end) continue
        if (!loaded.has(index)) return true
      }
      return false
    })
    if (missing.length > 0) {
      const bodies = await Promise.all(missing.map((page) => queryClient.fetchQuery({
        queryKey: ['objects', query.catalog, query.q, query.filter, query.sort, query.group, page],
        queryFn: () => inCatalog(query.catalog, () => loadPage(query.q, query.filter, query.sort, query.group, page)),
      })))
      if (selectAllGen.current !== gen) return null
      for (const body of bodies) {
        const page = Number(body.page ?? 0)
        const hits = (body.hits as Json[] | undefined) ?? []
        hits.forEach((hit, offset) => {
          const record = hit as Json
          const doc = (record.document as Json) ?? record
          loaded.set((page - 1) * pageSize + offset, toRow(doc, defsRef.current))
        })
      }
    }
    if (selectAllGen.current !== gen) return null
    if (!idsForIndexRange(loaded, start, end)) return null
    const rows: ObjRow[] = []
    for (let index = start; index <= end; index += 1) {
      const row = loaded.get(index)
      if (!row) return null
      rows.push(row)
    }
    return rows
  }

  const applySelection = (row: ObjRow | undefined, index: number, anchor: number, extend: boolean) => {
    setSelectAllOffer(false)
    if (!extend) {
      cancelPendingRange()
      anchorIndex.current = index
      if (row) {
        commitOne(row)
        followRowImpl.current(row, index, 'immediate')
      }
      return
    }
    const { start, end } = indexRange(anchor, index)
    if (groupBy) {
      cancelPendingRange()
      const loaded = new Map<number, ObjRow>()
      groupedRows.forEach((item, at) => loaded.set(at, item))
      if (!idsForIndexRange(loaded, start, end)) {
        if (row) commitOne(row)
        return
      }
      const rows: ObjRow[] = []
      for (let cursor = start; cursor <= end; cursor += 1) {
        const item = loaded.get(cursor)
        if (item) rows.push(item)
      }
      commitRows(rows, start)
      if (row) followRowImpl.current(row, index, 'debounced')
      return
    }
    const loaded = new Map(rowsRef.current)
    if (idsForIndexRange(loaded, start, end)) {
      cancelPendingRange()
      const rows: ObjRow[] = []
      for (let cursor = start; cursor <= end; cursor += 1) {
        const item = loaded.get(cursor)
        if (item) rows.push(item)
      }
      commitRows(rows, start)
      if (row) followRowImpl.current(row, index, 'debounced')
      return
    }
    const gen = selectAllGen.current + 1
    selectAllGen.current = gen
    const bounds = { start, end }
    rangeBoundsRef.current = bounds
    setRangeBounds(bounds)
    rangeWait.current = loadRangeRows(start, end, gen).then((rows) => {
      if (selectAllGen.current !== gen) return 'cancelled' as const
      if (!rows) {
        failRangeSelection()
        return 'failed' as const
      }
      setRangeSelectionError('')
      commitRows(rows, start)
      const target = rows[index - start]
      if (target) followRowImpl.current(target, index, 'debounced')
      return 'success' as const
    }).catch((error: unknown) => {
      if (selectAllGen.current !== gen) return 'cancelled' as const
      failRangeSelection(error)
      return 'failed' as const
    })
    if (row) followRowImpl.current(row, index, 'debounced')
  }

  // Keep the focused row in view. A virtualized row may mount a frame later;
  // scrolling active is independent of committing a selection.
  useLayoutEffect(() => {
    if (active < 0) return
    const grid = parent.current
    const direction = activeScrollDir.current
    activeScrollDir.current = 'nearest'
    if (!groupBy) {
      // Nearest/minimal virtualizer scroll; edge-aware nudge stays in scrollObjectTableActiveRow.
      virtualizerRef.current.scrollToIndex(active, { align: 'auto' })
    }
    scrollObjectTableActiveRow(grid, direction)
    const frame = requestAnimationFrame(() => {
      scrollObjectTableActiveRow(parent.current, direction)
    })
    return () => cancelAnimationFrame(frame)
  }, [active, groupBy])

  const visibleColumnsKey = shown.join('\0')
  useLayoutEffect(() => {
    if (active < 0 || !cellColumn) return
    scrollObjectTableActiveColumn(parent.current)
  }, [activeColumn, cellColumn, visibleColumnsKey])

  const noteActiveScrollDir = (nextIndex: number) => {
    if (active < 0 || nextIndex === active) activeScrollDir.current = 'nearest'
    else activeScrollDir.current = nextIndex > active ? 'down' : 'up'
  }

  const moveActive = (next: number, extend: boolean) => {
    if (listCount <= 0) return
    const clamped = Math.max(0, Math.min(listCount - 1, next))
    noteActiveScrollDir(clamped)
    setActive(clamped)
    const row = rowAt(clamped)
    if (!row) {
      pendingFollowIndex.current = clamped
      pendingFollowKeepsRange.current = extend
      if (extend) {
        if (anchorIndex.current < 0) anchorIndex.current = active >= 0 ? active : clamped
        applySelection(undefined, clamped, anchorIndex.current, true)
      } else {
        cancelPendingRange()
      }
      return
    }
    pendingFollowIndex.current = null
    if (extend) {
      if (anchorIndex.current < 0) anchorIndex.current = active >= 0 ? active : clamped
      applySelection(row, clamped, anchorIndex.current, true)
    } else {
      anchorIndex.current = clamped
      cancelPendingRange()
      commitOne(row)
      if (row.id !== session.objectId) followRowImpl.current(row, clamped, 'debounced')
    }
  }

  const focusGrid = () => {
    const node = parent.current
    if (!node || document.activeElement === node) return
    node.focus({ preventScroll: true })
  }

  const endpointOf = (row: ObjRow) => ({ id: row.id, typeKey: row.type, name: row.name, key: row.key })
  const onLinkDragStart = (row: ObjRow, event: ReactDragEvent<HTMLDivElement>) => {
    if (rangeWait.current) {
      event.preventDefault()
      return
    }
    const ids = selectedRef.current
    const scope = readSelectionScope(view.id)
    const dragIds = scope?.allMatching && ids.includes(row.id) ? ids : (ids.includes(row.id) ? ids : [row.id])
    if (scope?.allMatching && ids.includes(row.id)) {
      const query = listQueryRef.current
      setLinkDragMatchingIdsResolver(async () => {
        try {
          const { ids: collected, complete } = await collectMatchingIds({
            loadPage: (page) => loadPage(query.q, query.filter, query.sort, '', page),
            idFromHit: (hit) => {
              const doc = documentFromSearchHit(hit)
              return doc ? String(doc.id ?? '') : ''
            },
          })
          if (!complete) throw new Error(copy.copyTableTextIncomplete)
          return collected
        } catch (reason: unknown) {
          console.error('link drag all-matching resolve failed', reason)
          throw new Error(copy.copyTableTextIncomplete)
        }
      })
    } else {
      setLinkDragMatchingIdsResolver(null)
    }
    const known = rowsForIds(dragIds).map(endpointOf)
    const objects = linkDragObjects(endpointOf(row), dragIds, known)
    beginLinkDrag(event.nativeEvent, objects, linkDragLabel(objects, defs.data))
  }
  const onLinkDragOver = (row: ObjRow, event: ReactDragEvent<HTMLDivElement>) => {
    if (!linkDragActive(event.dataTransfer.types)) return
    if (linkDragContains(row.id)) return
    const dragged = linkDragPayload()
    const decision = linkDropDecision({
      loading: defs.isLoading,
      defs: defs.data,
      anchorType: row.type,
      draggedTypes: dragged.map((item) => item.typeKey),
    })
    event.preventDefault()
    if (!decision.accept) {
      event.dataTransfer.dropEffect = 'none'
      setLinkDropId(null)
      setLinkDragHint(decision.hint)
      return
    }
    setLinkDragHint(null)
    event.dataTransfer.dropEffect = 'copy'
    setLinkDropId(row.id)
  }
  const onLinkDragLeave = (row: ObjRow) => {
    setLinkDropId((current) => (current === row.id ? null : current))
  }
  const onLinkDrop = (row: ObjRow, event: ReactDragEvent<HTMLDivElement>) => {
    if (!linkDragActive(event.dataTransfer.types)) return
    event.preventDefault()
    setLinkDropId(null)
    const dragged = linkDragPayload()
    const decision = linkDropDecision({
      loading: defs.isLoading,
      defs: defs.data,
      anchorType: row.type,
      draggedTypes: dragged.map((item) => item.typeKey),
    })
    if (!decision.accept) {
      endLinkDrag()
      return
    }
    const targets = readLinkDrag(event.dataTransfer.getData(linkDragMime)).filter((item) => item.id !== row.id)
    endLinkDrag()
    if (targets.length === 0) return
    dispatchLinkDrop({ source: endpointOf(row), targets })
  }

  const onRowClick = (index: number, event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    focusGrid()
    setActive(index)
    setSelectAllOffer(false)
    const row = rowAt(index)
    if (!row) return
    if (event.shiftKey) {
      if (anchorIndex.current < 0) anchorIndex.current = index
      applySelection(row, index, anchorIndex.current, true)
      return
    }
    if (event.metaKey || event.ctrlKey) {
      cancelPendingRange()
      publishSelectionScope(view.id, null)
      const removing = selectedRef.current.includes(row.id)
      setSelected((current) => {
        const next = current.includes(row.id) ? current.filter((id) => id !== row.id) : [...current, row.id]
        selectedRef.current = next
        return next
      })
      committedRange.current = null
      setRangeBounds(null)
      rangeBoundsRef.current = null
      if (!removing) followRowImpl.current(row, index, 'immediate')
      return
    }
    anchorIndex.current = index
    cancelPendingRange()
    commitOne(row)
    followRowImpl.current(row, index, 'immediate')
  }

  const onRowCheck = (index: number, event: { shiftKey: boolean }) => {
    focusGrid()
    setSelectAllOffer(false)
    publishSelectionScope(view.id, null)
    const row = rowAt(index)
    if (!row) return
    if (event.shiftKey) {
      setActive(index)
      if (anchorIndex.current < 0) anchorIndex.current = index
      applySelection(row, index, anchorIndex.current, true)
      return
    }
    cancelPendingRange()
    committedRange.current = null
    setSelected((current) => {
      const next = current.includes(row.id) ? current.filter((id) => id !== row.id) : [...current, row.id]
      selectedRef.current = next
      return next
    })
  }

  const onRowMenu = (index: number, x: number, y: number, column: string) => {
    setActive(index)
    if (column) activateColumn(column)
    const open = async () => {
      const bounds = rangeBoundsRef.current
      const pending = rangeWait.current
      if (bounds && index >= bounds.start && index <= bounds.end && pending) {
        const outcome = await pending
        if (!bulkSelectionReady(rangeBoundsRef.current, outcome)) return
      }
      const span = committedRange.current
      const row = rowAt(index) ?? (span ? span.rows[index - span.start] : undefined)
      if (!row) return
      const inside = Boolean(bounds && index >= bounds.start && index <= bounds.end)
      let chosen = selectedRef.current
      if (!chosen.includes(row.id) && !inside) {
        cancelPendingRange()
        commitOne(row)
        chosen = [row.id]
      } else if (inside && !chosen.includes(row.id)) {
        chosen = selectedRef.current
      }
      followRowImpl.current(row, index, 'immediate')
      const context = column ? 'cell' : 'row'
      const hiddenColumns = all
        .filter((id) => hidden.includes(id))
        .map((id) => ({ id, header: columnHeader(id) }))
      const menu = buildRowContextMenu({
        context,
        defs: defs.data,
        rowType: row.type || session.listType || '',
        language: uiLanguage,
        target: {
          objectId: row.id,
          column: column || undefined,
          columnHeader: column ? columnHeader(column) : undefined,
          hiddenColumns,
          typeKey: typeKey || row.type || session.listType || undefined,
          columnEditable: column ? isEditableColumn(column, defs.data) : false,
          manualSelectionId: activeManualSelectionId || undefined,
          viewId: view.id,
          columnPrefsOverride: hasColumnOverride,
          objects: chosen.map((id) => {
            const item = rowFromId(id)
            return item ? endpointOf(item) : { id, typeKey: row.type || '', name: '', key: '' }
          }),
        },
        selectedCount: chosen.length,
      })
      openSharedContextMenu({
        context,
        x,
        y,
        target: menu.target,
        extra: menu.items,
        extraOnly: true,
      })
    }
    void open()
  }

  const onHeaderMenu = (column: string, event: ReactMouseEvent<HTMLElement>) => {
    if (prefersNativeContextMenu(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    activateColumn(column)
    const row = active < 0 ? undefined : rowAt(active)
    const box = event.currentTarget.getBoundingClientRect()
    // A pointer right-click carries button 2; the ContextMenu key opens this event without one.
    const byPointer = event.button === 2
    openSharedContextMenu({
      context: 'table-header',
      x: byPointer ? event.clientX : box.left,
      y: byPointer ? event.clientY : box.bottom,
      target: {
        objectId: row?.id,
        column,
        columnHeader: columnHeader(column),
        typeKey: session.listType ?? undefined,
        singular: session.listType ? singularOf(defs.data, session.listType, uiLanguage) || undefined : undefined,
        viewId: view.id,
        columnPrefsOverride: hasColumnOverride,
      },
    })
  }

  // Shift+F10 or the ContextMenu key: the same menu, placed under the active cell or the focused header.
  const openMenuFromKeyboard = (target?: EventTarget | null) => {
    const focused = target instanceof Element ? target : document.activeElement
    const header = focused instanceof Element ? focused.closest('[data-testid^="col-"]') : null
    const headerColumn = header?.getAttribute('data-column') ?? ''
    if (header && headerColumn) {
      const row = active < 0 ? undefined : rowAt(active)
      const box = header.getBoundingClientRect()
      activateColumn(headerColumn)
      openSharedContextMenu({
        context: 'table-header',
        x: box.left,
        y: box.bottom,
        target: {
          objectId: row?.id,
          column: headerColumn,
          columnHeader: columnHeader(headerColumn),
          typeKey: session.listType ?? undefined,
          singular: session.listType ? singularOf(defs.data, session.listType, uiLanguage) || undefined : undefined,
          viewId: view.id,
          columnPrefsOverride: hasColumnOverride,
        },
      })
      return
    }
    const index = active < 0 ? 0 : active
    const span = committedRange.current
    const row = rowAt(index) ?? (span ? span.rows[index - span.start] : undefined)
    if (!row && !rangeWait.current) return
    const cellNode = row ? document.getElementById(objectRowId(row.id))?.querySelector(`[data-column="${cellColumn}"]`) : null
    const box = cellNode?.getBoundingClientRect()
    onRowMenu(index, box ? box.left : 0, box ? box.bottom : 0, cellColumn)
  }


  const loadedSelectionIds = () => {
    if (groupBy) return groupedRows.map((row) => row.id)
    return [...byIndex.entries()].sort((left, right) => left[0] - right[0]).map(([, row]) => row.id)
  }
  const selectAllMatching = async () => {
    const gen = selectAllGen.current + 1
    selectAllGen.current = gen
    rangeWait.current = null
    rangeBoundsRef.current = null
    setRangeBounds(null)
    const query = listQueryRef.current
    const idFromHit = (hit: unknown) => {
      const doc = documentFromSearchHit(hit)
      return doc ? String(doc.id ?? '') : ''
    }
    let ids: string[]
    try {
      ;({ ids } = await collectMatchingIds({
        loadPage: (page) => loadPage(query.q, query.filter, query.sort, '', page),
        idFromHit,
        shouldAbort: () => selectAllGen.current !== gen,
      }))
    } catch (reason: unknown) {
      if (selectAllGen.current !== gen) return
      failRangeSelection(reason)
      return
    }
    if (selectAllGen.current !== gen) return
    if (ids.length === 0) return
    publishSelectionScope(view.id, { allMatching: true, total: ids.length })
    setSelected(ids)
    setSelectAllOffer(false)
  }

  const selectionRowsForAgent = useCallback((ids: string[]) => {
    return ids.map((id) => {
      const row = rowFromId(id)
      return row
        ? { id: row.id, key: row.key, name: row.name, type: row.type, version: row.version }
        : { id, key: '', name: '', type: '', version: '' }
    })
  }, [groupBy])

  const openAskAgent = useCallback((ids: string[]) => {
    const unique = [...new Set(ids.filter(Boolean))]
    if (unique.length === 0) return
    requestAskAgent(view.id, selectionRowsForAgent(unique))
  }, [selectionRowsForAgent, view.id])

  useEffect(() => {
    ensureObjectOpenCommandRunner()
    ensureTableCopyCommandRunner()
    ensureAskAgentCommandRunner()
    const onCopy = (event: Event) => {
      const detail = (event as CustomEvent<TableCopyRequest>).detail
      if (!detail || detail.viewId !== view.id) return
      copyTableTextImpl.current(detail.ids)
    }
    window.addEventListener(REQUEST_TABLE_COPY, onCopy)
    ensureSetFieldCommandRunner()
    const onSetField = (event: Event) => {
      const detail = (event as CustomEvent<SetFieldRequest>).detail
      if (!detail || detail.viewId !== view.id) return
      if (detail.ids.length > 0) openSetField(detail.ids)
      else withSelection(openSetField)
    }
    window.addEventListener(REQUEST_SET_FIELD, onSetField)
    ensureAddToGroupCommandRunner()
    const onAddToGroup = (event: Event) => {
      const detail = (event as CustomEvent<AddToGroupRequest>).detail
      if (!detail || detail.viewId !== view.id) return
      if (detail.ids.length > 0) openAddToGroup(detail.ids)
      else withSelection(openAddToGroup)
    }
    window.addEventListener(REQUEST_ADD_TO_GROUP, onAddToGroup)
    const onObjectOpen = (event: Event) => {
      const detail = (event as CustomEvent<ObjectTableOpenRequest>).detail
      if (!detail?.objectId) return
      const id = detail.objectId
      const forThisView = detail.viewId ? detail.viewId === view.id : false
      if (detail.viewId && !forThisView) return
      const index = locateRef.current(id)
      if (!forThisView && index < 0) return
      if (index >= 0) {
        const row = rowAt(index)
        if (row) {
          anchorIndex.current = index
          setActive(index)
          setSelectAllOffer(false)
          cancelPendingRange()
          commitOne(row)
          session.setObjectId(id)
          return
        }
      }
      if (!forThisView) return
      setSelectAllOffer(false)
      cancelPendingRange()
      publishSelectionScope(view.id, null)
      selectedRef.current = [id]
      committedRange.current = null
      setSelected([id])
      session.setObjectId(id)
    }
    window.addEventListener(REQUEST_OBJECT_TABLE_OPEN, onObjectOpen)
    const stops = [
      registerCommandRunner('object:right', () => {
        dispatchUi('ui.place', { title: 'Detail', zone: 'right' })
      }),
      registerCommandRunner('object:history', () => {
        dispatchUi('ui.open_view', { title: 'History' })
      }),
      registerCommandRunner('object:move-group', (target) => {
        if (target.objectId) setMoving(String(target.objectId))
      }),
      registerCommandRunner('table:select', () => {
        void selectAllMatching()
      }),
      registerCommandRunner('table:filter-by', () => setPicker('filter')),
      registerCommandRunner('table:export-columns', () => setPicker('export')),
      registerCommandRunner('table:export', () => { exportVisible() }),
      registerCommandRunner('fields:select', () => {
        window.dispatchEvent(new CustomEvent('braian-fields-palette', { detail: {} }))
      }),
      registerCommandRunner('fields:edit', (target) => {
        const columnId = target?.column ?? ''
        window.dispatchEvent(new CustomEvent('braian-fields-palette', { detail: { editColumnId: columnId || null } }))
      }),
      registerCommandRunner('object:new', () => {
        if (document.querySelector('[data-testid="command-palette"], [data-testid="fields-mode"]')) return
        setCreateOpen(true)
      }),
      registerCommandRunner('link:selected', (target) => {
        const objects = Array.isArray(target.objects) ? target.objects.filter((item) => item && typeof item === 'object' && 'id' in item && 'typeKey' in item) : []
        if (objects.length < 2) return
        window.dispatchEvent(new CustomEvent('braian-link-pick', { detail: { objects } }))
      }),
    ]
    return () => {
      window.removeEventListener(REQUEST_TABLE_COPY, onCopy)
      window.removeEventListener(REQUEST_SET_FIELD, onSetField)
      window.removeEventListener(REQUEST_ADD_TO_GROUP, onAddToGroup)
      window.removeEventListener(REQUEST_OBJECT_TABLE_OPEN, onObjectOpen)
      stops.forEach((stop) => stop())
    }
  })


  useEffect(() => {
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; target?: { objectId?: string } }>).detail
      if (!detail?.id?.startsWith('link:add:')) return
      const [linkType, direction] = detail.id.slice('link:add:'.length).split(':')
      if (detail.target?.objectId) session.setObjectId(String(detail.target.objectId))
      window.dispatchEvent(new CustomEvent('braian-add-link', { detail: { linkType, direction } }))
    }
    window.addEventListener('braian:command', onCommand)
    return () => window.removeEventListener('braian:command', onCommand)
  }, [session])

  const onTableKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // While a cell editor is open, leave every key to the input (caret / selection / typing).
    if (isEditingCell(event, editingCell)) return
    if (document.querySelector('[data-testid="command-palette"]')) return
    if (event.key === 'Delete' && !event.ctrlKey && !event.altKey && !event.metaKey && (selectedRef.current.length > 0 || rangeWait.current)) {
      event.preventDefault()
      withSelection((ids) => {
        if (ids.length > 0) requestDeleteObjects(ids)
      })
      return
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a') {
      const ids = loadedSelectionIds()
      if (ids.length === 0) return
      event.preventDefault()
      cancelPendingRange()
      publishSelectionScope(view.id, null)
      selectedRef.current = ids
      committedRange.current = null
      setSelected(ids)
      setSelectAllOffer(true)
      return
    }
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (event.key === 'F2') {
      event.preventDefault()
      const row = rowAt(active)
      if (row) beginCellEdit(row, cellColumn)
      return
    }
    if (event.key.length === 1 && event.key !== ' ') {
      const row = rowAt(active)
      if (row && isEditableColumn(cellColumn, defs.data)) {
        event.preventDefault()
        beginCellEdit(row, cellColumn, event.key)
      }
      return
    }
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      event.preventDefault()
      openMenuFromKeyboard(event.target)
      return
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const at = shown.indexOf(cellColumn)
      const next = shown[Math.max(0, Math.min(shown.length - 1, at + (event.key === 'ArrowRight' ? 1 : -1)))]
      if (next && next !== cellColumn) {
        flushSync(() => activateColumn(next))
        scrollObjectTableActiveColumn(parent.current)
      }
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(event.key)) return
    if (event.key === 'Escape') {
      if (selectionCount > 0 || selected.length > 0) {
        event.preventDefault()
        clearPaintedSelection({ dropObject: true })
      }
      return
    }
    event.preventDefault()
    if (event.key === 'Enter' || event.key === ' ') {
      const row = rowAt(active)
      if (!row) return
      if (selectionCount > 1 || rangeWait.current) {
        applySelection(row, active, active, false)
        return
      }
      if (event.key === 'Enter') {
        if (isEditableColumn(cellColumn)) beginCellEdit(row, cellColumn)
        return
      }
      applySelection(row, active, active, false)
      return
    }
    const next = event.key === 'ArrowDown'
      ? active + 1
      : event.key === 'ArrowUp'
        ? active - 1
        : event.key === 'PageDown'
          ? active + 10
          : event.key === 'PageUp'
            ? active - 10
            : event.key === 'Home'
              ? 0
              : listCount - 1
    if (event.key === 'Home') activeScrollDir.current = 'up'
    else if (event.key === 'End') activeScrollDir.current = 'down'
    moveActive(next, event.shiftKey)
  }

  const pendingSuggestions = usePendingSuggestionCounts()
  const suggestionCounts = pendingSuggestions.data ?? new Map<string, number>()
  /** Columns that Typesense hits do not carry (hops, units, searchable-only / language text). */
  const columnNeedsPathValues = (id: string) => {
    if (isHopPath(id)) return true
    const { path, qualifiers } = parseColumnId(id)
    if (qualifiers.some((q) => q.kind === 'unit' || q.kind === 'cardinality')) return true
    if (path.includes('@')) return true
    const key = (path.split('.')[0] ?? path).split('@')[0] ?? path
    if (key === 'number' || key === 'name' || key === 'key' || key === 'type' || key === 'version' || key === 'status') {
      return false
    }
    const attr = attributeByKey(defs.data, key)
    if (!attr) return false
    if (attr.language_dependent) return true
    const index = attr.index as { filterable?: boolean; sortable?: boolean } | undefined
    // Searchable-only fields live in search_{lang}, not a_<id> — grid must use pathValues.
    if (index && !index.filterable && !index.sortable) return true
    return false
  }
  const pathValueColumns = shown.filter(columnNeedsPathValues)
  // When Status/Type grouping is on, rows live in groupedRows — byIndex stays empty.
  const pageRowIds = (groupBy ? groupedRows : Array.from(byIndex.values())).map((row) => row.id)
  const pathValues = useQuery({
    queryKey: ['path-values', catalogKey, typeKey, pathValueColumns, pageRowIds],
    queryFn: () => inCatalog(catalogKey, () => fetchPathValues({ ids: pageRowIds, paths: pathValueColumns, typeKey })),
    enabled: catalogReady && pathValueColumns.length > 0 && pageRowIds.length > 0 && Boolean(typeKey),
    // Keep the last page of hop/localized cells while a live refresh refetches,
    // so Description and Version can swap together instead of flashing '—'.
    placeholderData: (previous) => previous,
  })
  const pathValuesPending =
    pathValueColumns.length > 0 &&
    !pathValues.data &&
    (pathValues.isPending || pathValues.isFetching)
  const objectsFetching = probe.isFetching || windows.some((result) => result.isFetching)
  const pathBusy = pathValueColumns.length > 0 && pathValues.isFetching
  // Hold Typesense hits and pathValues until both refreshes settle so a live
  // edit does not paint Description a frame before Version (or the reverse).
  const tableBusy = shouldHoldTablePaint({
    hasPaintedData: Boolean(pathValues.data) || byIndex.size > 0,
    objectsFetching,
    pathBusy,
  })
  const stableTableRef = useRef<{
    pathValues: typeof pathValues.data
    byIndex: Map<number, ObjRow>
    groupedRows: ObjRow[]
  } | null>(null)
  const held = stableTableRef.current
  const liveRowCount = byIndex.size + groupedRows.length
  const heldRowCount = held ? held.byIndex.size + held.groupedRows.length : 0
  if (
    shouldRefreshTableSnapshot({
      tableBusy,
      hasSnapshot: held != null,
      heldRowCount,
      liveRowCount,
    })
  ) {
    stableTableRef.current = {
      pathValues: pathValues.data,
      byIndex: new Map(byIndex),
      groupedRows: [...groupedRows],
    }
  }
  const painted = stableTableRef.current ?? {
    pathValues: pathValues.data,
    byIndex,
    groupedRows,
  }
  const paintPathValues = tableBusy ? painted.pathValues : pathValues.data
  const rowAtPainted = (index: number) =>
    groupBy ? painted.groupedRows[index] : painted.byIndex.get(index)
  const previewPathValuesRef = useRef(paintPathValues?.values)
  previewPathValuesRef.current = paintPathValues?.values
  followRowImpl.current = (row, index, fetch) => {
    const previousId = session.objectId
    seedObjectListPreview(
      queryClient,
      buildListPreviewFromRow(row, defs.data, session.language, previewPathValuesRef.current?.[row.id]),
    )
    session.setObjectId(row.id)
    if (fetch === 'immediate') {
      // A click or Enter/Space is its own history step.
      clearObjectNavReplace()
    } else if (row.id !== previousId) {
      if (navBurstOrigin.current === undefined) navBurstOrigin.current = previousId
      // A → B → A inside one debounce never writes a URL, so the mark must not linger.
      if (navBurstOrigin.current != null && row.id === navBurstOrigin.current) clearObjectNavReplace()
      else markObjectNavReplace(row.id)
    }
    const runFetches = () => {
      navBurstOrigin.current = undefined
      const ids: string[] = []
      for (let cursor = index - OBJECT_PREFETCH_RADIUS; cursor <= index + OBJECT_PREFETCH_RADIUS; cursor += 1) {
        const item = rowAt(cursor)
        if (item) ids.push(item.id)
      }
      prefetchObjectDetails(queryClient, ids)
    }
    if (fetch === 'immediate') {
      commitImmediateTableNavLand(objectNavTimer, row.id, runFetches)
      return
    }
    scheduleDebouncedTableNavLand(objectNavTimer, OBJECT_NAV_DEBOUNCE_MS, row.id, runFetches)
  }
  useEffect(() => () => {
    if (objectNavTimer.current) clearTimeout(objectNavTimer.current)
  }, [])
  // PageDown/End can land on an index before its page is in memory.
  useEffect(() => {
    const index = pendingFollowIndex.current
    if (index == null || index < 0) return
    const row = rowAt(index)
    if (!row) return
    pendingFollowIndex.current = null
    if (pendingFollowKeepsRange.current) {
      followRowImpl.current(row, index, 'debounced')
      return
    }
    anchorIndex.current = index
    cancelPendingRange()
    commitOne(row)
    followRowImpl.current(row, index, 'debounced')
  }, [knownStamp, groupedRows.length, found])
  const cellDisplayText = (row: ObjRow, id: string) => {
    const apiPath = parseColumnId(id).path
    if (columnNeedsPathValues(id)) {
      const values = cellPathValues(paintPathValues?.values?.[row.id], id)
      return summarizePathValues(values).text
    }
    return readPathFromDoc(row.doc, defs.data, apiPath)
  }
  copyTableTextImpl.current = (ids, options) => {
    const write = async (chosen: string[], confirmed = false) => {
      if (chosen.length === 0) return
      if (tableCopyNeedsConfirm(chosen.length) && !confirmed) {
        setCopyTableConfirm({ count: chosen.length, ids })
        return
      }
      const query = listQueryRef.current
      let rows: ObjRow[]
      try {
        rows = await resolveTableCopyRows({
          chosen,
          known: rowsForIds(chosen),
          perPage: pageSize,
          loadPage: (page) => loadPage(query.q, query.filter, query.sort, '', page),
          mapHit: (hit) => {
            const doc = documentFromSearchHit(hit)
            if (!doc) return null
            return toRow(doc as Json, defsRef.current)
          },
        })
      } catch (reason: unknown) {
        console.error('table copy rows resolve failed', reason)
        writeSettled(copy.copyTableTextIncomplete)
        return
      }
      let pathData = pathValues.data as PathValuesResponse | undefined
      if (pathValueColumns.length > 0 && typeKey) {
        const missing = chosen.filter((id) => !pathData?.values?.[id])
        if (missing.length > 0) {
          try {
            const extra = await inCatalog(catalogKey, () => fetchPathValues({
              ids: missing,
              paths: pathValueColumns,
              typeKey,
            })) as PathValuesResponse
            pathData = {
              values: { ...pathData?.values, ...extra.values },
              entries: { ...pathData?.entries, ...extra.entries },
            }
          } catch {
            // Cells that live on the search document still copy.
          }
        }
      }
      const text = buildTableCopyTsv({
        columns: shown,
        headers: shown.map((id) => columnHeader(id)),
        rowsInOrder: rows,
        selectedIds: chosen,
        defs: defs.data,
        pathValues: pathData,
        language: uiLanguage,
      })
      void copyText(text)
    }
    const resolveChosen = async (chosen: string[]) => {
      const scope = readSelectionScope(view.id)
      if (!scope?.allMatching || chosen.length === 0) return chosen
      const query = listQueryRef.current
      try {
        const { ids: collected, complete } = await collectMatchingIds({
          loadPage: (page) => loadPage(query.q, query.filter, query.sort, '', page),
          idFromHit: (hit) => {
            const doc = documentFromSearchHit(hit)
            return doc ? String(doc.id ?? '') : ''
          },
        })
        if (complete && collected.length > 0) return collected
      } catch (reason: unknown) {
        console.error('table copy all-matching resolve failed', reason)
      }
      return chosen
    }
    if (ids && ids.length > 0) {
      void resolveChosen(ids).then((chosen) => write(chosen, options?.confirmed === true))
      return
    }
    withSelection((chosen) => {
      void resolveChosen(chosen).then((resolved) => write(resolved, options?.confirmed === true))
    })
  }

  const saveStagedCell = (row: ObjRow, columnId: string, language?: string, attribute?: string) => {
    const key = `${row.id}:${columnId}`
    setCellUi((current) => ({ ...current, [key]: { state: 'saving', message: '' } }))
    const principal = me.data?.kind === 'agent' ? 'agent' : 'human'
    const fileAsProposal = Boolean(viewingAgentRunId()) || principal === 'agent'
    const plan = draftSavePlan({
      objectIds: [row.id],
      serverVersions: { [row.id]: Number(row.version ?? 0) },
      principal,
      fileAsProposal,
      roleCanWrite: me.data ? roleCanWrite(me.data.role) : true,
      meta: { [row.id]: { key: row.key, type: row.type } },
      scope: [row.id],
      surface: 'table',
    })
    void runDraftSave(plan, queryClient, viewingAgentRunId() ?? '', { dropOnConflict: true }).then(async (reason) => {
      if (isDraftSaveInFlight(reason)) {
        // A save was already running. The newer cell stays staged; write it when the lane frees.
        void whenDraftSaveIdle().then(() => {
          if (objectDraftCells(row.id, 'table').some((cell) => cell.columnId === columnId)) {
            saveStagedCell(row, columnId, language, attribute)
          }
        })
        return
      }
      if (!reason) {
        setCellUi((current) => ({ ...current, [key]: { state: 'saved', message: '' } }))
        session.push(`${copy.saved} ${row.name || row.key}`)
        return
      }
      const pending = objectDraftCells(row.id, 'table').some((cell) => cell.columnId === columnId)
      if (!pending) {
        try {
          await reloadConflictedCell(queryClient, {
            objectId: row.id,
            attribute: attribute ?? columnBaseKey(columnId),
            columnId,
            language,
          })
        } catch {
          void queryClient.invalidateQueries({ queryKey: ['objects'] })
          void queryClient.invalidateQueries({ queryKey: ['object', row.id] })
          void queryClient.invalidateQueries({ queryKey: ['path-values'] })
        }
      }
      setCellUi((current) => ({ ...current, [key]: { state: 'error', message: reason } }))
    })
  }

  const commitCellEdit = (row: ObjRow, columnId: string, nextText: string) => {
    const measureCtx = inlineMeasureEditContext(columnId, row.doc, defs.data)
    const measureDraft = editingMeasureRef.current ?? editingMeasureDraft
    if (measureCtx && measureDraft) {
      const result = commitMeasureEdit(measureCtx, measureDraft)
      if (!result.ok) {
        setEditingMeasureError(result.reason)
        skipBlurCommitRef.current = true
        return
      }
      // Prevent the input's blur (fired on unmount after Enter) from double-PATCHing.
      skipBlurCommitRef.current = true
      setEditingCell(null)
      setEditingMeasureDraft(null)
      editingMeasureRef.current = null
      setEditingMeasureError(null)
      const original = editingOriginalRef.current
      if (result.unchanged) return
      const attrKey = columnBaseKey(columnId)
      stageObjectCell({
        objectId: row.id,
        attribute: attrKey,
        columnId,
        baseVersion: editBaseVersion(row.id, Number(row.version ?? 0)),
        originalText: original,
        proposedText: result.proposedText,
        value: result.stored,
        surface: 'table',
      })
      saveStagedCell(row, columnId, undefined, attrKey)
      return
    }
    // Prevent the input's blur (fired on unmount after Enter) from double-PATCHing.
    skipBlurCommitRef.current = true
    setEditingCell(null)
    setEditingMeasureDraft(null)
    editingMeasureRef.current = null
    setEditingMeasureError(null)
    const original = editingOriginalRef.current
    const legacyMeasureCtx = measureEditContext(columnId, row.doc, defs.data)
    const shouldPatch = legacyMeasureCtx
      ? measureEditShouldPatch(legacyMeasureCtx, nextText)
      : cellEditShouldPatch(original, nextText)
    if (!shouldPatch) return
    const path = parseColumnId(columnId).path
    const langMatch = path.includes('@') ? path.split('@') : null
    const attrKey = (langMatch ? langMatch[0]! : path).split('.')[0] ?? path
    const language = langMatch?.[1]
    const attr = attributeByKey(defs.data, attrKey)
    const languageDependent = Boolean(attr?.language_dependent)
    const cellLanguage = language ?? (languageDependent ? uiLanguage : undefined)
    let value: unknown
    let proposedText = nextText
    let bodyValues: Json
    if (legacyMeasureCtx) {
      const stored = measureEditStoredValue(legacyMeasureCtx, nextText)
      if (!stored) return
      value = stored
      proposedText = measureEditProposedText(legacyMeasureCtx, nextText)
      bodyValues = { [attrKey]: stored }
    } else {
      bodyValues = cellEditValuesBody({
        attrKey,
        nextText,
        columnLanguage: cellLanguage,
        languageDependent,
        uiLanguage,
      })
      const fragment = bodyValues[attrKey]
      value = cellLanguage && fragment && typeof fragment === 'object'
        ? (fragment as Json)[cellLanguage]
        : fragment
      const kind = columnValueKind(columnId, defs.data)
      if (kind === 'boolean') value = nextText === 'true'
      if (kind === 'date' || kind === 'object_ref') value = nextText
    }
    // Closing the cell writes it. A person's edit is a direct save; an agent's is a proposal.
    stageObjectCell({
      objectId: row.id,
      attribute: attrKey,
      columnId,
      language: cellLanguage,
      baseVersion: editBaseVersion(row.id, Number(row.version ?? 0)),
      originalText: original,
      proposedText,
      value,
      surface: 'table',
    })
    saveStagedCell(row, columnId, cellLanguage, attrKey)
  }

  const cancelCellEdit = () => {
    skipBlurCommitRef.current = true
    setEditingCell(null)
    setEditingDraft('')
    setEditingMeasureDraft(null)
    editingMeasureRef.current = null
    setEditingMeasureError(null)
  }
  const endCellEdit = () => {
    cancelCellEdit()
    focusGrid()
  }

  const syncMeasureDraft = (draft: MeasureEditDraft) => {
    editingMeasureRef.current = draft
    setEditingMeasureDraft(draft)
    setEditingMeasureError(null)
  }

  /** Open the inline editor from row / path-values data — never from a loading placeholder. */
  const beginCellEdit = (row: ObjRow, column: string, typed?: string) => {
    if (!isEditableColumn(column, defs.data)) return
    const typedText = (seed: string) => {
      if (typed == null) return seed
      const kind = columnValueKind(column, defs.data)
      if (kind === 'boolean' || kind === 'date' || kind === 'value_list' || kind === 'lifecycle' || kind === 'object_ref') return seed
      if (valueListKeyForColumn(column, defs.data)) return seed
      if (inlineMeasureEditContext(column, row.doc, defs.data)) return seed
      return typed
    }
    // Reopen from the draft that is on screen, not from a read that has not
    // caught up with it. Held committed values win the same way.
    const attribute = columnBaseKey(column)
    const path = parseColumnId(column).path
    const explicit = path.includes('@') ? path.split('@')[1] : undefined
    const dependent = Boolean(attributeByKey(defs.data, attribute)?.language_dependent)
    const language = explicit ?? (dependent ? uiLanguage : undefined)
    const seed = draftEditorSeed({
      objectId: row.id,
      columnId: column,
      attribute,
      language,
      serverText: cellDisplayText(row, column),
      serverVersion: Number(row.version ?? 0),
    })
    if (seed) {
      editingOriginalRef.current = seed.originalText
      skipBlurCommitRef.current = false
      setEditingDraft(columnValueKind(column, defs.data) === 'boolean' ? booleanEditSeed(typedText(seed.text)) : typedText(seed.text))
      setEditingCell({ rowId: row.id, columnId: column })
      return
    }
    const listKey = valueListKeyForColumn(column, defs.data)
    if (listKey) {
      const current = columnBaseKey(column) === 'status'
        ? row.status
        : readIndexed(row.doc, defs.data, columnBaseKey(column))
      editingOriginalRef.current = current
      skipBlurCommitRef.current = false
      setEditingDraft(current)
      setEditingCell({ rowId: row.id, columnId: column })
      return
    }
    const needs = columnNeedsPathValues(column)
    // Prefer the live query/cache over paint-hold so edit seed matches server data.
    const source = needs ? pathValues.data : undefined
    const rowMap = source?.values?.[row.id]
    // Row present in the batch ⇒ cell is loaded (missing path key = empty, not pending).
    const pathValuesForCell = needs
      ? (rowMap ? (cellPathValues(rowMap, column) ?? []) : undefined)
      : undefined
    const initial = resolveCellEditInitial({
      needsPathValues: needs,
      pathValuesPending,
      pathValuesHasData: Boolean(pathValues.data),
      pathValuesForCell,
      fallbackText: cellDisplayText(row, column),
      formatPathValues: (values) => summarizePathValues(values).text,
    })
    if (!initial.ok) return
    const measureCtx = inlineMeasureEditContext(column, row.doc, defs.data)
    if (measureCtx) {
      editingOriginalRef.current = initial.text
      skipBlurCommitRef.current = false
      setEditingDraft('')
      syncMeasureDraft(measureEditInitialDraft(measureCtx))
      setEditingCell({ rowId: row.id, columnId: column })
      return
    }
    editingOriginalRef.current = initial.text
    skipBlurCommitRef.current = false
    const opened = typedText(initial.text)
    setEditingDraft(columnValueKind(column, defs.data) === 'boolean' ? booleanEditSeed(opened) : opened)
    setEditingMeasureDraft(null)
    editingMeasureRef.current = null
    setEditingCell({ rowId: row.id, columnId: column })
  }

  const paintColumn = (row: ObjRow, id: string, serverText: string) => {
    void drafts
    const attribute = columnBaseKey(id)
    const path = parseColumnId(id).path
    const explicit = path.includes('@') ? path.split('@')[1] : undefined
    const dependent = Boolean(attributeByKey(defs.data, attribute)?.language_dependent)
    const language = explicit ?? (dependent ? uiLanguage : undefined)
    const local = paintObjectCell({
      objectId: row.id,
      columnId: id,
      attribute,
      language,
      serverText,
      serverVersion: Number(row.version ?? 0),
    })
    if (local.drafted || local.held) return local
    const proposal = (openProposals.byObject.get(row.id) ?? []).find(
      (item) => item.attribute === attribute && (item.language ?? '') === (language ?? ''),
    )
    if (!proposal || proposal.stale) return local
    return {
      text: proposal.proposedText,
      drafted: true,
      held: false,
      originalText: proposal.originalKnown ? proposal.originalText : undefined,
    }
  }
  const draftText = (row: ObjRow, id: string, serverText: string) => {
    const painted = paintColumn(row, id, serverText)
    if (!painted.drafted && !painted.held) return null
    return <CellDiff original={painted.originalText} proposed={painted.text} />
  }

  const cell = (row: ObjRow, id: string) => {
    if (editingCell && editingCell.rowId === row.id && editingCell.columnId === id) {
      const measureCtx = inlineMeasureEditContext(id, row.doc, defs.data)
      const measureDraft = editingMeasureDraft ?? editingMeasureRef.current
      if (measureCtx && measureDraft) {
        return (
          <MeasureCellEditor
            columnId={id}
            valueText={measureDraft.valueText}
            unit={measureDraft.unit}
            unitLocked={measureCtx.unitLocked}
            unitOptions={measureCtx.unitOptions}
            invalid={editingMeasureError != null}
            onValueTextChange={(valueText) =>
              syncMeasureDraft({ ...(editingMeasureRef.current ?? measureDraft), valueText })
            }
            onUnitChange={(unit) => {
              skipBlurCommitRef.current = true
              syncMeasureDraft({ ...(editingMeasureRef.current ?? measureDraft), unit })
            }}
            onUnitSelectorOpen={() => {
              skipBlurCommitRef.current = true
            }}
            onValueBlur={() => {
              if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false
                return
              }
              commitCellEdit(row, id, '')
            }}
            onCommit={() => commitCellEdit(row, id, '')}
            onCancel={endCellEdit}
          />
        )
      }
      const listKey = valueListKeyForColumn(id, defs.data)
      if (listKey) {
        const lists = (defs.data?.value_lists as Json[] | undefined) ?? []
        const options = optionsFor(lists, listKey)
        return (
          <div
            className="cell-editor"
            data-testid={`cell-editor-${id}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <Select
              value={editingDraft || undefined}
              defaultOpen
              onValueChange={(code) => {
                setEditingDraft(code)
                commitCellEdit(row, id, code)
              }}
              onOpenChange={(open) => {
                if (open) return
                window.setTimeout(() => {
                  // onValueChange clears editingCell first; otherwise Esc / click-away cancels.
                  if (skipBlurCommitRef.current) {
                    skipBlurCommitRef.current = false
                    return
                  }
                  endCellEdit()
                }, 0)
              }}
            >
              <SelectTrigger
                className="cell-editor-trigger"
                data-testid={`cell-editor-${id}-trigger`}
                aria-label={listKey}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.code} value={option.code}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )
      }
      const kind = columnValueKind(id, defs.data)
      if (kind === 'boolean') {
        return (
          <input
            data-testid={`cell-editor-${id}`}
            className="cell-editor"
            type="checkbox"
            autoFocus
            checked={editingDraft === 'true'}
            onChange={(event) => {
              const next = event.target.checked ? 'true' : 'false'
              setEditingDraft(next)
              commitCellEdit(row, id, next)
            }}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Escape') {
                event.preventDefault()
                endCellEdit()
              }
            }}
            onClick={(event) => event.stopPropagation()}
          />
        )
      }
      if (kind === 'date') {
        return (
          <input
            data-testid={`cell-editor-${id}`}
            className="cell-editor"
            type="date"
            autoFocus
            value={editingDraft}
            onChange={(event) => setEditingDraft(event.target.value)}
            onBlur={() => {
              if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false
                return
              }
              commitCellEdit(row, id, editingDraft)
            }}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Enter') {
                event.preventDefault()
                commitCellEdit(row, id, editingDraft)
                focusGrid()
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                endCellEdit()
              }
            }}
            onClick={(event) => event.stopPropagation()}
          />
        )
      }
      if (kind === 'object_ref') {
        return (
          <div className="cell-editor" data-testid={`cell-editor-${id}`} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            <ObjectRefField
              value={editingDraft}
              onChange={(next) => {
                const idValue = typeof next === 'string' ? next : ''
                setEditingDraft(idValue)
                commitCellEdit(row, id, idValue)
              }}
            />
          </div>
        )
      }
      return (
        <input
          data-testid={`cell-editor-${id}`}
          className="cell-editor"
          autoFocus
          value={editingDraft}
          onChange={(event) => setEditingDraft(event.target.value)}
          onBlur={() => {
            if (skipBlurCommitRef.current) {
              skipBlurCommitRef.current = false
              return
            }
            commitCellEdit(row, id, editingDraft)
          }}
          onKeyDown={(event) => {
            // Never let grid / shell shortcuts see keys while the caret is in the editor.
            // Enter / Escape / Tab are handled here (or by the browser for Tab).
            event.stopPropagation()
            // PageUp/PageDown would otherwise scroll the virtualized grid and detach the editor.
            if (event.key === 'PageUp' || event.key === 'PageDown') {
              event.preventDefault()
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              commitCellEdit(row, id, editingDraft)
              focusGrid()
            }
            if (event.key === 'Tab') {
              event.preventDefault()
              const dir = event.shiftKey ? -1 : 1
              flushSync(() => {
                commitCellEdit(row, id, editingDraft)
              })
              const at = shown.indexOf(id)
              let nextIndex = at + dir
              let next = shown[nextIndex]
              while (next && !isEditableColumn(next, defs.data)) {
                nextIndex += dir
                next = shown[nextIndex]
              }
              if (next) {
                activateColumn(next)
                beginCellEdit(row, next)
              } else {
                focusGrid()
              }
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              endCellEdit()
            }
          }}
          onClick={(event) => event.stopPropagation()}
        />
      )
    }
    if (id === 'key' || id === 'number') return row.key
    if (id === 'name') {
      const count = suggestionCounts.get(row.id) ?? 0
      const drafted = draftText(row, id, row.name)
      return (
        <span>
          {drafted ?? <span className="cell-name">{row.name}</span>}
          {count > 0 ? (
            <span className="suggestion-count" data-testid="suggestion-count" aria-hidden="true">{formatCount(count)} {copy.suggested}</span>
          ) : null}
        </span>
      )
    }
    if (id === 'type') return <MetaChip>{typeLabel(defs.data, row.type, uiLanguage)}</MetaChip>
    if (id === 'status') {
      const drafted = draftText(row, id, row.status)
      if (drafted) return drafted
      const label = optionLabel(defs.data, 'status', row.status, uiLanguage).trim()
      return (
        <MetaChip tone={label ? statusTone(row.status) : 'neutral'}>
          {label || EMPTY_CELL}
        </MetaChip>
      )
    }
    if (id === 'version') return <MetaChip>{row.version}</MetaChip>
    if (columnNeedsPathValues(id)) {
      const drafted = draftText(row, id, cellDisplayText(row, id))
      if (drafted) return drafted
      const values = cellPathValues(paintPathValues?.values?.[row.id], id)
      const summary = summarizePathValues(values)
      const testId = isHopPath(id) ? `hop-cell-${id}` : `path-cell-${id}`
      const entries = cellPathValues(paintPathValues?.entries?.[row.id], id)
      if (summary.text && entries?.some((e: { raw?: boolean }) => e.raw)) {
        return (
          <span data-testid={testId} title={`${summary.title} (unit not converted)`}>
            {summary.text}<span className="muted"> ·</span>
          </span>
        )
      }
      if (!summary.text) {
        if (pathValuesPending) {
          return (
            <span
              className="cell-loading"
              data-testid={testId}
              data-loading="true"
              aria-busy="true"
              aria-label={copy.loading}
            >
              …
            </span>
          )
        }
        return (
          <span className="muted" data-testid={testId}>
            {EMPTY_CELL}
          </span>
        )
      }
      return (
        <span data-testid={testId} title={summary.title}>
          {summary.text}
        </span>
      )
    }
    const server = readPathFromDoc(row.doc, defs.data, parseColumnId(id).path)
    return draftText(row, id, server) ?? server
  }
  const isUnitSibling = isUnitDisplaySibling
  const showField = (path: string) => {
    // Completing a Fields qualify/specific path must never hide — only ensure visible + last.
    // Drop unit-siblings (e.g. First@g when showing First@kg) so one logical hop column remains.
    // orderBase: never mutate from [] when display fell back to builtins (prefs error).
    setOrder((current) => [...orderBase(current).filter((id) => !isUnitSibling(id, path)), path])
    setHidden((current) => current.filter((id) => !isUnitSibling(id, path)))
  }
  const toggleField = (path: string) => {
    const base = orderBase(order)
    const shownNow = base.includes(path) && !hidden.includes(path)
    if (shownNow) {
      setHidden((current) => [...new Set([...current, path])])
      return
    }
    // Re-showing a hidden column (or adding fresh) always appends last — never revive at the old index.
    showField(path)
  }
  const moveField = (path: string, delta: number) => {
    setOrder((current) => {
      const base = orderBase(current)
      const next = base.includes(path) ? [...base] : [...base, path]
      const at = next.indexOf(path)
      const to = Math.min(next.length - 1, Math.max(0, at + delta))
      if (at === to) return next
      next.splice(at, 1)
      next.splice(to, 0, path)
      return next
    })
  }

  
  const catalog = useMemo(
    () => withSystemViewFields(fieldCatalogForType(defs.data ?? {}, typeKey), systemColumns),
    [defs.data, typeKey, systemColumns],
  )
  const viewColumns: ViewColumn[] = useMemo(() => {
    const cols: ViewColumn[] = []
    for (const id of shown) {
      const { path, qualifiers } = parseColumnId(id)
      // Rebuild from catalog when possible, keeping a measured value/unit part.
      const fieldPath = fieldPathForPath(path, catalog)
      const col = makeViewColumn(fieldPath, qualifiers, catalog)
      if (col) {
        // Keep the prefs/order id so Edit field → replace matches setOrder entries.
        cols.push({ ...col, id, path, qualifiers: qualifiers.length > 0 ? qualifiers : col.qualifiers })
      } else {
        cols.push({
          id,
          path,
          fieldPath,
          pathNames: fieldPath,
          qualifiers,
          leaf: {
            id: fieldPath[fieldPath.length - 1] ?? path,
            name: fieldPath[fieldPath.length - 1] ?? path,
            typeLabel: 'text',
            shape: 'text',
          },
          viaManyLink: path.includes('>'),
        })
      }
    }
    return cols
  }, [shown, catalog])

  useEffect(() => {
    publishFieldsHost({
      typeKey,
      fields: catalog,
      columns: viewColumns,
      onToggleColumn: (column) => {
        toggleField(column.id)
      },
      onShowColumn: (column) => {
        showField(column.id)
      },
      onReplaceColumn: (previousId, next) => {
        setOrder((current) => {
          const base = orderBase(current)
          const prevAt = base.indexOf(previousId)
          // Exact or unit-sibling of next already present: drop the edited one and
          // upgrade the sibling slot to next.id (e.g. First@g → First@kg).
          const siblingAt = base.findIndex((id) => id !== previousId && isUnitSibling(id, next.id))
          if (siblingAt >= 0 && previousId !== next.id) {
            const withoutPrev = base.filter((id) => id !== previousId)
            const at = withoutPrev.findIndex((id) => isUnitSibling(id, next.id))
            if (at < 0) return withoutPrev
            const copy = [...withoutPrev]
            copy[at] = next.id
            return copy.filter((id, index) => id !== next.id || index === at)
          }
          if (prevAt >= 0) {
            const copy = [...base]
            copy[prevAt] = next.id
            // Drop other unit-siblings of next; keep the replaced slot.
            return copy.filter((id, index) => index === prevAt || !isUnitSibling(id, next.id))
          }
          return [...base.filter((id) => !isUnitSibling(id, next.id)), next.id]
        })
        setHidden((current) => current.filter((id) => id !== previousId && !isUnitSibling(id, next.id)))
      },
      peerOptionsForField: (leafId, query) => {
        const needle = query.trim().toLowerCase()
        const options: PeerPickOption[] = []
        const seen = new Set<string>()
        const visibleRows = groupBy ? groupedRows : Array.from(byIndex.values())
        // Prefer articles already linked to rows in the current view.
        for (const row of visibleRows) {
          const byPath = pathValues.data?.entries?.[row.id] ?? {}
          for (const [pathKey, list] of Object.entries(byPath)) {
            if (!pathKey.includes(leafId) && !parseColumnId(pathKey).path.includes(leafId)) continue
            for (const entry of list as Array<{ text?: string; peer_id?: string }>) {
              const peerId = entry.peer_id
              if (!peerId || seen.has(peerId)) continue
              const label = entry.text || peerId
              if (needle && !`${label} ${peerId}`.toLowerCase().includes(needle)) continue
              seen.add(peerId)
              options.push({
                id: peerId,
                label,
                subtitle: row.name || row.key,
                pickValue: peerId,
                shortLabel: label,
              })
            }
          }
        }
        return options
      },
      searchPeersForField: async (_leafId, query) => searchPeerArticles(query, defs.data),
    })
    return () => publishFieldsHost(null)
  }, [typeKey, catalog, viewColumns, byIndex, groupedRows, groupBy, pathValues.data, defs.data])

  const columnSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  )
  const onColumnDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const from = String(active.id)
    const to = String(over.id)
    setOrder((current) => {
      const next = orderBase(current)
      const oldIndex = next.indexOf(from)
      const newIndex = next.indexOf(to)
      if (oldIndex < 0 || newIndex < 0) return current
      return arrayMove(next, oldIndex, newIndex)
    })
  }

  const resolvedWidths: Record<string, number> = {}
  for (const id of shown) {
    const widthKey = columnWidthStorageKey(id)
    resolvedWidths[id] = sizes[widthKey] ?? sizes[id] ?? columnFor(id).size
  }

  const newRowLabel = newObjectLabel(bound?.singular)
  const queryLabel = (queryText || filter || labelFilter || (selectionFilter === EMPTY_MANUAL_FILTER ? '' : selectionFilter)).trim()
  const hasActiveFilter = Boolean(queryLabel || pathFilters.length > 0)
  const probeLoading = !peerEmpty && found === 0 && (probe.isPending || !probe.isFetched) && !probe.isError
  const probeEmpty = !peerEmpty && probe.isFetched && found === 0
  const emptyTitle = queryLabel
    ? copy.noMatches.replace('{query}', () => queryLabel)
    : hasActiveFilter
      ? copy.noMatchesFilters
      : copy.noObjects
  const clearTableFilters = () => {
    setFilter('')
    setQueryText('')
    setSelectionFilter('')
    setActiveSelectionId('')
    setLabelFilter('')
    setPathFilters([])
  }
  useEffect(() => {
    const row = active >= 0 ? rowAt(active) : undefined
    if (!row || !cellColumn) {
      setObjectTableFocus(null)
      return () => setObjectTableFocus(null)
    }
    setObjectTableFocus({
      viewId: view.id,
      objectId: row.id,
      column: cellColumn,
      header: columnHeader(cellColumn),
      editable: isEditableColumn(cellColumn, defs.data),
    })
    return () => setObjectTableFocus(null)
  }, [active, cellColumn, knownStamp, view.id, defs.data])
  useEffect(() => {
    setObjectTableCellEdit(view.id, (objectId, column) => {
      if (!isEditableColumn(column, defs.data)) return
      const index = locateRef.current(objectId)
      const row = index >= 0 ? rowAt(index) : undefined
      if (row) beginCellEdit(row, column)
    })
    return () => setObjectTableCellEdit(view.id, null)
  })
  const visibleRows = groupBy ? groupedRows : [...byIndex.values()]
  const visibleIds = new Set(visibleRows.map((row) => row.id))
  const detailOwner = useSyncExternalStore(subscribeDetailDraftOwner, getDetailDraftOwner, getDetailDraftOwner)
  // A Detail edit stays on the Detail bar. This table only saves cells staged here.
  const tableObjectIds = [...new Set(
    drafts.cells.filter((cell) => cell.surface == null || cell.surface === 'table').map((cell) => cell.objectId),
  )].filter((id) => visibleIds.has(id))
  const visibleProposalUpdates = [...openProposals.byObject.entries()]
    .filter(([objectId]) => visibleIds.has(objectId))
    .flatMap(([, cells]) => cells)
    .filter((cell) => cell.op === 'update')
  // One proposal bar: Detail's, when Detail is open on that object.
  const tableProposals = proposalCellsForTableBar(visibleProposalUpdates, detailOwner)
  const draftElsewhere = new Set([
    ...drafts.cells.filter((cell) => cell.surface === 'detail').map((cell) => cell.objectId),
    ...tableProposals.elsewhere,
  ])
  const tableVersions: Record<string, number> = {}
  const tableMeta: Record<string, { key: string; type: string }> = {}
  for (const row of visibleRows) {
    tableVersions[row.id] = Number(row.version ?? 0)
    tableMeta[row.id] = { key: row.key, type: row.type }
  }
  const visibleProposalCells = tableProposals.bar
  const proposalObjectIds = [...new Set(visibleProposalCells.map((cell) => cell.objectId))]
  const tableReview = reviewCapabilities({
    principal: me.data?.kind === 'agent' ? 'agent' : 'human',
    viaAgent: false,
    open: true,
    stale: tableObjectIds.some((id) => {
      const base = draftBaseVersion(id, 'table')
      return base != null && tableVersions[id] != null && tableVersions[id] !== base
    }) || (tableObjectIds.length === 0 && visibleProposalCells.some((cell) => cell.stale)),
    conflict: tableObjectIds.length === 0 && visibleProposalCells.some((cell) => cell.conflict),
    validationErrors: [],
    roleCanWrite: me.data ? roleCanWrite(me.data.role) : true,
  })
  // A table cell saves when it closes, so it does not sit on the Save bar.
  // The bar stays for proposals the person still has to accept.
  const draftCount = visibleProposalCells.length
  return (
    <StandardTableChrome
      testId="object-table"
      newRowLabel={newRowLabel}
      onNewRow={() => setCreateOpen(true)}
      onSelectFields={() => window.dispatchEvent(new CustomEvent('braian-fields-palette', { detail: {} }))}
      selectFieldsLabel={copy.selectFields}
      rowCount={prefsReady && probe.isFetched ? (groupBy ? groups.reduce((sum, group) => sum + group.found, 0) : found) : undefined}
      filterValue={filter}
      onFilterChange={setFilter}
      onFilterFocus={() => { searchFocusedRef.current = true }}
      onFilterBlur={() => { searchFocusedRef.current = false }}
      onDragOver={(event) => {
        if (!activeManualSelectionId || !selectionDragActive(event.dataTransfer.types)) return
        const node = event.target
        if (node instanceof Element && node.closest('[data-testid="object-row"]')) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(event) => {
        if (!activeManualSelectionId || !selectionDragActive(event.dataTransfer.types)) return
        const node = event.target
        if (node instanceof Element && node.closest('[data-testid="object-row"]')) return
        event.preventDefault()
        event.stopPropagation()
        const ids = finishSelectionDrop(event.dataTransfer)
        if (ids.length === 0) return
        void saveSelectionMembers(queryClient, activeManualSelectionId, ids, 'add').catch((reason: unknown) => {
          setMemberError(activeManualSelectionId, writeErrorMessage(reason) ?? copy.validation)
        })
      }}
    >
      {selectionOwnsSave ? null : (
      <ObjectDraftBar
        count={draftCount}
        label={tableProposalBarLabel(proposalObjectIds.length, visibleProposalCells.length)}
        canSave={tableReview.canSave}
        canDiscard={tableReview.canDiscard}
        saveReason={tableReview.saveReason}
        discardReason={tableReview.discardReason}
        pending={draftSaving}
        onSave={() => {
          const plan = draftSavePlan({
            objectIds: tableObjectIds,
            serverVersions: tableVersions,
            principal: me.data?.kind === 'agent' ? 'agent' : 'human',
            fileAsProposal: Boolean(viewingAgentRunId()),
            roleCanWrite: roleCanWrite(me.data?.role),
            proposals: visibleProposalCells,
            meta: tableMeta,
            scope: [...visibleIds],
            surface: 'table',
          })
          void runDraftSave(plan, queryClient, viewingAgentRunId() ?? '').then((reason) => {
            if (isDraftSaveInFlight(reason)) return
            if (reason) setTableSaveError(reason)
            else {
              setTableSaveError('')
              session.push(copy.saved)
            }
          })
        }}
        saveError={tableSaveError}
        onDiscard={() => {
          void runDraftDiscard({
            objectIds: [...visibleIds],
            proposals: visibleProposalCells,
            membership: openProposals.membership,
            principal: me.data?.kind === 'agent' ? 'agent' : 'human',
            viaAgent: false,
            surface: 'table',
          }).then((reason) => {
            if (reason) setTableSaveError(reason)
            void queryClient.invalidateQueries({ queryKey: ['proposals'] })
            void queryClient.invalidateQueries({ queryKey: ['proposal'] })
          })
        }}
      />
      )}
      <UnmappedDraftLinks proposals={openProposals.unmapped} />
      {peerSource && peerSourceView && !nodeAwaitingGroup ? (
        <p className="table-source" data-testid="peer-linked-to">
          {copy.linkedTo.replace('{source}', displayViewTitle(peerSourceView, names))}
        </p>
      ) : null}
      {prefsLoadFailed ? (
        <p className="warn" data-testid="column-prefs-load-error" role="status">
          {copy.columnPrefsLoadError}
        </p>
      ) : null}
      <NewObject
        open={createOpen}
        session={session}
        catalogKey={catalogReady ? catalogKey : ''}
        typeKey={typeKey}
        singular={bound?.singular}
        onOpenChange={setCreateOpen}
        onCreated={(created) => {
          session.setObjectId(created.id)
          keepSelectionRef.current = created.id
          setSelected([created.id])
          setFilter(created.number)
          setQueryText(created.number)
          setPendingSelectId(created.id)
        }}
      />
      <div
        className="toolbar-actions standard-table-filters"
        data-testid="standard-table-filters"
        onMouseDown={() => {
          if (!editingCell) return
          // Same rules as #107: blur/commit only when the draft changed.
          const row = (groupBy ? groupedRows : Array.from(byIndex.values())).find((item) => item.id === editingCell.rowId)
          if (!row) {
            cancelCellEdit()
            return
          }
          commitCellEdit(row, editingCell.columnId, editingDraft)
        }}
      >
        <TableFilters
          groupBy={groupBy}
          setGroupBy={setGroupBy}
          chipContext={chipContext}
          assortments={selectionRows}
          onAssortment={(item) => { void applySavedSelection(item) }}
          onClear={() => {
            commitSelection({
              filter: '',
              selectionFilter: '',
              labelFilter: '',
              selectionId: '',
              localGroup: null,
              ...(workspace.locked ? {} : { globalGroup: null }),
            })
          }}
        />
        {filterSetupError ? (
          <span className="error" role="alert" data-testid="filter-setup-error" title={filterSetupError}>
            {filterSetupError}
          </span>
        ) : null}
      </div>
      {pathFilters.length > 0 ? (
        <div className="toolbar path-filter-chips" data-testid="path-filter-chips">
          {pathFilters.map((clause) => {
            const [path, value = ''] = clause.split(':=')
            const shown = path?.endsWith('.unit') ? value : formatMeasure(value, path?.endsWith('.value') ? undefined : undefined)
            return (
              <Button key={clause} type="button" variant="ghost" className="filter-chip on" onClick={() => setPathFilters((current) => current.filter((item) => item !== clause))}>
                {path} {shown}
              </Button>
            )
          })}
        </div>
      ) : null}
      {!prefsReady ? (
        <div className="grid" data-testid="column-prefs-skeleton" aria-busy="true">
          <div className="head head-skeleton">
            {[280, 160, 160, 128, 72].map((width, index) => (
              <div key={index} className="cell" style={{ width, minWidth: width, maxWidth: width }}>
                …
              </div>
            ))}
          </div>
        </div>
      ) : (
      <>
      {selectAllOffer && matchCount > 0 ? (
        <div className="table-select-all" data-testid="select-all-banner">
          <button
            type="button"
            data-testid="select-all-matching"
            onClick={() => { void selectAllMatching() }}
          >
            {copy.selectAllMatching.replace('{count}', formatCount(matchCount))}
          </button>
        </div>
      ) : null}
      <div
        className="grid"
        ref={parent}
        tabIndex={0}
        role="grid"
        data-has-selection={selectionCount > 0 ? 'true' : 'false'}
        aria-activedescendant={activeRow ? objectRowId(activeRow.id) : undefined}
        onKeyDown={onTableKey}
        onContextMenu={(event) => {
          // The ContextMenu key fires this on the grid itself; a row handles a pointer right-click.
          if (event.target !== event.currentTarget || prefersNativeContextMenu(event.target)) return
          event.preventDefault()
          openMenuFromKeyboard(event.target)
        }}
      >
        <DndContext sensors={columnSensors} collisionDetection={closestCenter} onDragEnd={onColumnDragEnd}>
          <SortableContext items={shown} strategy={horizontalListSortingStrategy}>
            <div className="head">
              <div className="cell row-check-head" aria-hidden="true" />
              {shown.map((id) => {
                const column = columnFor(id)
                const width = resolvedWidths[id] ?? sizes[id] ?? column.size
                return (
                  <SortableColumnHeader
                    key={id}
                    id={id}
                    width={width}
                    header={column.header}
                    sortable={Boolean(column.sort)}
                    active={activeColumn === id}
                    sortState={headerSortState(sort, column.sort, defs.data)}
                    onActivate={() => activateColumn(id)}
                    onSort={() => {
                      if (!column.sort) return
                      // Three states (TanStack enableSortingRemoval equivalent):
                      // none → asc → desc → none.
                      const state = headerSortState(sort, column.sort, defs.data)
                      if (state === 'asc') setSort(`${column.sort}:desc`)
                      else if (state === 'desc') setSort('')
                      else setSort(`${column.sort}:asc`)
                    }}
                    onContextMenu={(event) => onHeaderMenu(id, event)}
                    onResizeStart={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      const startX = event.clientX
                      const base = width
                      const widthKey = columnWidthStorageKey(id)
                      const move = (moveEvent: MouseEvent) => {
                        const nextWidth = Math.max(120, base + moveEvent.clientX - startX)
                        setSizes((current) => {
                          const normalized = normalizeColumnSizes(current)
                          return { ...normalized, [widthKey]: nextWidth }
                        })
                      }
                      const up = () => {
                        window.removeEventListener('mousemove', move)
                        window.removeEventListener('mouseup', up)
                        // Commit may lag the last mousemove; read the live ref, not stale schedule source.
                        if (viewCanEdit(view)) {
                          tableSaver.current?.schedule(() => latestTableSave.current)
                          tableSaver.current?.flush()
                        }
                      }
                      window.addEventListener('mousemove', move)
                      window.addEventListener('mouseup', up)
                    }}
                  />
                )
              })}
            </div>
          </SortableContext>
        </DndContext>
        {peerEmpty ? (
          <div className="table-status" data-testid="peer-empty" role="status">
            <p data-testid="peer-empty-text">{peerEmpty.text}</p>
            {showAllTypeId ? (
              <Button
                type="button"
                variant="default"
                data-testid="peer-show-all"
                onClick={() => { void runCommand('view:select-source', { typeId: showAllTypeId, viewId: view.id }) }}
              >
                {peerEmpty.showAll}
              </Button>
            ) : null}
          </div>
        ) : groupBy ? (
          <div style={{ flex: 'none' }}>
            {(() => {
              let index = 0
              return groups.map((group) => (
                <div key={group.key}>
                  <strong>{group.key || '—'} ({formatCount(group.found)})</strong>
                  {group.hits.map((row) => {
                    const rowIndex = index
                    index += 1
                    return (
                      <Row
                        key={row.id}
                        row={row}
                        index={rowIndex}
                        shown={shown}
                        sizes={resolvedWidths}
                        selected={paintedSelection}
                        cell={cell}
                        flash={flashId === row.id}
                        active={active === rowIndex}
                        activeColumn={active === rowIndex ? cellColumn : ''}
                        onColumn={activateColumn}
                        onActivate={onRowClick}
                        onCheck={onRowCheck}
                        onMenu={onRowMenu}
                        onCellDoubleClick={(row, column) => {
                          beginCellEdit(row, column)
                        }}
                        columnEditable={(column) => isEditableColumn(column, defs.data)}
                        cellNote={(column) => {
                          const note = cellUi[`${row.id}:${column}`]
                          if (!note) return null
                          const pending = objectDraftCells(row.id, 'table').some((cell) => cell.columnId === column)
                          return (
                            <span
                              className="cell-save-note"
                              data-testid="cell-save-state"
                              data-state={note.state}
                              aria-label={note.state === 'saved' ? copy.saved : undefined}
                            >
                              {note.state === 'saving' ? copy.saving : note.state === 'saved' ? copy.saved : null}
                              {note.state === 'error' ? (
                                <>
                                  <span className="cell-edit-error" role="alert">{note.message}</span>
                                  {pending ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      data-testid="cell-save-retry"
                                      onClick={(event) => {
                                        event.stopPropagation()
                                        saveStagedCell(row, column)
                                      }}
                                    >
                                      {copy.agentRetry}
                                    </Button>
                                  ) : null}
                                </>
                              ) : null}
                            </span>
                          )
                        }}
                        onFocusGrid={focusGrid}
                        linkDrop={linkDropId === row.id}
                        draftElsewhere={draftElsewhere.has(row.id)}
                        onLinkDragStart={onLinkDragStart}
                        onLinkDragOver={onLinkDragOver}
                        onLinkDragLeave={onLinkDragLeave}
                        onLinkDrop={onLinkDrop}
                      />
                    )
                  })}
                </div>
              ))
            })()}
          </div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative', flex: 'none' }}>
            {visible.map((item) => {
              const row = rowAtPainted(item.index)
              if (!row) {
                // No blank trailing row while a page is still loading.
                return null
              }
              return (
                <Row
                  key={row.id}
                  row={row}
                  index={item.index}
                  shown={shown}
                  sizes={resolvedWidths}
                  selected={paintedSelection}
                  cell={cell}
                  flash={flashId === row.id}
                  active={active === item.index}
                  activeColumn={active === item.index ? cellColumn : ''}
                  onColumn={activateColumn}
                  onActivate={onRowClick}
                  onCheck={onRowCheck}
                  onMenu={onRowMenu}
                  onCellDoubleClick={(row, column) => {
                    beginCellEdit(row, column)
                  }}
                  columnEditable={(column) => isEditableColumn(column, defs.data)}
                  cellNote={(column) => {
                    const note = cellUi[`${row.id}:${column}`]
                    if (!note) return null
                    const pending = objectDraftCells(row.id, 'table').some((cell) => cell.columnId === column)
                    return (
                      <span
                        className="cell-save-note"
                        data-testid="cell-save-state"
                        data-state={note.state}
                        aria-label={note.state === 'saved' ? copy.saved : undefined}
                      >
                        {note.state === 'saving' ? copy.saving : note.state === 'saved' ? copy.saved : null}
                        {note.state === 'error' ? (
                          <>
                            <span className="cell-edit-error" role="alert">{note.message}</span>
                            {pending ? (
                              <Button
                                type="button"
                                variant="ghost"
                                data-testid="cell-save-retry"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  saveStagedCell(row, column)
                                }}
                              >
                                {copy.agentRetry}
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                      </span>
                    )
                  }}
                  onFocusGrid={focusGrid}
                  linkDrop={linkDropId === row.id}
                  draftElsewhere={draftElsewhere.has(row.id)}
                  onLinkDragStart={onLinkDragStart}
                  onLinkDragOver={onLinkDragOver}
                  onLinkDragLeave={onLinkDragLeave}
                  onLinkDrop={onLinkDrop}
                  style={{ position: 'absolute', transform: `translateY(${item.start}px)`, width: '100%' }}
                />
              )
            })}
          </div>
        )}
        {!peerEmpty && probe.isError ? (
          <StateNote
            className="table-status"
            tone="error"
            title={copy.objectsError}
            detail={online ? (probe.error as Error).message : undefined}
            testId="object-table-error"
          />
        ) : probeLoading ? (
          <StateNote
            className="table-status"
            tone="loading"
            title={copy.loadingObjects}
            testId="object-table-loading"
          />
        ) : probeEmpty ? (
          <StateNote
            className="table-status"
            tone="empty"
            title={emptyTitle}
            detail={hasActiveFilter ? copy.noMatchesHint : undefined}
            action={hasActiveFilter ? (
              <Button type="button" variant="ghost" data-testid="clear-search" onClick={clearTableFilters}>
                {copy.clearSearch}
              </Button>
            ) : undefined}
            testId="object-table-empty"
          />
        ) : null}
      </div>
      {selectionCount > 1 ? (
        <div className="table-selection-bar" data-testid="table-selection-bar" role="status">
          <span className="table-selection-count" data-testid="table-selection-count">
            {copy.nSelected.replace('{count}', formatCount(selectionCount))}
          </span>
          <Button
            type="button"
            variant="icon"
            size="icon"
            data-testid="table-selection-ask-agent"
            aria-label={copy.askAgent}
            onClick={() => withSelection(openAskAgent)}
          >
            <Bot aria-hidden="true" size={14} />
          </Button>
          <Button
            type="button"
            variant="icon"
            size="icon"
            data-testid="table-selection-set-field"
            aria-label={copy.setField}
            onClick={() => withSelection(openSetField)}
          >
            <Pencil aria-hidden="true" size={14} />
          </Button>
          <Button
            type="button"
            variant="icon"
            size="icon"
            data-testid="table-selection-add-to-group"
            aria-label={copy.addObjectToGroup}
            onClick={() => withSelection(openAddToGroup)}
          >
            <FolderPlus aria-hidden="true" size={14} />
          </Button>
          <Button
            type="button"
            variant="icon"
            size="icon"
            data-testid="table-selection-link"
            aria-label={copy.linkSelected}
            onClick={openLinkSelected}
          >
            <Link2 aria-hidden="true" size={14} />
          </Button>
          <Button
            type="button"
            variant="icon"
            size="icon"
            data-testid="table-selection-copy"
            aria-label={copy.copyAsTableText}
            onClick={() => copyTableTextImpl.current()}
          >
            <ClipboardCopy aria-hidden="true" size={14} />
          </Button>
          <Button
            type="button"
            variant="icon"
            size="icon"
            className="icon-danger"
            data-testid="table-selection-delete"
            aria-label={copy.delete}
            onClick={() => withSelection(requestDeleteObjects)}
          >
            <Trash2 aria-hidden="true" size={14} />
          </Button>
          <Button
            type="button"
            variant="icon"
            size="icon"
            data-testid="table-selection-clear"
            aria-label={copy.clearSelection}
            onClick={() => clearPaintedSelection()}
          >
            <X aria-hidden="true" size={14} />
          </Button>
        </div>
      ) : null}
      {rangeSelectionError ? (
        <p className="error" role="alert" data-testid="table-selection-range-error">{rangeSelectionError}</p>
      ) : null}
      {setFieldError && !setFieldOpen ? (
        <p className="error" role="alert" data-testid="set-field-error">{setFieldError}</p>
      ) : null}
      </>
      )}
      {/* Fields › lives in the Ctrl+K palette */}
      {picker === 'filter' || picker === 'export' ? (
        <PathMenu
          paths={attributePaths.data?.paths ?? []}
          onClose={() => setPicker(null)}
          onPick={(path) => {
            if (picker === 'export') {
              setExportPaths((current) => current.some((item) => item.id === path.text) ? current : [...current, { id: path.text, header: path.label }])
              setPicker(null)
              return
            }
            setPathValue('')
            setPicker({ text: path.text, label: path.label })
          }}
        />
      ) : null}
      {picker && typeof picker === 'object' ? (
        <form
          className="create-row"
          data-testid="path-value"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setPicker(null)
            }
          }}
          onSubmit={(event) => {
            event.preventDefault()
            const value = pathValue.trim()
            if (!value) return
            setPathFilters((current) => [...current, appendPathFilter('', picker.text, value)])
            setPicker(null)
          }}
        >
          <label>
            {picker.label}
            <input autoFocus aria-label={copy.pathValue} value={pathValue} onChange={(event) => setPathValue(event.target.value)} />
          </label>
          <Button type="button" variant="default" data-testid="inline-create-cancel" onClick={() => setPicker(null)}>{copy.cancel}</Button>
          <Button variant="primary" type="submit">{copy.filter}</Button>
        </form>
      ) : null}
      {moving ? (
        <MoveToGroup
          id={moving}
          defs={defs.data}
          onClose={() => setMoving(null)}
          onMoved={() => {
            setMoving(null)
            session.push(copy.saved)
            void queryClient.invalidateQueries({ queryKey: ['objects'] })
            void queryClient.invalidateQueries({ queryKey: ['path-values'] })
          }}
        />
      ) : null}
      <AddToGroupFlow
        open={addToGroupOpen}
        ids={addToGroupIds}
        typeKeys={addToGroupTypeKeys()}
        defs={defs.data}
        knownVersions={(groupBy ? groupedRows : [...byIndex.values()]).filter((row) => addToGroupIds.includes(row.id))}
        onClose={() => setAddToGroupOpen(false)}
      />
      <BulkWriteConfirm
        open={Boolean(copyTableConfirm)}
        field=""
        count={copyTableConfirm?.count ?? 0}
        title={copy.copyAsTableText}
        impact={copyTableConfirm ? tableCopyConfirmMessage(copyTableConfirm.count) : ''}
        confirmLabel={copy.copyRows}
        onCancel={() => setCopyTableConfirm(null)}
        onConfirm={() => {
          const pending = copyTableConfirm
          setCopyTableConfirm(null)
          if (!pending) return
          copyTableTextImpl.current(pending.ids, { confirmed: true })
        }}
      />
      <SetFieldFlow
        open={setFieldOpen}
        count={setFieldIds.length}
        choices={setFieldChoices(
          defs.data,
          typeKey,
          uiLanguage,
          chipContext.groupFilterApplies ? setFieldGroups(chipContext.activeGroup) : [],
        )}
        language={uiLanguage}
        noun={setFieldNoun(pluralOf(defs.data, typeKey, uiLanguage))}
        onClose={() => setSetFieldOpen(false)}
        onWrite={async (values) => {
          const rows = groupBy ? groupedRows : [...byIndex.values()]
          const loaded = await loadSetFieldTargets(setFieldIds, versionsFromRows(rows), async (id) => {
            const object = await api.get('/v1/objects/{id}', { params: { path: { id } } })
            return Number(object.version ?? 0)
          })
          const written = await commitSetField({
            targets: loaded.targets,
            values,
            onSaved: async (saved) => {
              await applyObjectWrite(queryClient, saved)
            },
          })
          const failed = [...loaded.failed, ...written.failed]
          setSetFieldError(failed.length > 0 ? setFieldFailureMessage(failed, written.applied.length) : '')
          return { applied: written.applied, failed }
        }}
      />
    </StandardTableChrome>
  )
}

function MoveToGroup({
  id,
  defs,
  onClose,
  onMoved,
}: {
  id: string
  defs?: Json
  onClose: () => void
  onMoved: () => void
}) {
  const structures = (defs?.structures as Json[] | undefined) ?? []
  const choices = structures.flatMap((structure) =>
    ((structure.groups as Json[]) ?? []).map((group) => ({
      structure: String(structure.key),
      group: String(group.key),
      label: `${String(structure.key)} / ${String(group.key)}`,
    })),
  )
  const [choice, setChoice] = useState(choices[0] ? `${choices[0].structure}:${choices[0].group}` : '')
  const [error, setError] = useState('')
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent
        data-testid="move-to-group"
        aria-label={copy.moveToGroup}
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault()
            const [structure, group] = choice.split(':')
            if (!structure) return
            setError('')
            void api.get('/v1/objects/{id}', { params: { path: { id: id } } })
              .then((object) =>
                api.post('/v1/operations/{name}', { params: { path: { name: "move_to_group" } }, body: {
                    id,
                    structure,
                    group: group || null,
                    base_version: object.version,
                  } }),
              )
              .then(() => onMoved())
              .catch((reason: unknown) => {
                const message = writeErrorMessage(reason)
                if (message) setError(message)
              })
          }}
        >
          <label>
            {copy.moveToGroup}
            <select autoFocus value={choice} onChange={(event) => setChoice(event.target.value)}>
              {choices.map((item) => (
                <option key={`${item.structure}:${item.group}`} value={`${item.structure}:${item.group}`}>{item.label}</option>
              ))}
            </select>
          </label>
          {error ? <p className="error" data-testid="move-to-group-error">{error}</p> : null}
          <Button type="submit">{copy.save}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function columnOf(target: EventTarget) {
  const cell = target instanceof Element ? target.closest('[data-column]') : null
  return cell?.getAttribute('data-column') ?? ''
}

/** Plain-text summary of a cell's React content, for the native title tooltip. */
export function cellTitle(node: ReactNode): string | undefined {
  if (typeof node === 'string' || typeof node === 'number') {
    const text = String(node).trim()
    return text || undefined
  }
  if (Array.isArray(node)) {
    const text = node
      .map(cellTitle)
      .filter((part): part is string => Boolean(part))
      .join(' ')
      .trim()
    return text || undefined
  }
  if (isValidElement<{ children?: ReactNode; title?: string; className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>(node)) {
    if (node.props['aria-hidden'] === true || node.props['aria-hidden'] === 'true') return undefined
    if (typeof node.props.className === 'string' && (node.props.className.includes('cell-editor') || node.props.className.includes('suggestion-count'))) return undefined
    if (typeof node.props.title === 'string' && node.props.title) return node.props.title
    return cellTitle(node.props.children)
  }
  return undefined
}

function Row({
  row,
  index,
  shown,
  sizes,
  selected,
  cell,
  flash,
  active,
  activeColumn,
  onActivate,
  onCheck,
  onColumn,
  onMenu,
  onFocusGrid,
  onCellDoubleClick,
  columnEditable,
  cellNote,
  linkDrop,
  draftElsewhere = false,
  onLinkDragStart,
  onLinkDragOver,
  onLinkDragLeave,
  onLinkDrop,
  style,
}: {
  row: ObjRow
  index: number
  shown: string[]
  sizes: Record<string, number>
  selected: string[]
  cell: (row: ObjRow, id: string) => ReactNode
  flash: boolean
  active: boolean
  activeColumn: string
  onActivate: (index: number, event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => void
  onCheck?: (index: number, event: { shiftKey: boolean }) => void
  onColumn: (column: string) => void
  onMenu: (index: number, x: number, y: number, column: string) => void
  onFocusGrid: () => void
  onCellDoubleClick?: (row: ObjRow, column: string) => void
  columnEditable?: (column: string) => boolean
  cellNote?: (column: string) => ReactNode
  linkDrop?: boolean
  /** The row has a draft staged in Detail. This table does not offer Save for it. */
  draftElsewhere?: boolean
  onLinkDragStart?: (row: ObjRow, event: ReactDragEvent<HTMLDivElement>) => void
  onLinkDragOver?: (row: ObjRow, event: ReactDragEvent<HTMLDivElement>) => void
  onLinkDragLeave?: (row: ObjRow) => void
  onLinkDrop?: (row: ObjRow, event: ReactDragEvent<HTMLDivElement>) => void
  style?: CSSProperties
}) {
  // Background and border share this class. Focus and selection are separate:
  // only selected rows carry the fill; the focused row gets the active-cell mark.
  const isSelected = selected.includes(row.id)
  const tone = linkDrop ? '' : isSelected ? (active ? 'selected' : 'picked') : active ? 'active' : ''
  const className = ['row', tone, flash ? 'flash' : '', linkDrop ? 'link-drop' : ''].filter(Boolean).join(' ')
  return (
    <div
      id={objectRowId(row.id)}
      role="row"
      aria-selected={isSelected}
      data-testid="object-row"
      data-draft-elsewhere={draftElsewhere ? 'true' : undefined}
      data-link-drop={linkDrop ? 'true' : undefined}
      data-index={index}
      draggable
      className={className}
      style={style}
      onMouseDown={(event) => {
        // Leave the default mousedown so a drag can start. The grid still takes focus on click.
        if (event.button !== 0) return
        onFocusGrid()
      }}
      onDragStart={(event) => onLinkDragStart?.(row, event)}
      onDragEnter={(event) => onLinkDragOver?.(row, event)}
      onDragOver={(event) => onLinkDragOver?.(row, event)}
      onDragLeave={(event) => {
        if (event.clientX === 0 && event.clientY === 0) return
        const next = event.relatedTarget
        if (next instanceof Node && (event.currentTarget.contains(next) || next === event.currentTarget)) return
        const box = event.currentTarget.getBoundingClientRect()
        if (event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom) return
        onLinkDragLeave?.(row)
      }}
      onDrop={(event) => onLinkDrop?.(row, event)}
      onClick={(event) => {
        const column = columnOf(event.target)
        // Open the cell editor on the second click; skip row activate so Detail is not the only result.
        if (event.detail >= 2 && column && onCellDoubleClick) {
          event.preventDefault()
          event.stopPropagation()
          onCellDoubleClick(row, column)
          return
        }
        if (column) onColumn(column)
        onActivate(index, event)
      }}
      onDoubleClick={(event) => {
        const column = columnOf(event.target)
        if (!column || !onCellDoubleClick) return
        event.preventDefault()
        event.stopPropagation()
        onCellDoubleClick(row, column)
      }}
      onContextMenu={(event) => {
        if (prefersNativeContextMenu(event.target)) return
        event.preventDefault()
        // Place under the row so Status/Version stay visible (H6); X stays at the pointer.
        const box = event.currentTarget.getBoundingClientRect()
        onMenu(index, event.clientX, box.bottom, columnOf(event.target))
      }}
    >
      <div
        className="cell row-check"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          onCheck?.(index, event)
        }}
      >
        <input
          type="checkbox"
          className="row-checkbox"
          data-testid="row-checkbox"
          tabIndex={-1}
          checked={isSelected}
          aria-label={copy.selectRow}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
            onCheck?.(index, event)
          }}
          onChange={() => undefined}
        />
      </div>
      {shown.map((id) => {
        const width = sizes[id] ?? 160
        const content = cell(row, id)
        const editable = columnEditable ? columnEditable(id) : true
        const baseTitle = cellTitle(content)
        const title = editable ? baseTitle : [baseTitle, copy.readOnly].filter(Boolean).join(' · ')
        return (
          <div
            key={id}
            className={[id === activeColumn ? 'cell active-cell' : 'cell', editable ? 'cell-editable' : 'cell-readonly'].join(' ')}
            data-column={id}
            data-readonly={editable ? undefined : 'true'}
            style={{ width, minWidth: width, maxWidth: width }}
            title={title}
          >
            {content}
            {cellNote?.(id)}
          </div>
        )
      })}
    </div>
  )
}

// The table reads search documents. Those already carry the columns on screen,
// so a list does not load full objects from Postgres.
async function loadPage(q: string, filter: string, sort: string, groupBy: string, page: number) {
  const params = new URLSearchParams({ page: String(page), per_page: String(pageSize) })
  if (q) params.set('q', q)
  params.set('lang', uiLanguage)
  if (filter) params.set('filter', filter)
  if (sort) params.set('sort', sort)
  if (groupBy) params.set('group', groupBy)
  const waitSeq = currentSearchWaitSeq()
  if (waitSeq > 0) params.set('wait_seq', String(waitSeq))
  const body = await api.get('/v1/search', { params: { query: searchQuery(params) } })
  return { ...body, page }
}

function TableFilters({
  groupBy,
  setGroupBy,
  chipContext,
  assortments,
  onAssortment,
  onClear,
}: {
  groupBy: string
  setGroupBy: (value: string) => void
  chipContext: AssortmentChipContext
  assortments: Json[]
  onAssortment: (item: Json) => void
  onClear: () => void
}) {
  const clear = () => {
    setGroupBy('')
    onClear()
  }
  const queryClient = useQueryClient()
  const assortmentActive = (item: Json) => assortmentChipActive(item, chipContext)
  const memberError = useSyncExternalStore(subscribeMemberError, memberErrorSnapshot, memberErrorSnapshot)
  const addDropped = (selectionId: string, ids: string[]) => {
    void saveSelectionMembers(queryClient, selectionId, ids, 'add').catch((reason: unknown) => {
      setMemberError(selectionId, writeErrorMessage(reason) ?? copy.validation)
    })
  }
  const selectionOn = Boolean(
    (chipContext.groupFilterApplies && chipContext.activeGroup)
    || chipContext.activeLabelFilter
    || chipContext.activeSelectionFilter,
  )
  return (
    <>
      <Button type="button" variant="ghost" className={!selectionOn && groupBy === '' ? 'filter-chip on' : 'filter-chip'} onClick={clear}>{copy.all}</Button>
      <Button type="button" variant="ghost" className={groupBy === 'type_key' ? 'filter-chip on' : 'filter-chip'} onClick={() => setGroupBy(groupBy === 'type_key' ? '' : 'type_key')}>{copy.type}</Button>
      <Button type="button" variant="ghost" className={groupBy === 'a_status' ? 'filter-chip on' : 'filter-chip'} onClick={() => setGroupBy(groupBy === 'a_status' ? '' : 'a_status')}>{copy.status}</Button>
      {assortments.map((item) => {
        const id = String(item.id)
        const manual = selectionKind(item.kind) !== 'dynamic'
        return (
          <Button
            key={id}
            type="button"
            variant="ghost"
            className={assortmentActive(item) ? 'filter-chip on' : 'filter-chip'}
            data-testid="assortment"
            data-member-count={memberIdsOf(item).length}
            aria-pressed={assortmentActive(item)}
            onClick={() => { onAssortment(item) }}
            {...selectionDropHandlers(manual, id, (ids) => addDropped(id, ids))}
          >
            {assortmentDisplayName(String(item.name))}
          </Button>
        )
      })}
      {memberError.message && assortments.some((item) => String(item.id) === memberError.selectionId) ? (
        <p className="error" data-testid="selection-member-error" role="alert">{memberError.message}</p>
      ) : null}
    </>
  )
}

function NewObject({
  open,
  session,
  catalogKey,
  typeKey,
  singular,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  session: PanesSession
  catalogKey: string
  typeKey?: string
  singular?: string
  onOpenChange: (open: boolean) => void
  onCreated: (created: { id: string; number: string }) => void
}) {
  const [number, setNumber] = useState('')
  const [name, setName] = useState('')
  const [chosenType, setChosenType] = useState(typeKey || '')
  const [draftFields, setDraftFields] = useState<Record<string, string>>({})
  const queryClient = useQueryClient()
  const catalogReady = catalogKey.length > 0
  const defs = useQuery({
    queryKey: ['definitions', catalogKey],
    queryFn: () => inCatalog(catalogKey, () => api.get('/v1/definitions')),
    enabled: catalogReady,
  })
  const choices = useMemo(
    () => typeNames(defs.data, uiLanguage).filter((item) => item.kind !== 'link'),
    [defs.data],
  )
  const showType = !typeKey && choices.length > 1
  const wasOpen = useRef(false)
  useEffect(() => {
    if (!open) {
      wasOpen.current = false
      return
    }
    if (!wasOpen.current) {
      setNumber('')
      setName('')
      setDraftFields({})
      setChosenType(typeKey || choices[0]?.key || '')
      wasOpen.current = true
      return
    }
    if (!typeKey && !chosenType && choices[0]) setChosenType(choices[0].key)
  }, [open, typeKey, choices, chosenType])
  const named = choices.find((item) => item.key === (typeKey || chosenType))
  const fieldGroups = useMemo(
    () => createObjectFields(defs.data, typeKey || chosenType, uiLanguage),
    [defs.data, typeKey, chosenType],
  )
  const dialogField = (field: (typeof fieldGroups.primary)[number]): CreateDialogField => ({
    id: field.key,
    label: field.label,
    value: field.key === 'number' ? number : field.key === 'name' ? name : (draftFields[field.key] ?? ''),
    testId: field.testId,
    autoFocus: field.key === 'number',
    options: field.options,
    multiline: field.multiline,
    fieldDescription: field.fieldDescription,
  })
  const fields = fieldGroups.primary.map(dialogField)
  if (showType) {
    const typeField: CreateDialogField = {
      id: 'type',
      label: copy.type,
      value: chosenType,
      testId: 'new-type',
      options: choices.map((item) => ({ value: item.key, label: item.singular || item.key })),
    }
    const nameAt = fieldGroups.primary.findIndex((field) => field.key === 'name')
    fields.splice(nameAt >= 0 ? nameAt + 1 : fields.length, 0, typeField)
  }
  const moreFields = fieldGroups.more.map(dialogField)
  return (
    <CreateDialog
      open={open}
      title={newObjectTitle(singular)}
      description={copy.createObjectHint}
      dialogTestId="new-object"
      fields={fields}
      moreFields={moreFields}
      onField={(id, value) => {
        if (id === 'number') setNumber(value)
        else if (id === 'name') setName(value)
        else if (id === 'type') setChosenType(value)
        else setDraftFields((current) => ({ ...current, [id]: value }))
      }}
      onClose={() => onOpenChange(false)}
      onSubmit={async () => {
        const nextNumber = requireText(number)
        const nextName = requireText(name)
        const nextType = typeKey || chosenType
        if (!nextType) throw new Error(copy.validation)
        const created = await inCatalog(catalogKey, () => api.post('/v1/objects', { body: newObjectBody({
          typeKey: nextType,
          number: nextNumber,
          name: nextName,
          group: session.group,
          structures: named?.structures,
          values: createObjectFieldValues([...fieldGroups.primary, ...fieldGroups.more], draftFields),
        }) }))
        if (!('id' in created)) throw new Error(copy.validation)
        onCreated({ id: String(created.id), number: nextNumber })
        session.push(`${copy.saved} ${nextNumber}`)
        void queryClient.invalidateQueries({ queryKey: ['objects'] })
        void queryClient.invalidateQueries({ queryKey: ['path-values'] })
      }}
    />
  )
}

export function ClassAttributes({ session }: { session: PanesSession }) {
  const object = useQuery({
    queryKey: ['object', session.objectId],
    queryFn: async () => {
      const id = session.objectId ?? ''
      return reconcileObjectWrite(id, await api.get('/v1/objects/{id}', { params: { path: { id } } }))
    },
    enabled: Boolean(session.objectId),
  })
  const classCatalogKey = activeCatalog()
  const defs = useQuery({
    queryKey: ['definitions', classCatalogKey],
    queryFn: () => inCatalog(classCatalogKey, () => api.get('/v1/definitions')),
    enabled: Boolean(classCatalogKey),
  })
  const types = typeNames(defs.data, uiLanguage)
  const listed = session.listType ? types.find((item) => item.key === session.listType) : undefined
  if (!session.objectId || !object.data) {
    const empty = listed
      ? `Select ${withIndefinite(listed.singular)} to see the attributes on its groups.`
      : copy.classAttributesEmpty
    return (
      <div className="detail-empty" data-testid="class-empty">
        <p>{empty}</p>
      </div>
    )
  }
  const sections = classSections(defs.data, String(object.data.type ?? ''), object.data.groups, uiLanguage)
  if (sections.length === 0) {
    return (
      <div className="detail-empty" data-testid="class-empty">
        <p>{copy.noClasses}</p>
      </div>
    )
  }
  const rowCount = sections.reduce((sum, section) => sum + section.attributes.length, 0)
  return (
    <div className="class-attributes" data-testid="class-attributes">
      <StandardTableChrome testId="group-attributes-chrome" rowCount={rowCount}>
        {sections.map((section) => (
          <section key={section.id} className="class-section" data-testid="class-section">
            <h3>{section.title}</h3>
            <div className="standard-grid" role="grid">
              <div className="standard-grid-head" role="row">
                <div className="standard-grid-cell column-head" role="columnheader">{copy.attributeName}</div>
                <div className="standard-grid-cell column-head" role="columnheader">{copy.attributeType}</div>
              </div>
              {section.attributes.length === 0 ? <p className="hint">{copy.noClassAttributes}</p> : null}
              {section.attributes.map((attribute) => (
                <div key={attribute.id} className="standard-grid-row" role="row" data-testid="class-attribute">
                  <div className="standard-grid-cell" role="gridcell">{attribute.label}</div>
                  <div className="standard-grid-cell" role="gridcell">{attribute.kind}</div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </StandardTableChrome>
    </div>
  )
}

export function ObjectDetail({ session }: { session: PanesSession }) {
  const selectionHint = useSyncExternalStore(
    subscribeUiSelections,
    () => selectionHintForObject(session.objectId),
    () => 0,
  )
  const queryClient = useQueryClient()
  const objectId = session.objectId ?? ''
  const { settled: objectFetchSettled } = useObjectLand(session.objectId)
  const allowDeleted = session.objectAllowDeleted === true
  const objectGoneState = !allowDeleted && objectQueryGone(queryClient, session.objectId)
  const objectQueryKey = allowDeleted
    ? (['object', session.objectId, 'deleted'] as const)
    : (['object', session.objectId] as const)
  const previewCached = allowDeleted
    ? queryClient.getQueryData<Json>(objectQueryKey)
    : queryClient.getQueryData<Json>(['object', session.objectId])
  const object = useQuery<Json, Error>({
    queryKey: objectQueryKey,
    queryFn: ({ signal }) => loadObjectDetail(queryClient, session.objectId ?? '', signal, allowDeleted),
    enabled: Boolean(session.objectId) && !objectGoneState && objectFetchSettled,
    placeholderData: () => allowDeleted
      ? queryClient.getQueryData<Json>(objectQueryKey)
      : queryClient.getQueryData<Json>(['object', session.objectId]),
    ...objectFetchQueryOptions(),
    staleTime: objectQueryStaleTime(previewCached),
  })
  const objectCatalog = typeof object.data?.catalog === 'string' ? object.data.catalog : ''
  const catalogForDefs = objectCatalog || activeCatalog()
  const defs = useQuery({
    queryKey: ['definitions', catalogForDefs],
    queryFn: () => inCatalog(catalogForDefs, () => api.get('/v1/definitions')),
    enabled: Boolean(catalogForDefs),
  })
  const pendingSuggestions = usePendingSuggestionCounts()
  const drafts = useSyncExternalStore(subscribeObjectDrafts, getObjectDraftSnapshot, getObjectDraftSnapshot)
  const selectionOwnsSave = useSyncExternalStore(subscribeSelectionDraft, getSelectionBarActive, getSelectionBarActive)
  const draftSaving = useObjectDraftSaving()
  const openProposals = useOpenObjectProposals()
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get('/v1/me'), retry: false })
  const [error, setError] = useState('')
  const [fieldUi, setFieldUi] = useState<Record<string, { state: 'saving' | 'saved' | 'error'; message: string }>>({})
  const fieldUiRef = useRef(fieldUi)
  fieldUiRef.current = fieldUi
  const [flashId, setFlashId] = useState('')
  const [showMoreFields, setShowMoreFields] = useState(false)
  const formRef = useRef<HTMLFormElement | null>(null)
  const fieldDraftRef = useRef<DetailFieldDraftHandle | null>(null)
  const saveQueue = useRef(Promise.resolve())
  useLayoutEffect(() => {
    const form = formRef.current
    if (!form) return
    const apply = (width: number) => {
      form.dataset.narrow = width < 360 ? 'true' : 'false'
    }
    apply(form.clientWidth)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      apply(entry ? entry.contentRect.width : form.clientWidth)
    })
    observer.observe(form)
    return () => observer.disconnect()
  }, [session.objectId, object.data])
  useEffect(() => onFlash(setFlashId), [])
  useEffect(() => {
    const onFlush = () => {
      const active = document.activeElement
      if (active instanceof HTMLElement && formRef.current?.contains(active)) {
        active.blur()
      }
      fieldDraftRef.current?.flush()
    }
    window.addEventListener(DETAIL_FLUSH_EVENT, onFlush)
    return () => window.removeEventListener(DETAIL_FLUSH_EVENT, onFlush)
  }, [])
  useEffect(() => {
    setError('')
    setFieldUi({})
    setShowMoreFields(false)
  }, [session.objectId])
  useEffect(() => {
    const saved = Object.entries(fieldUi).filter(([, ui]) => ui.state === 'saved').map(([key]) => key)
    if (saved.length === 0) return
    const timer = window.setTimeout(() => {
      setFieldUi((current) => {
        const next = { ...current }
        for (const key of saved) {
          if (next[key]?.state === 'saved') delete next[key]
        }
        return next
      })
    }, 1600)
    return () => window.clearTimeout(timer)
  }, [fieldUi])
  const detailLoadFailed = Boolean(
    session.objectId
    && objectFetchSettled
    && object.isError
    && (!object.data || isListPreview(object.data)),
  )
  useEffect(() => {
    if (detailLoadFailed && session.objectId) clearObjectNavReplace(session.objectId)
  }, [detailLoadFailed, session.objectId])
  useEffect(() => {
    const id = session.objectId
    if (!id) {
      setDetailDraftOwner(null)
      return
    }
    setDetailDraftOwner(id)
    return () => setDetailDraftOwner(null)
  }, [session.objectId])
  useEffect(() => {
    if (!session.objectId || !object.data) return
    const stored = (object.data.values as Json) ?? {}
    const language = session.language || 'en'
    enrichSelection({
      id: session.objectId ?? '',
      key: recordNumber(stored) || String(jsonRecord(object.data)?.key ?? ''),
      name: recordTitle(stored, language),
      type: String(object.data.type ?? ''),
      version: String(object.data.version ?? ''),
    })
  }, [session.objectId, session.language, object.data])
  if (!session.objectId) {
    return (
      <div className="detail-empty" data-testid="detail-empty">
        <p>{emptyDetail(typeNames(defs.data, uiLanguage), session.listType)}</p>
        <ul>
          <li><kbd>↑</kbd><kbd>↓</kbd> {copy.detailKeysMove}</li>
          <li><kbd>Enter</kbd> / <kbd>Space</kbd> {copy.detailKeysOpen}</li>
          <li><kbd>Ctrl</kbd><kbd>K</kbd> {copy.detailKeysPalette}</li>
        </ul>
      </div>
    )
  }
  if (!allowDeleted && (objectGone(object.error) || objectGoneState)) {
    return <StateNote tone="empty" title={copy.objectDeleted} detail={copy.objectDeletedHint} testId="detail-deleted" />
  }
  if (allowDeleted && (objectMissing(object.error) || objectGone(object.error))) {
    return <StateNote tone="empty" title={copy.objectPurged} detail={copy.objectPurgedHint} testId="detail-purged" />
  }
  const refetchDetail = () => {
    void queryClient.invalidateQueries({ queryKey: objectQueryKey })
    void queryClient.invalidateQueries({ queryKey: ['proposals', 'detail', session.objectId] })
  }
  const detailRetrying = object.isFetching
  const detailFetchRetry = (
    <Button
      type="button"
      variant="primary"
      data-testid="detail-fetch-retry"
      aria-busy={detailRetrying}
      disabled={detailRetrying}
      onClick={() => refetchDetail()}
    >
      {detailRetrying ? copy.loading : copy.agentRetry}
    </Button>
  )
  if (object.isError && objectFetchSettled && (!object.data || isListPreview(object.data))) {
    return (
      <StateNote
        tone="error"
        title={copy.detailLoadFailed}
        detail={object.error instanceof Error ? object.error.message : copy.validation}
        testId="detail-error"
        action={detailFetchRetry}
      />
    )
  }
  if (!object.data || !session.objectId) return <StateNote tone="loading" title={copy.loading} testId="detail-loading" />
  const objectPreview = isListPreview(object.data)
  const editingReady = !objectPreview
  const serverValues = (object.data.values as Json) ?? {}
  const serverVersion = Number(object.data.version ?? 0)
  const values = overlayValues(objectId, serverValues, serverVersion)
  const attributes = (defs.data?.attributes as Json[] | undefined) ?? []
  const lists = (defs.data?.value_lists as Json[] | undefined) ?? []
  const families = (defs.data?.unit_families as Json[] | undefined) ?? []
  const label = recordNumber(serverValues) || String(object.data.id ?? '')
  const suggestionCount = pendingSuggestions.data?.get(objectId) ?? 0
  const localCells = drafts.cells.filter((cell) => cell.objectId === objectId)
  const detailCells = localCells.filter((cell) => cell.surface == null || cell.surface === 'detail')
  // Delete/create/model rows have no ordinary value cell. They stay visible in
  // the proposal review link instead of being accepted from a hidden diff.
  const proposalCells = (openProposals.byObject.get(objectId) ?? []).filter((cell) => cell.op === 'update')
  const languageRecord = (value: unknown): Json =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? { ...(value as Json) }
      : { en: value as Json[string] }
  const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const fieldDisplayValue = (key: string): unknown => {
    let value = values[key]
    for (const cell of proposalCells.filter((item) => item.attribute === key)) {
      if (localCells.some((item) =>
        item.attribute === key && (item.language ?? '') === (cell.language ?? ''))) continue
      if (cell.language) {
        const record = languageRecord(value)
        record[cell.language] = cell.proposed as Json[string]
        value = record
      } else {
        value = cell.proposed
      }
    }
    return value
  }
  const liveShown = (key: string): unknown => {
    const live = overlayValues(objectId, serverValues, serverVersion)
    let value: unknown = live[key]
    for (const cell of proposalCells.filter((item) => item.attribute === key)) {
      if (objectDraftCells(objectId).some((item) =>
        item.attribute === key && (item.language ?? '') === (cell.language ?? ''))) continue
      if (cell.language) {
        const record = languageRecord(value)
        record[cell.language] = cell.proposed as Json[string]
        value = record
      } else {
        value = cell.proposed
      }
    }
    return value
  }
  const stageField = (key: string, next: unknown) => {
    if (!editingReady) return
    const attribute = attributes.find((item) => item.key === key)
    const baseVersion = editBaseVersion(objectId, serverVersion)
    const live = overlayValues(objectId, serverValues, serverVersion)
    const before = live[key]
    const shown = liveShown(key)
    if (attribute?.language_dependent) {
      const beforeRecord = languageRecord(before)
      const shownRecord = languageRecord(shown)
      const afterRecord = languageRecord(next)
      const languages = new Set([
        ...Object.keys(beforeRecord),
        ...Object.keys(shownRecord),
        ...Object.keys(afterRecord),
      ])
      for (const language of languages) {
        // Compare with what the person sees. An untouched AI pending value is
        // not a human edit and must not turn into a conflicting draft.
        if (sameJson(shownRecord[language], afterRecord[language])) continue
        stageObjectCell({
          objectId,
          attribute: key,
          columnId: `${key}@${language}`,
          language,
          baseVersion,
          originalText: displayOf(beforeRecord[language]),
          proposedText: displayOf(afterRecord[language]),
          value: afterRecord[language],
          surface: 'detail',
        })
      }
      return
    }
    if (sameJson(shown, next)) return
    stageObjectCell({
      objectId,
      attribute: key,
      columnId: key,
      baseVersion,
      originalText: displayOf(before),
      proposedText: displayOf(next),
      value: next,
      surface: 'detail',
    })
  }
  const markField = (key: string, next: { state: 'saving' | 'saved' | 'error'; message: string } | null) => {
    setFieldUi((current) => {
      const copyUi = { ...current }
      if (!next) delete copyUi[key]
      else copyUi[key] = next
      return copyUi
    })
  }
  const persistDetail = () => {
    const run = async () => {
      await whenDraftSaveIdle()
      if (!editingReady) return ''
      const planFor = () => draftSavePlan({
        objectIds: [objectId],
        serverVersions: { [objectId]: serverVersion },
        principal: me.data?.kind === 'agent' ? 'agent' : 'human',
        fileAsProposal: Boolean(viewingAgentRunId()),
        roleCanWrite: me.data ? roleCanWrite(me.data.role) : true,
        validationErrors: [],
        proposals: [],
        meta: { [objectId]: { key: label, type: String(object.data?.type ?? '') } },
        scope: [objectId],
        surface: 'detail',
      })
      const writes = (plan: ReturnType<typeof draftSavePlan>) => plan.some((item) => item.kind === 'patch' || item.kind === 'propose')
      let plan = planFor()
      if (!writes(plan)) return ''
      let reason = await runDraftSave(plan, queryClient, viewingAgentRunId() ?? '', { dropOnConflict: true })
      if (isDraftSaveInFlight(reason)) {
        await whenDraftSaveIdle()
        plan = planFor()
        if (!writes(plan)) return ''
        reason = await runDraftSave(plan, queryClient, viewingAgentRunId() ?? '', { dropOnConflict: true })
      }
      if (reason || isDraftSaveInFlight(reason)) return isDraftSaveInFlight(reason) ? '' : reason
      session.push(`${copy.saved} ${label}`)
      void queryClient.invalidateQueries({ queryKey: ['proposals'] })
      void queryClient.invalidateQueries({ queryKey: ['proposal'] })
      void queryClient.invalidateQueries({ queryKey: ['agent-run'] })
      return ''
    }
    const next = saveQueue.current.then(run, run)
    saveQueue.current = next.then(() => undefined, () => undefined)
    return next
  }
  const commitField = (key: string, next: unknown): Promise<string> => {
    if (!editingReady) return Promise.resolve('')
    const attribute = attributes.find((item) => item.key === key)
    const current = liveShown(key)
    if (!sameJson(current, next)) {
      const kind = (attribute?.kind as Json) ?? {}
      const problem = validateDetailField({
        required: Boolean(attribute?.required),
        kind: {
          type: String(kind.type ?? 'text'),
          max_length: typeof kind.max_length === 'number' ? kind.max_length : undefined,
          integer: kind.integer === true,
          min: kind.min == null || kind.min === '' ? undefined : String(kind.min),
          max: kind.max == null || kind.max === '' ? undefined : String(kind.max),
        },
        multiple: Boolean(attribute?.multiple),
        languageDependent: Boolean(attribute?.language_dependent),
        options: optionsFor(lists, String(kind.list ?? '')).map((option) => option.code),
        previous: current,
        next,
      })
      if (problem) {
        markField(key, { state: 'error', message: problem })
        return Promise.resolve(problem)
      }
    }
    const hadError = fieldUiRef.current[key]?.state === 'error'
    stageField(key, next)
    const pending = objectDraftCells(objectId, 'detail').some((cell) => cell.attribute === key)
    if (!pending) {
      if (hadError) markField(key, null)
      return Promise.resolve('')
    }
    markField(key, { state: 'saving', message: '' })
    return persistDetail().then(async (reason) => {
      if (!reason) {
        markField(key, { state: 'saved', message: '' })
        return ''
      }
      if (reason.includes(copy.cellVersionConflict)) {
        try {
          const fresh = await api.get('/v1/objects/{id}', { params: { path: { id: objectId } } }) as Json
          await applyObjectWrite(queryClient, { ...fresh, id: String(fresh.id ?? objectId) })
        } catch {
          void queryClient.invalidateQueries({ queryKey: ['object', objectId] })
          void queryClient.invalidateQueries({ queryKey: ['objects'] })
        }
      }
      markField(key, { state: 'error', message: reason })
      return reason
    })
  }
  const detailReview = reviewCapabilities({
    principal: me.data?.kind === 'agent' ? 'agent' : 'human',
    viaAgent: false,
    open: true,
    stale: (draftBaseVersion(objectId, 'detail') != null && draftBaseVersion(objectId, 'detail') !== serverVersion)
      || (detailCells.length === 0 && proposalCells.some((cell) => cell.stale)),
    conflict: detailCells.length === 0 && proposalCells.some((cell) => cell.conflict),
    // A failed save is displayed as its own error and must not block retry.
    validationErrors: [],
    roleCanWrite: me.data ? roleCanWrite(me.data.role) : true,
  })
  const save = () => {
    if (!editingReady) return
    setError('')
    const plan = draftSavePlan({
      objectIds: [objectId],
      serverVersions: { [objectId]: serverVersion },
      principal: me.data?.kind === 'agent' ? 'agent' : 'human',
      fileAsProposal: Boolean(viewingAgentRunId()),
      roleCanWrite: me.data ? roleCanWrite(me.data.role) : true,
      validationErrors: [],
      proposals: proposalCells,
      meta: { [objectId]: { key: label, type: String(object.data?.type ?? '') } },
      scope: [objectId],
      surface: 'detail',
    })
    void runDraftSave(plan, queryClient, viewingAgentRunId() ?? '').then((reason) => {
      if (isDraftSaveInFlight(reason)) return
      if (reason) setError(reason)
      else {
        setError('')
        session.push(`${copy.saved} ${label}`)
        void queryClient.invalidateQueries({ queryKey: ['proposals'] })
        void queryClient.invalidateQueries({ queryKey: ['proposal'] })
        void queryClient.invalidateQueries({ queryKey: ['agent-run'] })
      }
    })
  }
  const status = textValue(values.status)
  const number = recordNumber(values)
  const name = recordTitle(values, uiLanguage)
  const inAgentSession = Boolean(viewingAgentRunId())
  const typeDef = ((defs.data?.types as Json[]) ?? []).find((item) => item.key === object.data?.type)
  const typeIds = new Set(((typeDef?.attributes as unknown[]) ?? []).map(String))
  const fileKeys = attributes
    .filter((item) => typeIds.has(String(item.id)) && String((item.kind as Json)?.type) === 'file_ref')
    .map((item) => String(item.key))
  const proposalKeys = proposalCells
    .map((cell) => cell.attribute)
    .filter((attribute) => attribute !== '$delete')
  const typeAttributeKeys = objectPreview
    ? attributes
      .filter((item) => typeIds.has(String(item.id)))
      .map((item) => String(item.key ?? ''))
      .filter(Boolean)
    : []
  const applicableKeys = applicableDetailKeys(
    defs.data,
    String(object.data?.type ?? ''),
    object.data?.groups,
    uiLanguage,
  )
  const valueKeys = [...new Set([
    ...Object.keys(values),
    ...applicableKeys,
    ...typeAttributeKeys,
    ...proposalKeys,
    ...fileKeys,
  ])]
  const { primaryKeys, moreKeys } = splitDetailKeys(defs.data, valueKeys)
  const visibleKeys = showMoreFields ? [...primaryKeys, ...moreKeys] : primaryKeys
  const previewValues = (object.data.values as Json) ?? {}
  const fieldKnownInPreview = (key: string) => {
    if (!objectPreview) return true
    if (key === 'number' || key === 'name' || key === 'status') return true
    return Object.prototype.hasOwnProperty.call(previewValues, key)
  }
  const renderField = (key: string) => {
    const attribute = attributes.find((item) => item.key === key)
    const kind = (attribute?.kind as Json) ?? {}
    const fieldLabel = textValue((attribute?.labels as Json) ?? key, uiLanguage) || key
    const fieldDescription = typeof attribute?.description === 'string' ? attribute.description.trim() : ''
    const localKeyCells = localCells.filter((cell) => cell.attribute === key)
    const proposalKeyCells = proposalCells.filter((cell) => cell.attribute === key)
    const controlClass = localKeyCells.length > 0
      ? 'control draft-user'
      : proposalKeyCells.length > 0
        ? 'control draft-agent'
        : 'control'
    return (
      <div key={key} className="field">
        <div className="field-label-line">
          <AttributeFieldLabel description={fieldDescription} descTestId={`detail-field-desc-${key}`}>
            {fieldLabel}
          </AttributeFieldLabel>
        </div>
        <div className={controlClass} data-testid={`detail-field-control-${key}`}>
          {!fieldKnownInPreview(key) ? (
            <span className="detail-field-skeleton" data-testid="detail-field-skeleton" data-field={key} aria-busy="true" />
          ) : (
          <Editor
            fieldKey={key}
            kind={String(kind.type ?? 'text')}
            form={String(kind.form ?? '')}
            multiple={Boolean(attribute?.multiple)}
            languageDependent={Boolean(attribute?.language_dependent)}
            languages={modelLanguages(defs.data)}
            value={fieldDisplayValue(key)}
            options={optionsFor(lists, String(kind.list ?? ''))}
            units={unitsFor(families, String(kind.unit_family ?? ''))}
            readOnly={!editingReady}
            revertValue={savedOverlayValues(objectId, serverValues, serverVersion)[key]}
            onCommit={(next) => commitField(key, next)}
            onRevert={() => {
              discardObjectAttribute(objectId, key)
              markField(key, null)
            }}
            onRevertLanguage={(language) => {
              discardObjectAttribute(objectId, key, language)
              markField(key, null)
            }}
          />
          )}
          {fieldUi[key] ? (
            <span
              className={fieldUi[key].state === 'error' ? 'error detail-field-status' : 'detail-field-status'}
              data-testid="detail-field-status"
              data-field={key}
              data-state={fieldUi[key].state}
              role={fieldUi[key].state === 'error' ? 'alert' : 'status'}
            >
              {fieldUi[key].state === 'saving' ? copy.saving : fieldUi[key].state === 'saved' ? copy.saved : fieldUi[key].message}
            </span>
          ) : null}
          {proposalKeyCells.map((cell) => (
            <div key={cell.id} className="pending-field" data-testid="pending-field" data-field={key} data-stale={cell.stale ? 'true' : 'false'}>
              <span className="pending-chip" data-testid={cell.stale ? 'pending-stale' : 'pending-chip'}>{cell.stale ? copy.proposalStale : copy.pending}</span>
              <CellDiff original={cell.originalKnown ? cell.originalText : undefined} proposed={cell.proposedText} />
              {cell.stale && cell.staleReason ? <span data-testid="agent-stale-reason">{cell.staleReason}</span> : null}
            </div>
          ))}
        </div>
      </div>
    )
  }
  return (
    <form
      ref={formRef}
      className={flashId === session.objectId ? 'detail-form form flash' : 'detail-form form'}
      data-testid="object-detail"
      data-detail-ready={editingReady ? 'true' : 'false'}
      onSubmit={(event) => {
        event.preventDefault()
      }}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault()
          event.stopPropagation()
          const active = document.activeElement
          if (active instanceof HTMLElement && event.currentTarget.contains(active)) active.blur()
          return
        }
        if (event.ctrlKey || event.altKey || event.metaKey) return
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape'].includes(event.key)) return
        const target = event.target as HTMLElement
        if (target.tagName === 'TEXTAREA' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) return
        const fields = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-field]')]
        const index = fields.indexOf(target)
        if (event.key === 'Escape') {
          if (target.closest('[role="listbox"]')) return
          fieldDraftRef.current?.discard()
          return
        }
        if (index < 0) return
        event.preventDefault()
        const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 : event.key === 'Home' ? 0 : fields.length - 1
        fields[Math.max(0, Math.min(fields.length - 1, next))]?.focus()
      }}
    >
      <DetailFieldDraftHost ref={fieldDraftRef}>
      <div className="detail-scroll">
        <header className="detail-head">
          <div className="detail-title-row">
            <div className="detail-title">
              <strong title={name || number}>{name || number}</strong>
              {number ? <span className="detail-id">{number}</span> : null}
              {selectionHint > 1 ? (
                <span className="detail-selection-hint" data-testid="detail-selection-hint">
                  {copy.nSelected.replace('{count}', formatCount(selectionHint))}
                </span>
              ) : null}
            </div>
            <div className="detail-title-actions">
              {allowDeleted ? (
                <Button
                  type="button"
                  variant="primary"
                  data-testid="trash-detail-restore"
                  onClick={() => {
                    void api.post('/v1/trash/{kind}/{id}/undelete', {
                      params: { path: { kind: 'object', id: objectId } },
                    }).then(() => {
                      clearObjectGone(queryClient, objectId)
                      void queryClient.invalidateQueries()
                    }).catch((reason: unknown) => reportWriteError(reason))
                  }}
                >
                  {copy.trashRestore}
                </Button>
              ) : inAgentSession ? null : (
                <TooltipProvider delayDuration={400} disableHoverableContent>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="icon"
                        size="icon"
                        className="detail-open-table"
                        data-testid="open-draft-in-table"
                        aria-label={copy.openDraftInTable}
                        onClick={() => {
                          window.dispatchEvent(new CustomEvent('braian-open-draft', {
                            detail: {
                              objectId: session.objectId,
                              typeKey: String(object.data?.type ?? ''),
                              viewType: 'object_table',
                            },
                          }))
                        }}
                      >
                        <Table2 aria-hidden="true" size={14} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{copy.openDraftInTable}</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="icon"
                        size="icon"
                        className="detail-delete icon-danger"
                        data-testid="delete-object-detail"
                        aria-label={copy.delete}
                        disabled={!editingReady}
                        onClick={() => requestDeleteObjects([objectId])}
                      >
                        <Trash2 aria-hidden="true" size={14} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{copy.delete}</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
          </div>
          {objectPreview ? (
            <p className="detail-section-skeleton" data-testid="detail-meta-skeleton" aria-busy="true" />
          ) : (
          <DetailMeta
            createdAt={typeof object.data.created_at === 'string' ? object.data.created_at : ''}
            updatedAt={typeof object.data.updated_at === 'string' ? object.data.updated_at : ''}
            updatedBy={object.data.updated_by}
          />
          )}
          <div className="field-chips">
            <MetaChip>{typeLabel(defs.data, String(object.data.type), uiLanguage)}</MetaChip>
            <MetaChip tone={status ? statusTone(status) : 'neutral'}>
              {status ? optionLabel(defs.data, 'status', status, uiLanguage) : EMPTY_CELL}
            </MetaChip>
            <MetaChip>{String(object.data.version ?? '')}</MetaChip>
            {suggestionCount > 0 ? <span className="suggestion-count" data-testid="suggestion-count">{formatCount(suggestionCount)} {copy.suggested}</span> : null}
          </div>
          <DetailGroups
            groups={object.data.groups}
            defs={defs.data}
            onRemove={async (structure, group) => {
              setError('')
              try {
                const saved = await api.patch('/v1/objects/{id}', {
                  params: { path: { id: objectId }, header: { 'If-Match': Number(object.data?.version ?? 0) } },
                  body: { groups: { [structure]: { remove: group } } },
                }) as Json
                if (saved.proposal_id || saved.needs_approval === true) {
                  setError(copy.treeDropProposal)
                  return
                }
                await applyObjectWrite(queryClient, { ...saved, id: String(saved.id ?? objectId) })
              } catch (reason: unknown) {
                setError(writeErrorMessage(reason) || copy.saveFailed)
              }
            }}
          />
        </header>
        {fieldSections(visibleKeys).map((section) => (
          <section key={section.id} className="field-card">
            <h3>{section.title}</h3>
            {section.keys.map((key) => renderField(key))}
          </section>
        ))}
        {allowDeleted ? null : <ObjectChannelsSection objectId={objectId} />}
        <LinkSections
          objectId={session.objectId}
          typeKey={String(object.data.type ?? '')}
          objectName={name || number}
          objectKey={number}
          defs={defs.data}
          defsLoading={defs.isLoading}
          links={(object.data.links as never) ?? []}
          bodyLoading={objectPreview}
          onOpen={(id) => session.setObjectId(id)}
        />
        {moreKeys.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            className="detail-more"
            data-testid="detail-show-more-fields"
            aria-expanded={showMoreFields}
            onClick={() => setShowMoreFields((shown) => !shown)}
          >
            {showMoreFields ? copy.showFewerFields : copy.showMoreFields}
          </Button>
        ) : null}
        {error ? <p className="error" data-testid="detail-error">{error}</p> : null}
      </div>
      </DetailFieldDraftHost>
      <UnmappedDraftLinks proposals={openProposals.unmapped} />
      {proposalCells.length > 0 && !selectionOwnsSave ? (
        <ObjectDraftBar
          count={proposalCells.length}
          label={detailProposalBarLabel(
            proposalCells.length,
            singularOf(defs.data, String(object.data.type ?? ''), uiLanguage) || String(object.data.type ?? ''),
          )}
          canSave={detailReview.canSave && editingReady}
          canDiscard={detailReview.canDiscard && editingReady}
          saveReason={detailReview.saveReason}
          discardReason={detailReview.discardReason}
          pending={draftSaving}
          onSave={save}
          onDiscard={() => {
            fieldDraftRef.current?.discard()
            void runDraftDiscard({
              objectIds: [objectId],
              proposals: proposalCells,
              membership: openProposals.membership,
              principal: me.data?.kind === 'agent' ? 'agent' : 'human',
              viaAgent: false,
              surface: 'detail',
            }).then((reason) => {
              if (reason) setError(reason)
              void queryClient.invalidateQueries({ queryKey: ['proposals'] })
              void queryClient.invalidateQueries({ queryKey: ['proposal'] })
            })
          }}
        />
      ) : null}
    </form>
  )
}

function DetailGroups({
  groups,
  defs,
  onRemove,
}: {
  groups: unknown
  defs?: Json
  onRemove: (structure: string, group: string) => Promise<void>
}) {
  const memberships = groupMemberships(groups)
  if (memberships.length === 0) return null
  return (
    <div className="field-chips" data-testid="detail-groups">
      {memberships.map((item) => {
        const label = structureCaption(item.group, defs, item.structure)
        return (
          <span key={`${item.structure}:${item.group}`} className="meta-chip" data-testid="detail-group">
            {label}
            <button
              type="button"
              data-testid="detail-group-remove"
              aria-label={`${copy.removeFromGroup} ${label}`}
              onClick={() => { void onRemove(item.structure, item.group) }}
            >
              {copy.removeFromGroup}
            </button>
          </span>
        )
      })}
    </div>
  )
}

const fieldSectionDefs: Array<{ id: string; title: string; keys: string[] }> = [
  { id: 'identity', title: copy.identity, keys: ['number', 'name', 'company_name', 'gtin', 'brand', 'org_number', 'gln'] },
  { id: 'description', title: copy.description, keys: ['description', 'ingredients'] },
  { id: 'classification', title: copy.classification, keys: ['status', 'allergens', 'traces', 'labels', 'nutriscore', 'nova', 'country', 'country_of_origin', 'certifications', 'storage', 'packaging', 'packaging_material', 'deposit', 'active'] },
  { id: 'measures', title: copy.measures, keys: ['net_weight', 'net_volume', 'units_per_pack', 'height', 'width', 'depth', 'gross_weight', 'energy', 'fat', 'saturated_fat', 'carbohydrates', 'sugars', 'fiber', 'protein', 'salt', 'fat_content', 'cocoa_content', 'caffeine', 'shelf_life_days', 'lead_time_days', 'co2_footprint'] },
  { id: 'dates', title: copy.dates, keys: ['launched'] },
  { id: 'references', title: copy.references, keys: ['product', 'supplier', 'replaces', 'image', 'website'] },
]

function fieldSections(keys: string[]) {
  const known = new Set<string>()
  const sections = fieldSectionDefs.flatMap((section) => {
    const present = section.keys.filter((key) => keys.includes(key))
    present.forEach((key) => known.add(key))
    return present.length > 0 ? [{ ...section, keys: present }] : []
  })
  const rest = keys.filter((key) => !known.has(key))
  if (rest.length > 0) sections.push({ id: 'other', title: copy.other, keys: rest })
  return sections
}

function optionsFor(lists: Json[], key: string) {
  const list = lists.find((item) => item.key === key)
  return ((list?.options as Json[]) ?? []).map((option) => ({
    code: String(option.code),
    label: textValue(option.labels, uiLanguage) || String(option.code),
  }))
}

function unitsFor(families: Json[], id: string) {
  const family = families.find((item) => item.id === id || item.key === id)
  return ((family?.units as Json[]) ?? []).map((unit) => String(unit.code))
}

function modelLanguages(defs: Json | undefined): string[] {
  const listed = ((defs?.languages as unknown[]) ?? []).map(String).filter(Boolean)
  return listed.length > 0 ? listed : ['en']
}

function Editor({
  fieldKey,
  kind,
  form,
  value,
  revertValue,
  languageDependent,
  languages,
  multiple,
  options,
  units,
  onCommit,
  onRevert,
  onRevertLanguage,
  readOnly = false,
}: {
  fieldKey: string
  kind: string
  form: string
  multiple: boolean
  languageDependent: boolean
  languages: string[]
  value: unknown
  revertValue: unknown
  options: Array<{ code: string; label: string }>
  units: string[]
  onCommit: (value: unknown) => Promise<string>
  onRevert: () => void
  onRevertLanguage: (language: string) => void
  readOnly?: boolean
}) {
  if (readOnly && !languageDependent) {
    return <input data-field="true" readOnly value={textValue(value)} title={textValue(value)} />
  }
  if (languageDependent) {
    const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : { en: textValue(value) }
    const saved = revertValue && typeof revertValue === 'object' && !Array.isArray(revertValue) ? (revertValue as Json) : { en: textValue(revertValue) }
    const cards = languages.length > 0 ? languages : ['en']
    return (
      <div className="langs">
        {cards.map((language) => (
          <label key={language} className="lang-row">
            <span className="lang-tag">{language}</span>
            <DetailCommitText
              value={textValue(record[language])}
              revertTo={textValue(saved[language])}
              multiline={form === 'long'}
              readOnly={readOnly}
              onCommit={(text) => onCommit({ ...record, [language]: text })}
              onRevert={() => onRevertLanguage(language)}
            />
          </label>
        ))}
      </div>
    )
  }
  if (multiple && Array.isArray(value) && kind !== 'value_list') {
    const items = value.map((item) => textValue(item))
    return (
      <div className="choices">
        {items.map((item) => <span key={item} className="meta-chip">{item}</span>)}
        <DetailCommitText
          value=""
          revertTo=""
          onCommit={async (text) => {
            const next = text.trim()
            if (!next) return ''
            return onCommit([...items, next])
          }}
          onRevert={onRevert}
        />
      </div>
    )
  }
  if (kind === 'object_ref') return <ObjectRefField value={value} onChange={(next) => { void onCommit(next) }} />
  if (kind === 'file_ref') return <FileField value={value} onChange={(next) => { void onCommit(next) }} />
  if (kind === 'value_list' && options.length > 0 && multiple) {
    const picked = Array.isArray(value) ? value.map(String) : []
    return (
      <div className="choices">
        {options.map((option) => {
          const on = picked.includes(option.code)
          return (
            <Button
              key={option.code}
              type="button"
              variant="ghost"
              className={on ? 'choice-chip on' : 'choice-chip'}
              aria-pressed={on}
              onClick={() => { void onCommit(on ? picked.filter((code) => code !== option.code) : [...picked, option.code]) }}
            >
              {option.label}
            </Button>
          )
        })}
      </div>
    )
  }
  if (kind === 'value_list' && options.length > 0) {
    const current = textValue(value)
    const currentLabel = options.find((option) => option.code === current)?.label ?? current
    return (
      <Select value={current || undefined} onValueChange={(code) => { void onCommit(code) }}>
        <SelectTrigger data-field="true" title={currentLabel}>
          <SelectValue placeholder={EMPTY_CELL} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.code} value={option.code}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }
  if (kind === 'boolean') {
    return <Switch data-field="true" checked={value === true} onCheckedChange={(checked) => { void onCommit(checked) }} />
  }
  if (kind === 'range') {
    const record = (value && typeof value === 'object' ? value : {}) as Json
    const saved = (revertValue && typeof revertValue === 'object' ? revertValue : {}) as Json
    return (
      <span className="measure">
        <DetailCommitText
          value={textValue(record.min)}
          revertTo={textValue(saved.min)}
          onCommit={(text) => onCommit({ ...record, min: text })}
          onRevert={onRevert}
        />
        <DetailCommitText
          value={textValue(record.max)}
          revertTo={textValue(saved.max)}
          onCommit={(text) => onCommit({ ...record, max: text })}
          onRevert={onRevert}
        />
        <UnitSuffix units={units} value={String(record.unit ?? units[0] ?? '')} onChange={(unit) => { void onCommit({ ...record, unit }) }} />
      </span>
    )
  }
  if (kind === 'number') {
    return (
      <DetailNumberMeasureField
        fieldKey={fieldKey}
        value={value}
        units={units}
        onChange={(next) => { void onCommit(next) }}
        onRevert={onRevert}
      />
    )
  }
  return (
    <DetailCommitText
      value={textValue(value)}
      revertTo={textValue(revertValue)}
      multiline={form === 'long' || (typeof value === 'string' && value.length > 80)}
      onCommit={(text) => onCommit(text)}
      onRevert={onRevert}
    />
  )
}

function UnitSuffix({ units, value, onChange }: { units: string[]; value: string; onChange: (unit: string) => void }) {
  if (units.length === 0) return null
  if (units.length === 1) return <span className="meta-chip">{units[0]}</span>
  return (
    <Select value={value || units[0]} onValueChange={onChange}>
      <SelectTrigger className="unit-suffix" data-field="true" aria-label={copy.unit}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {units.map((unit) => (
          <SelectItem key={unit} value={unit}>{unit}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function FileField({ value, onChange }: { value: unknown; onChange: (value: unknown) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const id = typeof value === 'string' ? value : ''
  const label = name || (id ? `${copy.file} ${id.slice(0, 8)}` : '')
  return (
    <div className="file-field">
      <input
        ref={input}
        className="file-input"
        type="file"
        data-testid="file-input"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (!file) return
          setName(file.name)
          onChange(crypto.randomUUID())
          event.target.value = ''
        }}
      />
      {label ? (
        <span data-testid="file-chip"><MetaChip>{label}</MetaChip></span>
      ) : (
        <span className="hint" data-testid="file-chip">{copy.noFile}</span>
      )}
      <Button type="button" variant="default" data-field="true" onClick={() => input.current?.click()}>
        {id ? copy.replaceFile : copy.chooseFile}
      </Button>
      {id ? (
        <Button
          type="button"
          variant="default"
          onClick={() => {
            setName('')
            onChange(null)
          }}
        >
          {copy.clearFile}
        </Button>
      ) : null}
    </div>
  )
}

function ObjectRefField({ value, onChange }: { value: unknown; onChange: (value: unknown) => void }) {
  const id = typeof value === 'string' ? value : ''
  const current = useQuery({
    queryKey: ['object-ref', id],
    queryFn: () =>
      batchGetObjects([id], { groups: true, fields: ['number', 'name', 'company_name'], languages: [uiLanguage] }).then(
        (rows) => rows[0] ?? null,
      ),
    enabled: /^[0-9a-f-]{36}$/i.test(id),
  })
  const label = current.data
    ? `${recordNumber(current.data.values as Json)} · ${recordTitle(current.data.values as Json, uiLanguage)}`
    : ''
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const found = useQuery({
    queryKey: ['ref-pick', q],
    queryFn: () => api.get('/v1/search', { params: { query: { q: q, per_page: 8, lang: uiLanguage } } }),
    enabled: open && q.trim().length > 1,
  })
  return (
    <div className="ref">
      <input
        data-testid="object-ref"
        data-field="true"
        value={open ? q : label}
        placeholder={copy.pickObject}
        onFocus={() => {
          setOpen(true)
          setQ('')
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(event) => setQ(event.target.value)}
      />
      {open && q.trim().length > 1 ? (
        <div className="ref-menu">
          {((found.data?.hits as Json[]) ?? []).map((hit) => {
            const doc = (hit.document as Json) ?? hit
            return (
              <Button
                type="button"
                variant="default"
                key={String(doc.id)}
                onMouseDown={(event) => {
                  event.preventDefault()
                  onChange(String(doc.id))
                  setOpen(false)
                }}
              >
                {String(doc.key)} · {catalogName(doc)}
              </Button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function GraphView({ session, view }: { session: PanesSession; view?: PanesView }) {
  const queryClient = useQueryClient()
  const objectGoneState = objectQueryGone(queryClient, session.objectId)
  const modelSource = String(view?.state?.source ?? '') === 'data_model'
  const catalogs = useCatalogsQuery(!modelSource)
  const catalogKeys = useMemo(
    () => (modelSource ? [] : (catalogs.data ?? []).flatMap((row) => (row.key ? [row.key] : []))),
    [modelSource, catalogs.data],
  )
  const catalogDefs = useQueries({
    queries: catalogKeys.map((key) => ({
      queryKey: ['definitions', key],
      queryFn: () => inCatalog(key, () => api.get('/v1/definitions')),
      staleTime: 60_000,
    })),
  })
  const defsByKey: Record<string, Json | undefined> = {}
  catalogKeys.forEach((key, index) => {
    defsByKey[key] = catalogDefs[index]?.data
  })
  const graphCatalogKey = activeCatalog()
  const defs = useQuery({
    queryKey: ['definitions', graphCatalogKey],
    queryFn: () => inCatalog(graphCatalogKey, () => api.get('/v1/definitions')),
    enabled: Boolean(graphCatalogKey),
  })
  const stats = useQuery({
    queryKey: ['stats'],
    queryFn: () => api.get('/v1/stats'),
    enabled: modelSource,
  })
  const graph = useQuery({
    queryKey: ['graph', session.objectId],
    queryFn: () => api.get('/v1/objects/{id}/graph', { params: { path: { id: session.objectId ?? '' } } }),
    enabled: Boolean(session.objectId) && !modelSource && !objectGoneState,
    ...objectFetchQueryOptions(),
  })
  const object = useQuery({
    queryKey: ['object', session.objectId],
    queryFn: async () => {
      const id = session.objectId ?? ''
      try {
        return await api.get('/v1/objects/{id}', { params: { path: { id } } })
      } catch (reason) {
        if (objectGone(reason)) markObjectGone(queryClient, id)
        throw reason
      }
    },
    enabled: Boolean(session.objectId) && !modelSource && !objectGoneState,
    ...objectFetchQueryOptions(),
  })
  const graphTypeKey = session.listType || (view?.state && typeof view.state === 'object' ? String((view.state as { type_key?: string }).type_key ?? '') : '')
  const graphCount = useQuery({
    queryKey: ['graph-type-count', graphTypeKey, graphCatalogKey],
    queryFn: () => {
      const params = new URLSearchParams({ per_page: '1', page: '1' })
      if (graphTypeKey) params.set('filter', `type_key:=${graphTypeKey}`)
      return inCatalog(graphCatalogKey, () => api.get('/v1/search', { params: { query: searchQuery(params) } }))
    },
    enabled: !modelSource && !session.objectId && Boolean(graphTypeKey) && Boolean(graphCatalogKey),
  })
  if (modelSource) {
    if (defs.isError || stats.isError) return <StateNote tone="error" title={copy.graphError} testId="graph" />
    if (!defs.data || !stats.data) return <StateNote tone="loading" title={copy.graphLoading} testId="graph" />
    return <GraphMap key="data-model" defs={defs.data} model={{ defs: defs.data, stats: stats.data }} />
  }
  const graphTypes = typeNames(defs.data, uiLanguage)
  const graphType = graphTypes.find((item) => item.key === graphTypeKey)
  if (!session.objectId) {
    if (graphType && graphCount.isSuccess && Number(graphCount.data?.found ?? 0) === 0) {
      return <StateNote tone="empty" title={copy.noTypeRowsYet.replace('{type}', graphType.plural)} testId="graph" />
    }
    return <StateNote tone="empty" title={emptyGraph(graphTypes, session.listType)} testId="graph" />
  }
  if (objectGone(object.error) || objectGoneState) {
    return <StateNote tone="empty" title={copy.objectDeleted} detail={copy.objectDeletedHint} testId="graph" />
  }
  if (object.isError && objectMissing(object.error)) {
    return <StateNote tone="empty" title={emptyGraph(graphTypes, session.listType)} testId="graph" />
  }
  if (graph.isError) {
    if (objectMissing(graph.error)) {
      return <StateNote tone="empty" title={emptyGraph(graphTypes, session.listType)} testId="graph" />
    }
    return <StateNote tone="error" title={copy.graphError} testId="graph" />
  }
  if (object.isError) return <StateNote tone="error" title={copy.graphError} testId="graph" />
  const peerDefsSettled = catalogs.isFetched && catalogKeys.every((_, index) => {
    const query = catalogDefs[index]
    return Boolean(query && (query.isSuccess || query.isError))
  })
  if (!graph.data || !object.data || !peerDefsSettled) return <StateNote tone="loading" title={copy.graphLoading} testId="graph" />
  return (
    <GraphMap
      data={graph.data}
      values={(object.data.values as Json) ?? {}}
      defs={defs.data}
      typeDefs={{ catalogs: catalogs.data ?? [], byKey: defsByKey }}
      onOpen={(id) => {
        if (id) session.setObjectId(id)
      }}
    />
  )
}

export function HistoryView({ session }: { session: PanesSession }) {
  const queryClient = useQueryClient()
  const objectId = session.objectId?.trim() || null
  const historyCatalogKey = activeCatalog()
  const defs = useQuery({
    queryKey: ['definitions', historyCatalogKey],
    queryFn: () => inCatalog(historyCatalogKey, () => api.get('/v1/definitions')),
    enabled: Boolean(historyCatalogKey),
  })
  const changes = useQuery({
    queryKey: ['history', objectId],
    queryFn: () => api.get('/v1/objects/{id}/changes', { params: { path: { id: objectId ?? '' } } }),
    enabled: Boolean(objectId),
  })
  const [open, setOpen] = useState<number | null>(null)
  const [travel, setTravel] = useState(false)
  const [seq, setSeq] = useState(0)
  const rows = [...(changes.data ?? [])].sort((left, right) => Number(right.seq) - Number(left.seq))
  const current = seq || Number(rows[0]?.seq ?? 0)
  const asOf = useQuery({
    queryKey: ['asof', objectId, current],
    queryFn: () => api.get('/v1/objects/{id}/as-of', { params: { path: { id: objectId ?? '' }, query: { seq: Number(current) } } }),
    enabled: Boolean(objectId && current && travel),
  })
  const rollback = useMutation({
    mutationFn: async ({ targetSeq, when }: { targetSeq: number; when: unknown }) => {
      const id = objectId ?? ''
      const result = await restoreHistoryVersion(id, targetSeq, defs.data)
      return { ...result, when }
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['definitions'] })
      void queryClient.invalidateQueries({ queryKey: ['proposals'] })
      void queryClient.invalidateQueries({ queryKey: ['objects'] })
      void queryClient.invalidateQueries({ queryKey: ['object'] })
      void queryClient.invalidateQueries({ queryKey: ['history'] })
      void queryClient.invalidateQueries({ queryKey: ['path-values'] })
      void queryClient.invalidateQueries({ queryKey: ['asof'] })
      if (result.kind === 'empty') {
        toast(copy.restoreAlreadyMatches)
        return
      }
      session.clearActivity?.()
      toast(copy.restoredVersionFrom.replace('{time}', relativeTime(result.when)))
    },
    onError: (reason: unknown) => {
      reportWriteError(reason)
      toast.error(historyRestoreErrorMessage(reason))
    },
  })
  const seqs = rows.map((row) => Number(row.seq)).sort((left, right) => left - right)
  const minSeq = seqs[0] ?? 0
  const maxSeq = seqs.at(-1) ?? 0
  if (!objectId) {
    return (
      <div data-testid="history">
        <StateNote tone="empty" title={copy.historyEmpty} testId="history-empty" />
      </div>
    )
  }
  if (objectQueryGone(queryClient, objectId)) {
    return (
      <div data-testid="history">
        <StateNote tone="empty" title={copy.objectDeleted} detail={copy.objectDeletedHint} testId="history-empty" />
      </div>
    )
  }
  if (changes.isError && (objectGone(changes.error) || objectMissing(changes.error))) {
    return (
      <div data-testid="history">
        <StateNote tone="empty" title={copy.historyEmpty} testId="history-empty" />
      </div>
    )
  }
  return (
    <div data-testid="history">
      <div className="history-head">
        <span className="hint">
          {changes.isPending
            ? copy.loading
            : `${formatCount(rows.length)} ${rows.length === 1 ? copy.oneChange : copy.manyChanges}`}
        </span>
        <Button
          type="button"
          variant="default"
          data-testid="time-travel"
          aria-pressed={travel}
          onClick={() => {
            setTravel((value) => {
              const next = !value
              if (next && maxSeq) setSeq(maxSeq)
              return next
            })
          }}
        >
          <HistoryIcon size={14} aria-hidden="true" />
          {copy.timeTravel}
        </Button>
        {travel ? (
          <Button type="button" variant="primary" data-testid="back-to-live" onClick={() => { setTravel(false); setSeq(maxSeq) }}>
            {copy.backToLive}
          </Button>
        ) : null}
      </div>
      {travel ? (
        <div className="history-asof">
          <span className="hint">{copy.asOf}</span>
          {rows.length > 0 ? (
            <Slider
              data-testid="as-of"
              min={minSeq}
              max={maxSeq === minSeq ? minSeq + 1 : maxSeq}
              step={1}
              disabled={maxSeq === minSeq}
              value={[Math.min(maxSeq === minSeq ? minSeq : maxSeq, Math.max(minSeq, current || maxSeq))]}
              onValueChange={([next]) => setSeq(nearestSeq(seqs, next ?? maxSeq))}
              aria-label={copy.asOf}
            />
          ) : null}
          <span data-testid="as-of-when"><MetaChip>{formatWhen(rows.find((row) => Number(row.seq) === current)?.at)}</MetaChip></span>
          <dl className="asof">
            {Object.entries((asOf.data?.values as Json | undefined) ?? {}).map(([key, value]) => (
              <div key={key}>
                <dt>{fieldLabel(defs.data, key)}</dt>
                <dd>{renderValue(value, key, defs.data)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      <TooltipProvider delayDuration={400} disableHoverableContent>
      <div className="timeline">
        {changes.isError ? (
          <StateNote
            tone="error"
            title={copy.historyError}
            detail={(changes.error as Error).message}
            testId="history-error"
          />
        ) : changes.isPending ? (
          <StateNote tone="loading" title={copy.loading} testId="history-loading" />
        ) : rows.length === 0 ? (
          <StateNote tone="empty" title={copy.historyEmpty} testId="history-empty" />
        ) : null}
        {!changes.isError && !changes.isPending ? rows.map((row) => {
          const at = Number(row.seq)
          const expanded = open === at
          const created = isCreate(row)
          return (
            <article
              key={String(row.seq)}
              className={expanded ? 'selected' : ''}
              data-active={expanded ? 'true' : undefined}
              onClick={() => setOpen(expanded ? null : at)}
            >
              <header className="history-line">
                <strong>{historyWho(row)}</strong>
                {created ? null : (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="icon"
                        size="icon"
                        className="history-restore"
                        data-testid="rollback"
                        aria-label={copy.restoreThisVersion}
                        disabled={rollback.isPending}
                        onClick={(event) => {
                          event.stopPropagation()
                          rollback.mutate({ targetSeq: rollbackTargetSeq(seqs, at), when: row.at })
                        }}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{copy.restoreThisVersion}</TooltipContent>
                  </Tooltip>
                )}
                <time dateTime={String(row.at ?? '')}>{relativeTime(row.at)}</time>
              </header>
              {created ? (
                <ul className="field-diff">
                  <li className="history-created">{copy.created}</li>
                </ul>
              ) : (
                <FieldDiff lines={diffLines(row.diff, defs.data)} compact />
              )}
              {expanded ? (
                <div className="history-actions" onClick={(event) => event.stopPropagation()}>
                  <Button
                    type="button"
                    variant="ghost"
                    data-testid="view-as-of"
                    onClick={() => {
                      setSeq(at)
                      setTravel(true)
                    }}
                  >
                    {copy.viewAsItWas}
                  </Button>
                </div>
              ) : null}
            </article>
          )
        }) : null}
      </div>
      </TooltipProvider>
    </div>
  )
}

export { DataModel } from './data-model'

const LANGS = ['sv', 'en', 'de']

function isLanguageMap(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  return keys.length > 0 && keys.every((key) => LANGS.includes(key))
}

function attributeBy(defs: Json | undefined, key: string) {
  return ((defs?.attributes as Json[]) ?? []).find((item) => String(item.id) === key || String(item.key) === key)
}

function fieldLabel(defs: Json | undefined, key: string) {
  if (key === '$groups') return copy.group
  const attribute = attributeBy(defs, key)
  return textValue(attribute?.labels, uiLanguage) || String(attribute?.key ?? key)
}

function nearestSeq(seqs: number[], value: number) {
  if (seqs.length === 0) return value
  return seqs.reduce((best, seq) => (Math.abs(seq - value) < Math.abs(best - value) ? seq : best))
}

function formatWhen(value: unknown) {
  return formatTimestamp(value)
}

function renderValue(value: unknown, field: string, defs: Json | undefined): ReactNode {
  if (value == null || value === '') return ''
  if (isLanguageMap(value)) {
    const present = LANGS.filter((language) => language in value && value[language] != null)
    return (
      <span className="lang-values">
        {present.map((language) => (
          <span key={language} className="lang-inline">
            <MetaChip>{language}</MetaChip>
            <span>{textValue(value[language], language)}</span>
          </span>
        ))}
      </span>
    )
  }
  const attribute = attributeBy(defs, field)
  const kind = (attribute?.kind as Json) ?? {}
  const kindType = String(kind.type ?? '')
  const attrKey = String(attribute?.key ?? field)
  if (Array.isArray(value)) {
    return (
      <span className="lang-inline">
        {value.map((item, index) => {
          const code = textValue(item)
          if (!code) return null
          if (kindType === 'value_list') {
            const list = String(kind.list ?? attrKey)
            return (
              <MetaChip key={`${code}-${index}`} tone={list === 'status' ? statusTone(code) : 'neutral'}>
                {optionLabel(defs, list, code, uiLanguage)}
              </MetaChip>
            )
          }
          return <MetaChip key={`${code}-${index}`}>{code}</MetaChip>
        })}
      </span>
    )
  }
  if (kindType === 'value_list') {
    const code = textValue(value)
    const list = String(kind.list ?? attrKey)
    return <MetaChip tone={list === 'status' ? statusTone(code) : 'neutral'}>{optionLabel(defs, list, code, uiLanguage)}</MetaChip>
  }
  if (field === 'type' || field === 'type_key' || attrKey === 'type' || attrKey === 'type_key') {
    return <MetaChip>{typeLabel(defs, textValue(value), uiLanguage)}</MetaChip>
  }
  if (kindType === 'file_ref' || kindType === 'object_ref') {
    const id = textValue(value)
    if (!id) return ''
    return <MetaChip>{kindType === 'file_ref' ? `${copy.file} ${id.slice(0, 8)}` : id.slice(0, 8)}</MetaChip>
  }
  if (kindType === 'date') {
    const text = textValue(value)
    return text ? <MetaChip>{text}</MetaChip> : ''
  }
  if (kindType === 'boolean') return <MetaChip>{value === true ? copy.yes : copy.no}</MetaChip>
  return textValue(value, uiLanguage)
}

export function JobHistory({ view }: { view: PanesView }) {
  const importFile = copy.importFile
  const types = useQuery({
    queryKey: ['job-types'],
    queryFn: () => api.get('/v1/job-types'),
  })
  const [key, setKey] = useState(String(view.state.type ?? ''))
  useEffect(() => {
    const first = types.data?.job_types[0]?.key
    if (!key && first) setKey(String(first))
  }, [types.data, key])
  const runs = useQuery({
    queryKey: ['jobs', key],
    queryFn: () => api.get('/v1/job-types/{key}/runs', { params: { path: { key: key } } }),
    enabled: Boolean(key),
  })
  const runRows = runs.data?.runs ?? []
  return (
    <div data-testid="jobs">
      <div className="toolbar">
        <Button type="button" variant="primary" data-testid="import-start" onClick={() => openImport()}>
          {importFile}
        </Button>
        {(types.data?.job_types ?? []).map((item) => (
          <Button
            key={String(item.key)}
            variant="default"
            aria-pressed={item.key === key}
            onClick={() => setKey(String(item.key))}
          >
            {jobTypeDisplayTitle(String(item.title))}
          </Button>
        ))}
      </div>
      {runs.isError ? (
        <StateNote tone="error" title={copy.jobsError} detail={(runs.error as Error).message} testId="jobs-error" />
      ) : runs.isPending ? (
        <StateNote tone="loading" title={copy.loading} testId="jobs-loading" />
      ) : runRows.length === 0 ? (
        <StateNote tone="empty" title={copy.noRuns} testId="jobs-empty" />
      ) : null}
      {!runs.isError && !runs.isPending ? runRows.map((row) => {
        const runTypeKey = String(row.type_key ?? key)
        const runTitle = jobTypeDisplayTitle(String(
          types.data?.job_types.find((item) => String(item.key) === runTypeKey)?.title ?? runTypeKey,
        ))
        return (
          <article key={String(row.id)} data-testid="job-run">
            <strong data-testid="job-run-title">{runTitle}</strong>{' '}
            <MetaChip tone={statusTone(String(row.status))}>{wireStatusLabel(String(row.status))}</MetaChip>{' '}
            {String(row.progress_done ?? '')}/{String(row.progress_total ?? '')}
            {row.log && String(row.log) !== 'synthetic run' ? ` ${String(row.log)}` : ''}
          </article>
        )
      }) : null}
    </div>
  )
}

function proposalStatusChip(status: string) {
  const label = wireStatusLabel(status)
  if (status === 'accepted' || status === 'discarded' || status === 'done') return label
  return <MetaChip tone={statusTone(status)}>{label}</MetaChip>
}

export function ProposalView({ session }: { session: PanesSession }) {
  const queryClient = useQueryClient()
  const openIds = useQuery({
    queryKey: ['proposals', 'open-review'],
    queryFn: fetchAllOpenProposalIds,
  })
  const proposalHistory = useQuery({
    queryKey: ['proposals', 'any'],
    queryFn: () => fetchProposalListPage(0, 1),
  })
  const proposal = useQuery({
    queryKey: ['proposal', session.proposalId],
    queryFn: () => api.get('/v1/proposals/{id}', { params: { path: { id: session.proposalId ?? '' } } }),
    enabled: Boolean(session.proposalId),
  })
  const reviewCatalogKey = activeCatalog()
  const defs = useQuery({
    queryKey: ['definitions', reviewCatalogKey],
    queryFn: () => inCatalog(reviewCatalogKey, () => api.get('/v1/definitions')),
    enabled: Boolean(reviewCatalogKey),
  })
  const [dropped, setDropped] = useState<string[]>([])
  const [error, setError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const proposalStatusRef = useRef<string | null>(null)
  useEffect(() => {
    setError('')
    setConfirmDiscard(false)
    proposalStatusRef.current = null
  }, [session.proposalId])
  useEffect(() => {
    setDropped([])
  }, [session.proposalId])
  useEffect(() => {
    if (session.proposalId) return
    const first = openIds.data?.[0]
    if (first) session.setProposalId(first)
  }, [openIds.data, session])
  useEffect(() => {
    if (!session.proposalId) {
      proposalStatusRef.current = null
      return
    }
    if (proposal.isPending) return
    const status = typeof proposal.data?.status === 'string' ? proposal.data.status : null
    if (!status) return
    const wasOpen = proposalStatusRef.current === 'open'
    if (wasOpen && status !== 'open') session.setProposalId(null)
    proposalStatusRef.current = status
  }, [proposal.data?.status, proposal.isPending, session, session.proposalId])
  const rows = (proposal.data?.rows as Json[]) ?? []
  const objectRows = rows.filter((row) =>
    String(row.status ?? '') === 'pending'
    && row.object_id
    && row.type_key !== 'model'
    && row.type_key !== 'assortment',
  )
  const loaded = useQueries({
    queries: objectRows.map((row) => {
      const objectId = String(row.object_id)
      return {
        ...objectFetchQueryOptions(),
        queryKey: ['object', objectId],
        queryFn: () => api.get('/v1/objects/{id}', { params: { path: { id: objectId } } }),
        enabled: Boolean(objectId) && !objectQueryUnavailable(queryClient, objectId),
        retry: (failureCount: number, error: unknown) => {
          if (objectReadUnavailable(error)) {
            markObjectUnavailable(queryClient, objectId, error)
            return false
          }
          return failureCount < 1
        },
      }
    }),
  })
  const objects = new Map(objectRows.map((row, index) => [String(row.object_id), loaded[index]?.data]))
  const deletedObjectIds = new Set(
    objectRows.flatMap((row, index) => {
      const objectId = String(row.object_id)
      if (objectQueryUnavailable(queryClient, objectId)) return [objectId]
      const error = loaded[index]?.error
      return error && objectReadUnavailable(error) ? [objectId] : []
    }),
  )
  const loadingObjects = loaded.some((query) => query.isLoading)
  const allTargetsUnavailable = objectRows.length > 0 && deletedObjectIds.size === objectRows.length
  const proposalStatus = typeof proposal.data?.status === 'string' ? proposal.data.status : null
  useEffect(() => {
    if (loadingObjects || !allTargetsUnavailable || !session.proposalId) return
    if (proposalStatus !== 'open') return
    const id = session.proposalId
    void discardProposalOnce(id, { auto: true, status: proposalStatus })
      .catch(() => undefined)
      .finally(() => {
        session.setProposalId(null)
        void queryClient.invalidateQueries({ queryKey: ['proposals'] })
        void queryClient.invalidateQueries({ queryKey: ['proposal'] })
      })
  }, [allTargetsUnavailable, loadingObjects, proposalStatus, queryClient, session, session.proposalId])
  const accept = useMutation({
    mutationFn: (body: { rows: string[]; patches: Record<string, Json> }) =>
      acceptProposal(session.proposalId ?? '', body),
    onSuccess: (result) => {
      const failed = failureLines(result)
      session.push(failed.length > 0 ? String(failed[0]?.detail ?? copy.validation) : copy.saved)
      setDropped([])
      setError('')
      void queryClient.invalidateQueries({ queryKey: ['proposals'] })
      void queryClient.invalidateQueries({ queryKey: ['proposal'] })
      void queryClient.invalidateQueries({ queryKey: ['object'] })
      void queryClient.invalidateQueries({ queryKey: ['objects'] })
            void queryClient.invalidateQueries({ queryKey: ['path-values'] })
    },
    onError: (reason: unknown) => {
      const message = reason instanceof Error ? reason.message : copy.validation
      setError(message)
      session.push(message)
      void queryClient.invalidateQueries({ queryKey: ['proposals'] })
      void queryClient.invalidateQueries({ queryKey: ['proposal'] })
    },
  })
  const discard = useMutation({
    mutationFn: () => api.post('/v1/proposals/{id}/discard', { params: { path: { id: session.proposalId ?? '' } } }),
    onSuccess: () => {
      session.push(copy.discard)
      setError('')
      session.setProposalId(null)
      void queryClient.invalidateQueries({ queryKey: ['proposals'] })
    },
    onError: (reason: unknown) => {
      const message = reason instanceof Error ? reason.message : copy.validation
      setError(message)
      session.push(message)
      void queryClient.invalidateQueries({ queryKey: ['proposals'] })
      void queryClient.invalidateQueries({ queryKey: ['proposal'] })
    },
  })
  if (!session.proposalId) {
    const loadingEmpty = openIds.isPending || proposalHistory.isPending
    const historyTotal = Number(proposalHistory.data?.total ?? proposalHistory.data?.proposals?.length ?? 0)
    const hasHistory = historyTotal > 0 || proposalHistory.isError
    return (
      <div data-testid="proposal">
        {loadingEmpty ? (
          <p className="muted" data-testid="proposal-loading">{copy.loadingProposal}</p>
        ) : (
          <p className="muted">{openIds.data?.length || hasHistory ? copy.proposalSelect : copy.noProposalsYet}</p>
        )}
      </div>
    )
  }
  if (proposal.data?.session_id) {
    return (
      <div data-testid="proposal">
        <ImportWorkspace
          sessionId={String(proposal.data.session_id)}
          onChanged={() => {
            session.push(copy.saved)
            void queryClient.invalidateQueries({ queryKey: ['proposals'] })
            void queryClient.invalidateQueries({ queryKey: ['proposal'] })
            void queryClient.invalidateQueries({ queryKey: ['objects'] })
          }}
          onGone={() => {
            session.setProposalId(null)
            void queryClient.invalidateQueries({ queryKey: ['proposals'] })
          }}
        />
      </div>
    )
  }
  const consequence = ((proposal.data?.consequence as Json | undefined)?.lines as unknown[] | undefined)?.map(String) ?? []
  const proposalStale = Boolean(proposal.data?.stale)
  const hasPendingRows = rows.some((row) => row.status === 'pending')
  const proposalLoading = proposal.isPending
  const targetsDeleted = deletedObjectIds.size > 0
  const discardDisabled = accept.isPending || discard.isPending || !hasPendingRows
  const bulkHidden = targetsDeleted
  const droppedIds = new Set(dropped)
  const saveAll = () => {
    accept.mutate(acceptSelection(rows, objects, defs.data, droppedIds))
  }
  const requestDiscard = () => {
    if (discardDisabled) return
    setConfirmDiscard(true)
  }
  const confirmDiscardProposal = () => {
    setConfirmDiscard(false)
    discard.mutate()
  }
  return (
    <div data-testid="proposal">
      <div className="toolbar">
        <strong>{proposalDisplayTitle(String(proposal.data?.title ?? ''))}</strong>
        {proposal.data ? <span className="muted" data-testid="source-badge">{sourceLabel(proposal.data)}</span> : null}
        {proposal.data?.status ? proposalStatusChip(String(proposal.data.status)) : null}
        {proposalStale ? <span className="meta-chip" data-testid="proposal-stale">{copy.proposalStale}</span> : null}
        {proposal.data?.agent_run_id ? (
          <Button
            type="button"
            variant="ghost"
            data-testid="proposal-open-agent"
            onClick={() => {
              const runId = String(proposal.data?.agent_run_id ?? '')
              if (!runId) return
              void fetchAgentRun(runId).then((run) => requestOpenAgent(run)).catch((reason: unknown) => {
                setError(reason instanceof Error ? reason.message : copy.validation)
              })
            }}
          >
            {copy.openAgent}
          </Button>
        ) : null}
        {bulkHidden ? null : (
          <ProposalBulkActions
            status={proposal.data?.status}
            rows={rows}
            loading={proposalLoading}
            stale={proposalStale && hasPendingRows}
            saveDisabled={loadingObjects || accept.isPending || discard.isPending || proposalStale || !hasPendingRows || targetsDeleted}
            discardDisabled={discardDisabled}
            saveVariant={hasPendingRows ? 'primary' : 'default'}
            onSave={saveAll}
            onDiscard={requestDiscard}
          />
        )}
        <DiscardProposalDialog
          open={confirmDiscard}
          title={String(proposal.data?.title ?? '')}
          lines={consequence}
          busy={discard.isPending}
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={confirmDiscardProposal}
        />
        {error ? <p className="error" data-testid="proposal-error">{error}</p> : null}
        {consequence.length > 0 && session.proposalId ? (
          <Button type="button" variant="default" onClick={() => publishProposal(session.proposalId ?? '')}>{copy.reviewChange}</Button>
        ) : null}
      </div>
      {consequence.length > 0 ? (
        <ul className="proposal-tree" data-testid="proposal-tree">
          {consequence.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {targetsDeleted ? (
        <StateNote tone="empty" title={copy.objectDeleted} detail={copy.objectDeletedHint} testId="proposal-target-deleted" />
      ) : null}
      {rows.map((row) => (
        <SuggestionCard
          key={String(row.id)}
          row={row}
          targetDeleted={deletedObjectIds.has(String(row.object_id))}
          current={deletedObjectIds.has(String(row.object_id))
            ? {}
            : ((objects.get(String(row.object_id))?.values as Json | undefined) ?? {})}
          defs={defs.data}
          dropped={droppedIds}
          onToggle={(lineId) =>
            setDropped((current) =>
              current.includes(lineId) ? current.filter((id) => id !== lineId) : [...current, lineId],
            )
          }
        />
      ))}
    </div>
  )
}

type ProposalRow = { id: string; title: string; source: string; status: string; changes: string; by: string; created: string }

/** Every proposal in the standard table. Picking a row opens it in the Proposal view. */
export function ProposalListView({ session }: { session: PanesSession }) {
  const [filter, setFilter] = useState('')
  const list = useProposalListInfinite()
  const total = Number(list.data?.pages[0]?.total ?? 0)
  const rows: ProposalRow[] = (list.data?.pages ?? []).flatMap((page) => ((page.proposals as Json[] | undefined) ?? [])).map((row) => {
    const counters = row.counters as Json | undefined
    return {
      id: String(row.id),
      title: proposalDisplayTitle(String(row.title)),
      source: sourceLabel(row),
      status: String(row.status),
      changes: counters
        ? copy.proposalCounters
            .replace('{newCount}', String(Number(counters.new ?? 0)))
            .replace('{changed}', String(Number(counters.changed ?? 0)))
            .replace('{failed}', String(Number(counters.failed ?? 0)))
        : row.row_count != null ? copy.proposalRowCount.replace('{count}', String(Number(row.row_count))) : '',
      by: String(row.actor_name ?? ''),
      created: row.created_at ? relativeTime(String(row.created_at)) : '',
    }
  })
  const columns: Array<StandardColumn<ProposalRow>> = [
    { id: 'title', header: copy.columnProposal, type: 'readonly', truncate: true, width: 280, read: (row) => row.title },
    { id: 'source', header: copy.columnSource, type: 'readonly', truncate: true, width: 130, read: (row) => row.source },
    {
      id: 'status',
      header: copy.status,
      type: 'readonly',
      width: 110,
      read: (row) => row.status,
      display: (row) => proposalStatusChip(row.status),
    },
    { id: 'changes', header: copy.columnChanges, type: 'readonly', truncate: true, width: 240, read: (row) => row.changes },
    { id: 'by', header: copy.columnBy, type: 'readonly', truncate: true, width: 160, read: (row) => row.by },
    { id: 'created', header: copy.created, type: 'readonly', truncate: true, width: 130, read: (row) => row.created },
  ]
  const shown = rows.length
  return (
    <StandardEditableTable
      testId="proposal-list"
      columns={columns}
      rows={rows}
      editable={false}
      loading={list.isPending}
      emptyLabel={copy.noProposalsYet}
      filterValue={filter}
      onFilterChange={setFilter}
      activeRowId={session.proposalId}
      onActivateRow={(row) => {
        session.setProposalId(row.id)
        if (row.status === 'open') return
        void api.get('/v1/proposals/{id}', { params: { path: { id: row.id } } })
          .then((body) => {
            const runId = String((body as Json).agent_run_id ?? '')
            if (!runId) return
            return fetchAgentRun(runId).then((run) => requestOpenAgent(run))
          })
          .catch(() => undefined)
      }}
      getRowTestId={(row) => `proposal-row-${row.id}`}
      belowBar={
        total > 0 ? (
          <div className="proposal-list-footer toolbar-actions" data-testid="proposal-list-footer">
            <span className="row-count" data-testid="proposal-list-shown">
              {copy.proposalsShown.replace('{shown}', String(shown)).replace('{total}', String(total))}
            </span>
            {shown < total ? (
              <Button
                type="button"
                variant="default"
                data-testid="proposal-list-more"
                disabled={list.isFetchingNextPage}
                onClick={() => { void list.fetchNextPage() }}
              >
                {copy.loadMore}
              </Button>
            ) : null}
          </div>
        ) : null
      }
    />
  )
}
function modelOpLabel(op: string) {
  if (op === 'upsert_catalog' || op === 'delete_catalog') return copy.catalog
  if (op === 'add_members') return copy.modelOpAddMembers
  if (op === 'remove_members') return copy.modelOpRemoveMembers
  return op
}

function membershipSummary(row: Json): string {
  const patch = row.patch
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return ''
  const record = patch as Json
  const op = String(record.op ?? '')
  if (op !== 'add_members' && op !== 'remove_members') return ''
  const summary = typeof record.summary === 'string' ? record.summary.trim() : ''
  return summary || String(row.object_key ?? '')
}

function SuggestionCard({
  row,
  current,
  defs,
  dropped,
  onToggle,
  targetDeleted = false,
}: {
  row: Json
  current: Json
  defs: Json | undefined
  dropped: Set<string>
  onToggle: (lineId: string) => void
  targetDeleted?: boolean
}) {
  const model = row.type_key === 'model' || row.type_key === 'assortment'
  const membership = membershipSummary(row)
  const lines = model ? [] : suggestionLines(current, row.patch, defs)
  const pending = row.status === 'pending'
  return (
    <article className="suggestion-card" data-testid="suggestion-card">
      <h3>
        {model ? <span>{modelOpLabel(String((row.patch as Json | undefined)?.op ?? row.type_key ?? 'model'))}</span> : String(row.object_key ?? row.object_id)}
        {' '}
        {row.status === 'pending' || row.conflict
          ? <MetaChip tone={statusTone(String(row.conflict ? 'conflict' : row.status))}>{row.conflict ? copy.conflict : wireStatusLabel(String(row.status))}</MetaChip>
          : <span className="muted">{wireStatusLabel(String(row.status))}</span>}
        {!model && row.object_id ? (
          <Button
            type="button"
            variant="ghost"
            data-testid="open-draft-in-table"
            onClick={() => {
              window.dispatchEvent(new CustomEvent('braian-open-draft', {
                detail: {
                  objectId: String(row.object_id),
                  typeKey: String(row.type_key ?? ''),
                  viewType: 'object_table',
                },
              }))
            }}
          >
            {copy.openDraftInTable}
          </Button>
        ) : null}
      </h3>
      {membership ? <p data-testid="membership-summary">{membership}</p> : null}
      {lines.map((line) => {
        const id = `${String(row.id)}:${line.id}`
        const rejected = dropped.has(id)
        return (
          <div key={id} className="suggestion-field" data-testid="suggestion-field" data-line={line.id}>
            <FieldDiff lines={[line]} />
            {pending && !targetDeleted ? (
              <>
                <Button type="button" variant="default" data-testid="accept-field" aria-pressed={!rejected} onClick={() => (rejected ? onToggle(id) : undefined)}>{copy.acceptField}</Button>
                <Button type="button" variant="default" data-testid="reject-field" aria-pressed={rejected} onClick={() => (rejected ? undefined : onToggle(id))}>{copy.rejectField}</Button>
              </>
            ) : null}
          </div>
        )
      })}
    </article>
  )
}

function acceptSelection(
  rows: Json[],
  objects: Map<string, Json | undefined>,
  defs: Json | undefined,
  dropped: Set<string>,
): { rows: string[]; patches: Record<string, Json> } {
  const ids: string[] = []
  const patches: Record<string, Json> = {}
  for (const row of rows) {
    if (row.status !== 'pending') continue
    const id = String(row.id)
    ids.push(id)
    if (row.type_key === 'model' || row.type_key === 'assortment') continue
    const current = (objects.get(String(row.object_id))?.values as Json | undefined) ?? {}
    const lines = suggestionLines(current, row.patch, defs)
    if (lines.length === 0) continue
    const kept = lines.filter((line) => !dropped.has(`${id}:${line.id}`))
    if (kept.length === lines.length) continue
    patches[id] = kept.length === 0 ? { values: {} } : { values: valuesFromKept(current, proposedValues(row.patch), lines, kept) }
  }
  return { rows: ids, patches }
}

