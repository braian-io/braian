import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { objectKeyFromValues, publicToken, resolvePublicToken } from './url-public'
import { parseUrlState } from './url-state'
import { urlObjectTypeKey, useReadableUrl } from './use-readable-url'
import { ImportMappingsView } from './import/mappings-view'
import { CatalogsView } from './catalogs/views'
import { flushSync } from 'react-dom'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, File, Folder, FolderOpen, Plus } from 'lucide-react'
import { useAppChromeTopRef } from './app-chrome-insets'
import { StatusBar, useOnline } from './status-bar'
import { isConnected, type LiveState } from './status-message'
import { setAgentLiveConnected } from './agent-poll'
import { TrashTable } from './trash-table'
import { openTrashTableEvent, requestOpenTrashTable } from './trash-runs'
import { ChannelsView } from './channels-view'
import { ChannelsHost } from './channels-host'
import { openChannelsTableEvent } from './channels-runs'
import { ActivityView } from './activity-view'
import { ActivityHost } from './activity-host'
import { openActivityViewEvent } from './activity-runs'
import { openImportMappingsEvent } from './import/open-mappings'
import { DeleteObjectsHost } from './delete-objects-dialog'
import { requestDeleteObjects } from './delete-objects'
import { UserMenu } from './user-menu'
import { CatalogSelector } from './catalog-selector'
import { ApiError, api, freeObject, jsonRecord, keepaliveJsonPut, operationId, recordTitle, textValue, type Json } from './api'
import { AssortmentList, SelectionHost } from './assortments'
import { humanizeLive, liveOperation, objectIdFromLive } from './activity'
import { isListPreview, loadObjectDetail, objectQueryStaleTime } from './object-list-preview'
import { clearObjectGone, markObjectGone, objectFetchQueryOptions } from './object-gone'
import { useObjectLand } from './use-object-land'
import { ImportScreen } from './import/view'
import { dropImportFiles, onImportLive, openImport, resumeImport, setImportCatalog, setImportDrag } from './import/controller'
import { importRefreshesObjects, isFileDrag } from './import/model'
import { SearchRefresh, invalidateLiveSearch, liveScopeFromEvent } from './live-refresh'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { Toaster } from './components/ui/sonner'
import { announce } from './shortcut-tip'
import { workspaceDisplayName } from './demo-labels'
import { WorkspaceDock } from './dock'
import { flashObject } from './flash'
import { structureCaption } from './graph-scene'
import { BulkWriteConfirm } from './bulk-write'
import { tableCopyConfirmMessage, tableCopyNeedsConfirm } from './table-copy-resolve'
import { dropReparents, groupKeyFromLabel } from './group-tree'
import { endLinkDrag, linkDragActive, linkDragMime, linkDragPayload, linkDragTypeKeys, readLinkDrag, setLinkDragHint, takeLinkDragMatchingIdsResolver } from './link-drag'
import { applyObjectWrite } from './object-write'
import {
  commitTreeDrop,
  type GroupPatchValue,
  loadTreeDropTargets,
  treeDropDecision,
  treeDropFailureMessage,
  treeDropVerb,
  type TreeDropMode,
} from './tree-drop'
import { publishProposal } from './proposal-bus'
import { useProposalFocus } from './proposal-focus'
import { formatCount, formatTimestamp } from './format'
import { formatBatchLogLine } from './batch-log'
import { toast } from 'sonner'
import { reportWriteError, writeErrorMessage } from './write-error'
import { copyText } from './clipboard'
import {
  clearQueuedOpenTypeView,
  peekQueuedOpenTypeView,
  queueOpenTypeView,
  takeQueuedOpenTypeView,
} from './open-type-view-queue'
import { bindUiLocaleUser, copy, hydrateUiLocale, getUiLocale, setUiLocale, useUiLocale, type UiLocale } from './i18n'
import { agentDockShare, applyLayoutCommand, findTabs, focusView, migrateLayout, views as layoutViews, type LayoutDoc, type Place } from './layout'
import { cloneObjectTableView, draftTypeRef, objectTableForTypeToken, objectTableTemplateForType, objectTableViewForPeerRetarget, objectTableViewForType } from './open-type-view'
import { ConsequenceHost } from './consequence'
import { ModelDraftHost } from './model-draft-ui'
import { ModelTableBeforeUnload } from './model-table-beforeunload'
import { layoutCommandLeavesTypeAttributes, layoutLeavesTypeAttributes } from './model-table-draft-nav'
import { ModelTableLeaveDialog } from './model-table-leave-dialog'
import { tryModelTableLeave } from './model-table-draft'
import { stashModelPaneNotice } from './model-pane-notice'
import { clearModelTableDraftsForWorkspace, pruneModelTableDraftStorage } from './model-table-draft-storage'
import { modelDraftDiscardSignalKey, modelTableDraftRemoteNotice } from './model-table-draft-cross-tab'
import { stageModel } from './model-stage'
import { AttributeDefinitions } from './attribute-definitions'
import { ModelTableView } from './model-tables'
import { clearQueuedViewType, peekQueuedViewType } from './attribute-actions'
import { OPEN_MODEL_TYPE } from './model-type-open'
import { FeedbackDialog } from './feedback-dialog'
import { ConfigApplyDialog } from './config-apply-dialog'
import { detectConfigFiles } from './config-drop'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import { installClientLog } from './feedback-log'
import { prepareFeedbackCapture, type FeedbackCapture } from './feedback'
import { AgentPresence } from './agent-presence'
import { AgentView } from './agent-view'
import { AgentsTable } from './agents-table'
import { pickEmptyComposeRun } from './agent-compose'
import { agentDockTabSessionLabel, agentRunPrompt, agentRunsForWorkspace, agentRunsToRestoreInLayout, backToMySessionEvent, composeAgentRun, fetchAgentRun, listAgentRuns, openAgentEvent, openAgentRunById, openAgentsTableEvent, parseAgentRunParam, patchAgentRun, requestBackToMySession, showAgentSessionEvent, takeOverAgentRun, type AgentMessage, type AgentRunSummary } from './agent-runs'
import { agentSessionLayout, controllingAgentRuns, holdLayoutFlush, layoutFlushHeld, layoutSaveBlocked, agentMarkerViewIds, setViewingAgentRun, subscribeViewingAgent, viewingAgentRunId } from './agent-session'
import { CommandPalette } from './palette'
import { armPaletteQueryBuffer, disarmPaletteQueryBuffer } from './palette-query-buffer'
import { focusAfterMenuTab, focusMenuItem } from './menu-keyboard'
import { SharedContextMenuHost, prefersNativeContextMenu } from './shared-context-menu'
import { StateNote } from './states'
import { requestNewSelection } from './assortment-filter'
import { dispatchColumnMove } from './column-move'
import { dispatchUi } from './ui-bus'
import { registerCommandRunner, runCommand } from './command-registry'
import { writeClipboardText } from './lib/clipboard'
import {
  nativeWorkspaceViews,
  sharedViewOwnerLabel,
  takeOpenSharedView,
  viewCanEdit,
  viewShareUrl,
  viewsForLayout,
} from './view-share'
import { useShortcutBindings } from './shortcut-bindings'
import { setAiMode } from './ai-mode'
import { LinkDropHost } from './link-drop'
import { HelpDialog } from './help-dialog'
import { registerModelCommandRunners } from './model-commands'
import { createWorkspaceFromTemplate, typeWorkspaceTemplate, workspaceTemplates } from './templates'
import { missingTypeWorkspaces, orderWorkspaces, typeKeyFromShare, typeShareToken } from './type-workspaces'
import {
  openWorkspaceAfterRefetch,
  readActiveWorkspaceId,
  resolveActiveWorkspaceId,
  writeActiveWorkspaceId,
} from './active-workspace'
import {
  healAgentDockLayout,
  planTypeWorkspaceAgentView,
  withPlannedAgentViews,
  type AgentDockHealOptions,
  type AgentViewCreate,
} from './agent-layout-migrate'
import { REQUEST_ASK_AGENT, type AskAgentRequest } from './ask-agent'
import { decideAgentToggle } from './agent-chat-toggle'
import { requestDetailFieldFlush } from './detail-autosave'
import { cachedDefinitions, loadDefinitions } from './definitions-cache'
import { captureAgentOpener, consumeAgentFocusRelease, restoreAgentFocus, restoreRememberedFocusIfLost, type AgentFocusRequest } from './agent-focus'
import { finishLayoutSave, noteLayoutEdit, saveVersionedLayout } from './layout-save'
import { readViewClock, recordViewClock, syncViewClocksFromViews } from './view-save-clock'
import { createViewKeySaver, saveViewChange, viewStateRecord } from './view-state-save'
import { acknowledgeWriteError } from './write-status'
import {
  healCatalogsWorkspace,
  healDataModelWorkspace,
  dropUnknownViewTypes,
  healLayoutDocument,
  isDataModelWorkspace,
  isCatalogsWorkspace,
  isKnownViewType,
  layoutHasMissingViews,
  layoutHealNeeded,
  migrateLegacyModelViews,
} from './model-workspace-migrate'
import { ModelRevisionReloadBanner, emitModelLiveEvent } from './model-reload-banner'
import { isModelLiveEvent, modelRevisionFromDefinitions } from './model-revision-watch'
import { persistWorkspaceMigration } from './workspace-migration-persist'
import { commandPlaceholder, displayViewTitle, migrateSavedWorkspace, singularOf, typeNames, typeNamesFromSets, typeOfView } from './type-labels'
import { workspaceTabLabel } from './demo-labels'
import { uiTypeLanguage } from './view-titles'
import {
  applyPeerSource,
  applyTypeSource,
  buildSourcePin,
  defaultPeerLinkType,
  isSourceLocked,
  peerRowSelectionCaption,
  peerSourceLabel,
  peerSourceOf,
  sourcePinOf,
  viewSourceLabel,
  withSourceLock,
} from './view-source'
import { objectTablesToAutoLinkToTree } from './structure-tree-link'
import { entityTypesForStructure, showEntityTypeMenuLabel } from './structure-tree-show'
import {
  findStructureTreeView,
  resolveStructureOpenTarget,
  structureTreeBackfillState,
  structureTreeViewState,
  structureTreeViewTitle,
  treeSelectedGroup,
} from './structure-tree-view'
import { useDetailFollow } from './detail-follow'
import { activeCatalog, bindCatalog, catalogFitsWorkspaceType, catalogKeyOf, fallbackCatalogIdForWorkspace, inCatalog, isTypeId, overlaySessionCatalog, sessionCatalogId, setSessionCatalogId, tableCatalogKey, workspaceCatalogRef } from './catalog-scope'
import { useCatalogIdToKey, useCatalogNamesById, useCatalogsQuery } from './catalog-list'
import { onUi } from './ui-bus'
import {
  panesFromCatalog,
  publishFrame,
  publishMarked,
  publishTreeNode,
  readSelection,
  readTreeNode,
  readUiContext,
  subscribeUiSelections,
  uiSelectionVersion,
  type UiContextSnapshot,
} from './ui-context'
import {
  LAYOUT_ENVIRONMENT,
  canonicalDoc,
  editsArePersonal,
  layoutStorageKey,
  migrateDoc,
  readLayoutStore,
  reconcileLayout,
  writeLayoutStore,
  type ServerLayout,
} from './workspace-doc'
import {
  ClassAttributes,
  DataModel,
  GraphView,
  HistoryView,
  JobHistory,
  ObjectDetail,
  ObjectTable,
  ProposalView,
  ProposalListView,
} from './panes'

type View = {
  id: string
  type: string
  title: string
  pane?: string
  position?: number
  state: Json
  updated_at?: string | null
  workspace_id?: string
  owner_id?: string
  owner_name?: string
  visibility?: string
  shared?: boolean
  can_edit?: boolean
  share_token?: string | null
}

/** StructureTree saves the chosen group without taking the view saver as a prop. */
let persistTreeSelection: (view: View, structureKey: string, groupKey: string) => void = () => {}
type ListedWorkspace = { id: string; name: string; locked?: boolean; share_token?: string | null; layout?: Json | null; owner_id?: string }
type Workspace = { id: string; name: string; locked: boolean; share_token?: string | null; layout: Json; owner_id?: string; catalog?: { catalogId?: string } | null; views?: View[] | null }

function viewRows<T>(views: readonly T[] | null | undefined): T[] {
  return views ? [...views] : []
}

function agentRunIdFromView(views: View[], viewId: string): string {
  const view = views.find((item) => item.id === viewId)
  return String(view?.state?.run_id ?? '')
}
type Me = {
  email?: string
  role: string
  display_name?: string
  handle?: string
  user_id?: string
  feedback?: boolean
}
type Session = {
  group: string | null
  objectId: string | null
  proposalId: string | null
  language: string
  activity: string[]
  setGroup: (value: string | null) => void
  setObjectId: (value: string | null) => void
  objectAllowDeleted: boolean
  setObjectAllowDeleted: (value: boolean) => void
  openTrashObject: (id: string) => void
  setProposalId: (value: string | null) => void
  listType: string | null
  workspaceType?: string
  setListType: (value: string | null) => void
  push: (line: string) => void
  clearActivity: () => void
  openWorkspace: (id: string) => void
  openTypeView: (typeId: string) => void
  openStructureView: (structureKey: string, placement?: { zone: 'center' | 'right'; target?: string }) => void
  showEntityTypeFromTree: (typeId: string, treeViewId: string) => void
  workspaceId: string | null
  userId: string
}

function readStore<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeStore(key: string, value: unknown) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(key, JSON.stringify(value))
}

let layoutStamp = 0

/** Later view switches must beat a layout save that is still in flight. */
function stampedLayout(document: LayoutDoc) {
  const now = Date.now()
  layoutStamp = now > layoutStamp ? now : layoutStamp + 1
  return freeObject({ ...document, clientSavedAt: layoutStamp })
}

const layoutCommands = new Set([
  'open_view', 'move_view', 'split', 'resize', 'swap', 'focus',
  'move_view_left', 'move_view_right', 'move_view_up', 'move_view_down',
  'zoom', 'close_view', 'get_layout', 'reset_layout',
  'ui.open_view', 'ui.place', 'ui.link',
])

const NO_FILES: File[] = []

function layoutCommand(name: string) {
  return layoutCommands.has(name)
}

function WorkspaceTabMenu({
  x,
  y,
  locked,
  last,
  canShare,
  onToggleLock,
  onCopyShare,
  onDelete,
}: {
  x: number
  y: number
  locked: boolean
  last: boolean
  canShare: boolean
  onToggleLock: () => void
  onCopyShare: () => void
  onDelete: () => void
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const deleteTitle = locked ? copy.deleteWorkspaceLocked : last ? copy.deleteWorkspaceLast : copy.deleteWorkspace
  const items = [
    { id: 'lock', testId: 'workspace-lock', label: locked ? copy.unlockWorkspace : copy.lockWorkspace, disabled: false, title: undefined as string | undefined, onClick: onToggleLock },
    ...(canShare ? [{ id: 'share', testId: 'workspace-share', label: copy.copyShare, disabled: false, title: undefined as string | undefined, onClick: onCopyShare }] : []),
    { id: 'delete', testId: 'workspace-delete', label: copy.deleteWorkspace, disabled: locked || last, title: deleteTitle, onClick: onDelete },
  ]
  const [highlighted, setHighlighted] = useState(items.findIndex((item) => !item.disabled))

  const focusAt = (index: number, keyboard: boolean) => {
    const enabled = items.flatMap((item, itemIndex) => (item.disabled ? [] : [itemIndex]))
    if (enabled.length === 0) return
    const next = enabled.includes(index) ? index : enabled[0]!
    setHighlighted(next)
    const button = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[next]
    focusMenuItem(button, keyboard)
  }

  useEffect(() => {
    focusAt(highlighted, false)
    // Focus the first enabled item once, when the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabled = items.flatMap((item, itemIndex) => (item.disabled ? [] : [itemIndex]))
    if (enabled.length === 0) return
    const at = Math.max(0, enabled.indexOf(highlighted))
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      const next = event.key === 'Home'
        ? enabled[0]!
        : event.key === 'End'
          ? enabled[enabled.length - 1]!
          : event.key === 'ArrowDown'
            ? enabled[(at + 1) % enabled.length]!
            : enabled[(at - 1 + enabled.length) % enabled.length]!
      focusAt(next, true)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      const item = items[highlighted]
      if (item && !item.disabled) item.onClick()
    }
  }

  return (
    <div
      ref={menuRef}
      className="menu"
      style={{ left: x, top: y }}
      data-testid="workspace-menu"
      role="menu"
      aria-label={copy.workspaceMenu}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {items.map((item, index) => (
        <Button
          key={item.id}
          type="button"
          variant="default"
          role="menuitem"
          tabIndex={-1}
          data-testid={item.testId}
          data-highlighted={index === highlighted ? '' : undefined}
          disabled={item.disabled}
          title={item.title}
          onMouseEnter={() => {
            if (item.disabled) return
            focusAt(index, false)
          }}
          onClick={() => {
            if (item.disabled) return
            item.onClick()
          }}
        >
          {item.label}
        </Button>
      ))}
    </div>
  )
}

export function Shell() {
  const appBarRef = useRef<HTMLElement>(null)
  useAppChromeTopRef(appBarRef)
  const queryClient = useQueryClient()
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const navigate = useNavigate()
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get('/v1/me'), retry: false })
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const themeRef = useRef(theme)
  themeRef.current = theme
  const uiLocale = useUiLocale()
  const userIdRef = useRef('')
  userIdRef.current = me.data?.user_id ?? ''
  useEffect(() => {
    hydrateUiLocale()
  }, [])
  useEffect(() => {
    const id = me.data?.user_id
    if (id) bindUiLocaleUser(id)
  }, [me.data?.user_id])
  useEffect(() => {
    document.documentElement.lang = uiLocale
  }, [uiLocale])
  const signOutRef = useRef<() => void>(() => {})
  const [booted, setBooted] = useState(false)
  const [signedOut, setSignedOut] = useState(false)
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const [group, setGroup] = useState<string | null>(null)
  const [objectId, setObjectId] = useState<string | null>(null)
  /** Peer catalog sync runs once per opened object id, not when workspace catalog changes underneath. */
  const peerCatalogSyncedObjectId = useRef<string | null>(null)
  /** One-shot object to keep when opening a draft switches the active list. */
  const detailHoldRef = useRef<string | null>(null)
  const [objectAllowDeleted, setObjectAllowDeleted] = useState(false)
  const [listType, setListType] = useState<string | null>(null)
  const [proposalId, setProposalId] = useState<string | null>(null)
  const [logText, setLogText] = useState('')
  const [liveState, setLiveState] = useState<LiveState>('connecting')
  const liveStateRef = useRef<LiveState>('connecting')
  liveStateRef.current = liveState
  const [streamEpoch, setStreamEpoch] = useState(0)
  const online = useOnline()
  useEffect(() => {
    setAgentLiveConnected(isConnected(online, liveState))
  }, [online, liveState])
  const [paletteMode, setPaletteMode] = useState<null | 'list' | 'ai' | 'fields'>(null)
  /** Bumped on every Ctrl+K / palette:search so list opens at root even if mode was already list. */
  const [paletteEpoch, setPaletteEpoch] = useState(0)
  const [fieldsEditColumnId, setFieldsEditColumnId] = useState<string | null>(null)
  const fieldsOpenerRef = useRef<HTMLElement | null>(null)
  const sourceLabelPickerOpenRef = useRef(false)
  useEffect(() => {
    setAiMode(paletteMode === 'ai')
    return () => setAiMode(false)
  }, [paletteMode])
  useEffect(() => {
    if (paletteMode !== 'fields') fieldsOpenerRef.current = null
  }, [paletteMode])
  useEffect(() => {
    const close = () => setPaletteMode(null)
    window.addEventListener('braian-close-palette', close)
    return () => window.removeEventListener('braian-close-palette', close)
  }, [])
  useEffect(() => {
    const onFields = (event: Event) => {
      const detail = (event as CustomEvent<{ editColumnId?: string | null }>).detail
      fieldsOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setFieldsEditColumnId(detail?.editColumnId ?? null)
      setPaletteMode('fields')
      window.setTimeout(() => {
        document.querySelector<HTMLInputElement>('[data-testid="fields-mode-input"]')?.focus()
      }, 0)
    }
    window.addEventListener('braian-fields-palette', onFields)
    return () => window.removeEventListener('braian-fields-palette', onFields)
  }, [])

  const [paletteStartAddView, setPaletteStartAddView] = useState(false)
  const [paletteStartSelectSource, setPaletteStartSelectSource] = useState(false)
  const [paletteSourceTargetViewId, setPaletteSourceTargetViewId] = useState<string | null>(null)
  const [paletteStartNewFromTemplate, setPaletteStartNewFromTemplate] = useState(false)
  const [paletteStartSwitchCatalog, setPaletteStartSwitchCatalog] = useState(false)
  const catalogNamesById = useCatalogNamesById(me.isSuccess)
  // Peer-source labels follow live row/tree selections in other views.
  useSyncExternalStore(subscribeUiSelections, uiSelectionVersion, uiSelectionVersion)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackCapture, setFeedbackCapture] = useState<FeedbackCapture | null>(null)
  const [configFiles, setConfigFiles] = useState<File[] | null>(null)
  const [help, setHelp] = useState(false)
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; id: string } | null>(null)
  const tabMenuTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<{ id: string; name: string } | null>(null)
  const [stopShareConfirm, setStopShareConfirm] = useState<{ id: string; title: string } | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [doc, setDoc] = useState<LayoutDoc | null>(null)
  // Gate dock paint while a dangling/incomplete Data model layout is healed in one pass.
  const [layoutHealPending, setLayoutHealPending] = useState(false)
  // Server personal document for the workspace currently being healed. Null until
  // GET /v1/workspaces/{id}/state returns. Heal must not decide from localStorage alone.
  const [personalGate, setPersonalGate] = useState<{ workspaceId: string; document: LayoutDoc | null } | null>(null)
  const docRef = useRef<LayoutDoc | null>(null)
  const healPendingFor = useRef<string | null>(null)
  const dirtyRef = useRef(false)
  // Set only from an explicit layout edit (commitDoc). Automatic heal sets dirtyRef
  // for the personal PUT and leaves this false, so the debounce cannot POST shared.
  const sharedLayoutDirtyRef = useRef(false)
  const saveGen = useRef(0)
  const layoutSaveGate = useRef({ inflight: false, trailing: false })
  const layoutBaseUpdatedAt = useRef<string | null>(null)
  const layoutBaseDoc = useRef<LayoutDoc | null>(null)
  const layoutVersioned = useRef(false)
  const layoutBaseReady = useRef(false)
  const [layoutSaveKick, setLayoutSaveKick] = useState(0)
  const agentFocusRestoreRef = useRef<AgentFocusRequest | null>(null)
  const canonicalRef = useRef<LayoutDoc['layout'] | undefined>(undefined)
  const placeOverride = useRef<Place | undefined>(undefined)
  const loadedFor = useRef('')
  const applyRef = useRef<(name: string, args: Record<string, unknown>) => void>(() => {})
  const shareViewRef = useRef<(viewId: string, shared: boolean) => Promise<void>>(async () => {})
  const copyViewLinkRef = useRef<(viewId: string | undefined) => Promise<void>>(async () => {})
  const copyViewToMineRef = useRef<(viewId: string) => Promise<void>>(async () => {})
  const commitDocRef = useRef<(next: LayoutDoc) => void>(() => {})
  const openTypeViewRef = useRef<(typeId: string) => void>(() => {})
  const openStructureViewRef = useRef<(structureKey: string, placement?: { zone: 'center' | 'right'; target?: string }) => void>(() => {})
  const showEntityTypeFromTreeRef = useRef<(typeId: string, treeViewId: string) => Promise<void>>(async () => undefined)
  const openAgentRunRef = useRef<(run: { id: string; title: string; view_id?: string | null; tab_open?: boolean; messages?: AgentMessage[] }) => void>(() => {})
  const openComposeAgentRef = useRef<(pinnedContext?: UiContextSnapshot) => void>(() => {})
  const openAgentsTableRef = useRef<() => void>(() => {})
  const openTrashTableRef = useRef<() => void>(() => {})
  const openChannelsTableRef = useRef<() => void>(() => {})
  const openActivityViewRef = useRef<() => void>(() => {})
  const openImportMappingsRef = useRef<() => void>(() => {})
  const showAgentSessionRef = useRef<(run: AgentRunSummary) => void>(() => {})
  const backToMineRef = useRef<() => void>(() => {})
  const mineDocRef = useRef<LayoutDoc | null>(null)
  const viewingRunId = useSyncExternalStore(subscribeViewingAgent, viewingAgentRunId, viewingAgentRunId)
  const restoredAgents = useRef<string | null>(null)
  const applyViewTypeSourceRef = useRef<(typeId: string, viewId?: string) => Promise<void>>(async () => undefined)
  const applyViewPeerSourceRef = useRef<(peerViewId: string, viewId?: string, linkType?: string) => Promise<void>>(async () => undefined)
  const toggleViewSourceLockRef = useRef<(viewId?: string) => Promise<void>>(async () => undefined)
  const autoLinkStructureTreeRef = useRef<(treeViewId: string, explicitAll?: boolean) => Promise<void>>(async () => undefined)
  const openLayoutViewsRef = useRef<string[]>([])
  const linkedOpenTreesRef = useRef(false)
  useEffect(() => {
    openLayoutViewsRef.current = []
    linkedOpenTreesRef.current = false
  }, [workspaceId])
  useEffect(() => {
    if (!doc) return
    if (openLayoutViewsRef.current.length === 0) {
      openLayoutViewsRef.current = layoutViews(doc.layout)
    }
  }, [doc])
  const migratedRef = useRef(new Set<string>())
  const ensuredTypes = useRef(new Set<string>())
  const workspaceIdRef = useRef<string | null>(null)
  const workspacesRef = useRef<ListedWorkspace[]>([])
  const requestDeleteActiveRef = useRef<() => void>(() => {})
  const paletteModeRef = useRef(paletteMode)
  paletteModeRef.current = paletteMode
  const openPaletteListAtRootRef = useRef<() => void>(() => {})
  const openFeedback = () => {
    void prepareFeedbackCapture().then((capture) => {
      setFeedbackCapture(capture)
      setFeedbackOpen(true)
    })
  }

  useEffect(() => {
    installClientLog()
  }, [])

  useEffect(() => {
    const files = (event: DragEvent) => isFileDrag(event.dataTransfer?.types ?? [])
    let depth = 0
    const enter = (event: DragEvent) => {
      if (!files(event)) return
      event.preventDefault()
      depth += 1
      setImportDrag(true)
    }
    const over = (event: DragEvent) => {
      if (!files(event)) return
      event.preventDefault()
    }
    const leave = (event: DragEvent) => {
      if (!files(event)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setImportDrag(false)
    }
    const drop = (event: DragEvent) => {
      if (!files(event)) return
      event.preventDefault()
      depth = 0
      setImportDrag(false)
      const list = [...(event.dataTransfer?.files ?? [])]
      if (list.length > 0) {
        void detectConfigFiles(list).then((config) => {
          if (config) setConfigFiles(config)
          else dropImportFiles(list)
        })
      }
    }
    const open = () => openImport()
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('braian-import-open', open)
    const params = new URLSearchParams(window.location.search)
    const sessionId = params.get('import')
    if (sessionId && !params.get('importPreview')) void resumeImport(sessionId)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('braian-import-open', open)
    }
  }, [])

  useEffect(() => {
    setBooted(true)
    const stored = readStore<string>('braian.theme', 'dark')
    setTheme(stored === 'light' ? 'light' : 'dark')
  }, [])
  useEffect(() => {
    if (!booted) return
    const root = document.documentElement
    // Color and background transition. Drop them for the variable swap so labels
    // do not fade through a grey that matches the fill.
    root.setAttribute('data-theme-switching', '')
    root.dataset.theme = theme
    writeStore('braian.theme', theme)
    const frame = requestAnimationFrame(() => root.removeAttribute('data-theme-switching'))
    return () => cancelAnimationFrame(frame)
  }, [theme, booted])

  const clearActivity = () => setLogText('')
  const push = (line: string) => {
    const stamp = formatTimestamp(new Date())
    const text = `${stamp} ${line}`
    setLogText((current) => [text, ...current.split('\n').filter(Boolean)].slice(0, 6).join('\n'))
  }

  const workspaces = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => api.get('/v1/workspaces'),
    enabled: booted && me.isSuccess,
  })
  const catalogIdToKey = useCatalogIdToKey(booted && me.isSuccess)
  const workspaceRows = (workspaces.data?.workspaces ?? []) as Array<{ id: string; catalog?: unknown }>
  const catalogSource = (() => {
    const row = workspaceRows.find((item) => item.id === workspaceId)
    return row ? overlaySessionCatalog(row) : undefined
  })()
  const shellCatalogKey = catalogKeyOf(null, workspaceCatalogRef(catalogSource), catalogIdToKey)
  const urlCatalogKey = parseUrlState(search).catalog ?? ''
  bindCatalog(urlCatalogKey || shellCatalogKey)
  const defs = useQuery({
    queryKey: ['definitions', shellCatalogKey],
    queryFn: () => inCatalog(shellCatalogKey, () => api.get('/v1/definitions')),
    enabled: booted && me.isSuccess && shellCatalogKey.length > 0,
    staleTime: 60_000,
  })
  const catalogRows = useCatalogsQuery(booted && me.isSuccess)
  const otherCatalogKeys = useMemo(
    () => (catalogRows.data ?? []).flatMap((row) => (row.key && row.key !== shellCatalogKey ? [row.key] : [])),
    [catalogRows.data, shellCatalogKey],
  )
  const otherDefs = useQueries({
    queries: otherCatalogKeys.map((key) => ({
      queryKey: ['definitions', key],
      queryFn: () => inCatalog(key, () => api.get('/v1/definitions')),
      enabled: booted && me.isSuccess,
      staleTime: 60_000,
    })),
  })

  workspaceIdRef.current = workspaceId
  workspacesRef.current = workspaces.data?.workspaces ?? []

  useEffect(() => {
    clearActivity()
  }, [workspaceId, doc?.focus])

  const requestWorkspaceChange = useCallback((id: string) => {
    if (!id || id === workspaceIdRef.current) return
    requestDetailFieldFlush()
    tryModelTableLeave(() => setWorkspaceId(id))
  }, [])

  useEffect(() => {
    const userId = me.data?.user_id
    // An empty workspace set means "not loaded yet", not "this user has none".
    // Pruning then deletes every valid table draft (row 421).
    if (!userId || typeof localStorage === 'undefined' || !defs.data || !workspaces.data) return
    const workspaceIds = new Set((workspaces.data?.workspaces ?? []).map((item) => item.id))
    pruneModelTableDraftStorage(userId, workspaceIds, defs.data)
  }, [me.data?.user_id, workspaces.data, defs.data])

  const orderedWorkspaces = useMemo(
    () => orderWorkspaces(workspaces.data?.workspaces ?? [], typeNames(defs.data)),
    [workspaces.data, defs.data],
  )
  useEffect(() => {
    const user = me.data?.user_id ?? ''
    if (!user || orderedWorkspaces.length === 0) return
    const named = orderedWorkspaces.map((item) => ({
      id: item.id,
      label: workspaceDisplayName(item.name, item.share_token),
    }))
    const urlWs = parseUrlState(search).ws
    if (urlWs) {
      const fromUrl = resolvePublicToken(named, urlWs)
      if (fromUrl) {
        if (workspaceId === null) setWorkspaceId(fromUrl)
        return
      }
    }
    const stored = readActiveWorkspaceId(user)
    const next = resolveActiveWorkspaceId(orderedWorkspaces, workspaceId, stored)
    if (next && next !== workspaceId) setWorkspaceId(next)
  }, [orderedWorkspaces, workspaceId, me.data?.user_id, search])

  useEffect(() => {
    const user = me.data?.user_id ?? ''
    if (!user || !workspaceId) return
    writeActiveWorkspaceId(user, workspaceId)
  }, [workspaceId, me.data?.user_id])

  useEffect(() => {
    const types = typeNames(defs.data)
    const keys = new Set(types.map((type) => type.key))
    for (const key of ensuredTypes.current) {
      if (!keys.has(key)) ensuredTypes.current.delete(key)
    }
  }, [defs.data])

  useEffect(() => {
    const rows = workspaces.data?.workspaces
    const types = typeNames(defs.data)
    if (!rows || types.length === 0) return
    const missing = missingTypeWorkspaces(rows, types).filter((type) => !ensuredTypes.current.has(type.key))
    if (missing.length === 0) return
    for (const type of missing) ensuredTypes.current.add(type.key)
    void (async () => {
      for (const type of missing) {
        try {
          await createWorkspaceFromTemplate(typeWorkspaceTemplate(type), { shareToken: typeShareToken(type.key) })
        } catch (reason) {
          reportWriteError(reason)
          ensuredTypes.current.delete(type.key)
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] })
    })()
  }, [workspaces.data, defs.data, queryClient])

  const workspace = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: async (): Promise<Workspace> => {
      const loaded = await api.get('/v1/workspaces/{id}', { params: { path: { id: workspaceId ?? '' } } })
      return overlaySessionCatalog(loaded as Workspace)
    },
    enabled: Boolean(workspaceId),
  })
  useEffect(() => {
    if (!workspace.data) return
    syncViewClocksFromViews(viewRows(workspace.data.views))
  }, [workspace.data])
  useEffect(() => {
    if (!workspace.data || !doc) return
    const pending = (() => {
      try {
        return sessionStorage.getItem('braian.openSharedView') ?? ''
      } catch {
        return ''
      }
    })()
    if (!pending) return
    if (!viewRows(workspace.data.views).some((view) => view.id === pending)) return
    takeOpenSharedView()
    applyRef.current('ui.open_view', { id: pending })
  }, [workspace.data, doc])
  useEffect(() => {
    if (!doc || !workspace.data) return
    const open = new Set(layoutViews(doc.layout))
    const live = viewRows(workspace.data.views).some((view) => open.has(view.id) && view.shared && view.can_edit === false)
    if (!live) return
    const timer = window.setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: ['workspace', workspace.data?.id] })
    }, 4000)
    return () => window.clearInterval(timer)
  }, [doc, workspace.data, queryClient])
  const importFocus = viewRows(workspace.data?.views).find((view) => view.id === doc?.focus)
  setImportCatalog(catalogKeyOf(importFocus?.state ?? null, workspaceCatalogRef(catalogSource), catalogIdToKey))
  useEffect(() => {
    if (!doc || !workspace.data || workspace.data.id !== workspaceId || !defs.data) return
    if (linkedOpenTreesRef.current) return
    const views = viewRows(workspace.data.views)
    const open = layoutViews(doc.layout)
    const viewIds = new Set(views.map((view) => view.id))
    // The previous workspace's layout is still on screen when this workspace's
    // views arrive. Wait until the open panes belong to this workspace.
    if (open.length > 0 && open.every((id) => !viewIds.has(id))) return
    const trees = open.filter((id) => views.find((view) => view.id === id)?.type === 'structure_tree')
    // Views can arrive after the layout. Wait so the default Products tree is linked.
    if (trees.length === 0 && views.length === 0) return
    linkedOpenTreesRef.current = true
    for (const treeId of trees) void autoLinkStructureTreeRef.current(treeId, false)
  }, [doc, workspace.data, workspaceId, defs.data])
  const { settled: objectFetchSettled } = useObjectLand(objectId)
  const openedPreview = queryClient.getQueryData(['object', objectId])
  const opened = useQuery<Json, Error>({
    queryKey: ['object', objectId],
    queryFn: ({ signal }) => loadObjectDetail(queryClient, objectId ?? '', signal),
    enabled: Boolean(objectId) && objectFetchSettled && !objectAllowDeleted,
    placeholderData: () => queryClient.getQueryData<Json>(['object', objectId]),
    ...objectFetchQueryOptions(),
    staleTime: objectQueryStaleTime(openedPreview),
  })
  const detailListViews = useMemo(
    () => viewRows(workspace.data?.views).map((view) => ({ id: view.id, type: view.type })),
    [workspace.data],
  )
  // The detail panel follows the active list. Switching list/view/workspace
  // resets it to that list's selection instead of keeping a stale object.
  const detailListId = useDetailFollow(
    doc,
    detailListViews,
    Boolean(doc && workspace.data && workspace.data.id === workspaceId),
    setObjectId,
    detailHoldRef,
  )
  const feedbackEnabled = me.data?.feedback === true
  const urlCatalogId = workspace.data?.id === workspaceId
    ? workspaceCatalogRef(workspace.data)?.catalogId ?? ''
    : ''
  const urlReady = Boolean(
    booted
    && me.isSuccess
    && workspaceId
    && workspace.data
    && workspace.data.id === workspaceId
    && doc
    && doc.id === workspaceId
    && !layoutHealPending
    && orderedWorkspaces.length > 0,
  )
  const urlViews = viewRows(workspace.data?.views)
  const openedValues = opened.data?.values
  const objectKey = opened.data?.id === objectId
    ? objectKeyFromValues(String(opened.data.type ?? ''), openedValues as Record<string, unknown> | undefined, defs.data)
    : null
  useReadableUrl({
    search,
    ready: urlReady,
    catalogsEnabled: me.isSuccess,
    workspaceId,
    workspaces: orderedWorkspaces.map((item) => ({
      id: item.id,
      label: workspaceDisplayName(item.name, item.share_token),
    })),
    viewId: doc?.focus ?? null,
    views: urlViews.map((view) => ({ id: view.id, label: view.title })),
    openViewIds: doc ? layoutViews(doc.layout) : [],
    catalogId: urlCatalogId,
    objectTypeKey: urlObjectTypeKey(doc?.focus ?? null, detailListId, urlViews),
    viewTypeKey: (id) => urlObjectTypeKey(id, null, urlViews),
    objectId,
    objectKey,
    objectFailed: Boolean(objectId && objectFetchSettled && opened.isError),
    objectLoaded: Boolean(
      objectId
      && opened.data?.id === objectId
      && (
        (opened.isSuccess && !isListPreview(opened.data))
        || (objectFetchSettled && opened.isError && Boolean(objectKey))
      ),
    ),
    navigate: (next) => {
      void navigate({ to: '/', search: next.search, replace: next.replace })
    },
    applyWorkspace: (id) => requestWorkspaceChange(id),
    applyCatalog: (id) => {
      if (!workspace.data || workspace.data.id !== workspaceId) return
      const row = (catalogRows.data ?? []).find((item) => item.id === id)
      if (!row) return
      if (!catalogFitsWorkspaceType(row.type_key, typeKeyFromShare(workspace.data.share_token))) return
      window.dispatchEvent(new CustomEvent('braian-set-catalog', {
        detail: { scope: 'workspace', catalogId: id },
      }))
    },
    applyObject: (id) => setObjectId(id),
    // The URL may be stale or repeat the focused view; re-opening it commits
    // a new layout and remounts the table (losing loaded column prefs).
    applyView: (id) => {
      if (docRef.current?.focus !== id) applyRef.current('ui.open_view', { id })
    },
  })

  // Opening Trash can leave view=trash in the URL while another pane has focus.
  useEffect(() => {
    if (!urlReady || !doc?.focus) return
    const namedViews = urlViews.map((view) => ({ id: view.id, label: view.title }))
    const parsed = parseUrlState(search)
    if (!parsed.view) return
    const urlViewId = resolvePublicToken(namedViews, parsed.view)
    const urlView = urlViews.find((view) => view.id === urlViewId)
    if (urlView?.type !== 'trash' || urlViewId === doc.focus) return
    const focusToken = publicToken(namedViews, doc.focus)
    if (!focusToken || !layoutViews(doc.layout).includes(doc.focus)) return
    void navigate({
      to: '/',
      search: { ...parsed, view: focusToken },
      replace: true,
    })
  }, [doc?.focus, doc?.layout, navigate, search, urlReady, urlViews])

  useEffect(() => {
    if (!workspace.data || workspace.data.id !== workspaceId || !objectId) return
    if (isCatalogsWorkspace(workspace.data)) {
      setObjectId(null)
      return
    }
    const rows = viewRows(workspace.data.views)
    const showsObject = rows.some((view) => view.type === 'object_table' || view.type === 'object_detail')
    if (!showsObject) setObjectId(null)
  }, [objectId, workspace.data, workspaceId])

  useEffect(() => {
    if (!objectId) {
      peerCatalogSyncedObjectId.current = null
      return
    }
    if (!workspace.data || workspace.data.id !== workspaceId) return
    if (!opened.isSuccess || opened.data?.id !== objectId) return
    if (peerCatalogSyncedObjectId.current === objectId) return
    peerCatalogSyncedObjectId.current = objectId
    const key = typeof opened.data.catalog === 'string' ? opened.data.catalog.trim() : ''
    if (!key || key === shellCatalogKey) return
    const row = (catalogRows.data ?? []).find((item) => item.key === key)
    if (!row?.id) return
    const workspaceType = typeKeyFromShare(workspace.data.share_token)
    if (!catalogFitsWorkspaceType(row.type_key, workspaceType)) return
    window.dispatchEvent(new CustomEvent('braian-set-catalog', {
      detail: { scope: 'workspace', catalogId: row.id },
    }))
  }, [catalogRows.data, objectId, opened.data, opened.isSuccess, shellCatalogKey, workspace.data, workspaceId])

  // Data model panes listen for discard signals only while mounted; stash a notice for later.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const userId = me.data?.user_id ?? ''
    if (!userId || !workspaceId) return
    const discardSignalKey = modelDraftDiscardSignalKey(userId, workspaceId)
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || event.key !== discardSignalKey) return
      if (event.newValue === null) return
      stashModelPaneNotice(modelTableDraftRemoteNotice(true).text)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [me.data?.user_id, workspaceId])

  useEffect(() => {
    const stops = [
      registerCommandRunner('palette:search', () => {
        openPaletteListAtRootRef.current()
      }),

      registerCommandRunner('feedback:send', () => openFeedback()),
      registerCommandRunner('theme:toggle', () => {
        setTheme(themeRef.current === 'dark' ? 'light' : 'dark')
      }),
      registerCommandRunner('ui:set-language', (target) => {
        const raw = typeof target.locale === 'string' ? target.locale : ''
        if (raw === 'en' || raw === 'sv') setUiLocale(raw, userIdRef.current || undefined)
      }),
      registerCommandRunner('agent:open', () => {
        captureAgentOpener()
        setFieldsEditColumnId(null)
        setPaletteStartAddView(false)
        setPaletteSourceTargetViewId(null)
        setPaletteStartNewFromTemplate(false)
        const current = docRef.current
        const surface = workspaceRef.current
        if (current && surface && !paletteModeRef.current) {
          const rows = viewRows(surface.views)
          const catalog = rows.map((view) => ({ id: view.id, title: view.title, type: view.type }))
          const agents = catalog.filter((view) => view.type === 'agent')
          const openIds = layoutViews(current.layout)
          const decision = decideAgentToggle(openIds, agents)
          if (decision.kind === 'close') {
            for (const id of decision.viewIds) {
              applyRef.current('close_view', { view: id })
            }
            return
          }
          if (decision.kind === 'open-compose') {
            openComposeAgentRef.current()
            return
          }
        }
        setPaletteMode('ai')
        setPaletteEpoch((value) => value + 1)
      }),
      registerCommandRunner('session:sign-out', () => {
        signOutRef.current()
      }),
      registerCommandRunner('session:reload-new-version', () => {
        window.location.reload()
      }),
      registerCommandRunner('layout:reset_layout', () => applyRef.current('reset_layout', {})),
      registerCommandRunner('workspace:delete', () => { requestDeleteActiveRef.current() }),
      registerCommandRunner('object:delete', (target) => {
        if (viewingAgentRunId()) return
        const rows = Array.isArray(target.objects) ? target.objects : []
        const ids = rows
          .map((row) => (row && typeof row === 'object' ? String((row as Record<string, unknown>).id ?? '') : ''))
          .filter(Boolean)
        if (ids.length === 0 && target.objectId) ids.push(String(target.objectId))
        requestDeleteObjects(ids)
      }),

      registerCommandRunner('layout:focus:left', () => applyRef.current('focus', { direction: 'left' })),
      registerCommandRunner('layout:focus:right', () => applyRef.current('focus', { direction: 'right' })),
      registerCommandRunner('layout:focus:up', () => applyRef.current('focus', { direction: 'up' })),
      registerCommandRunner('layout:focus:down', () => applyRef.current('focus', { direction: 'down' })),
      registerCommandRunner('layout:close_view', (target) =>
        applyRef.current('close_view', target.viewId ? { view: target.viewId } : {}),
      ),
      registerCommandRunner('layout:zoom', (target) =>
        applyRef.current('zoom', target.viewId ? { view: target.viewId } : {}),
      ),
      registerCommandRunner('layout:move_view_left', (target) =>
        applyRef.current('move_view_left', target.viewId ? { view: target.viewId } : {}),
      ),
      registerCommandRunner('layout:move_view_right', (target) =>
        applyRef.current('move_view_right', target.viewId ? { view: target.viewId } : {}),
      ),
      registerCommandRunner('layout:move_view_up', (target) =>
        applyRef.current('move_view_up', target.viewId ? { view: target.viewId } : {}),
      ),
      registerCommandRunner('layout:move_view_down', (target) =>
        applyRef.current('move_view_down', target.viewId ? { view: target.viewId } : {}),
      ),
      registerCommandRunner('layout:add-view', () => {
        const focus = docRef.current?.focus
        placeOverride.current = focus ? { target: focus, zone: 'center' } : { zone: 'center' }
        setPaletteStartNewFromTemplate(false)
        setPaletteStartSwitchCatalog(false)
        setPaletteStartSelectSource(false)
        setPaletteSourceTargetViewId(null)
        setPaletteStartAddView(true)
        setPaletteMode('list')
      }),
      registerCommandRunner('view:source-lock', (target) => {
        const viewId = typeof target.viewId === 'string' ? target.viewId : undefined
        void toggleViewSourceLockRef.current(viewId)
      }),
      registerCommandRunner('view:share', (target) => {
        const viewId = typeof target.viewId === 'string' ? target.viewId : docRef.current?.focus
        if (viewId) void shareViewRef.current(viewId, true)
      }),
      registerCommandRunner('view:stop-sharing', (target) => {
        const viewId = typeof target.viewId === 'string' ? target.viewId : docRef.current?.focus
        const view = viewRows(workspaceRef.current?.views).find((item) => item.id === viewId)
        if (view) setStopShareConfirm({ id: view.id, title: view.title })
      }),
      registerCommandRunner('view:copy-link', (target) => {
        const viewId = typeof target.viewId === 'string' ? target.viewId : docRef.current?.focus
        void copyViewLinkRef.current(viewId)
      }),
      registerCommandRunner('view:copy-to-mine', (target) => {
        const viewId = typeof target.viewId === 'string' ? target.viewId : docRef.current?.focus
        if (viewId) void copyViewToMineRef.current(viewId)
      }),
      registerCommandRunner('view:select-source', (target) => {
        const typeId = typeof target.typeId === 'string' ? target.typeId : typeof target.typeKey === 'string' ? target.typeKey : ''
        const targetViewId = typeof target.viewId === 'string' ? target.viewId : undefined
        if (typeId) {
          void applyViewTypeSourceRef.current(typeId, targetViewId)
          return
        }
        // The agent and keyboard share this runner: a peer source is explicit state.
        const peerViewId = typeof target.peerViewId === 'string'
          ? target.peerViewId
          : typeof target.sourceViewId === 'string' ? target.sourceViewId : ''
        if (peerViewId) {
          const linkType = typeof target.linkType === 'string' ? target.linkType : undefined
          void applyViewPeerSourceRef.current(peerViewId, targetViewId, linkType)
          return
        }
        // Keep the menu's view through the picker; doc.focus may be another pane.
        setPaletteSourceTargetViewId(targetViewId ?? null)
        setPaletteStartAddView(false)
        setPaletteStartNewFromTemplate(false)
        setPaletteStartSwitchCatalog(false)
        setPaletteStartSelectSource(true)
        setPaletteMode('list')
        setPaletteEpoch((value) => value + 1)
      }),
      registerCommandRunner('workspace:new', () => {
        setFieldsEditColumnId(null)
        setPaletteStartAddView(false)
        setPaletteStartSelectSource(false)
        setPaletteSourceTargetViewId(null)
        setPaletteStartSwitchCatalog(false)
        setPaletteStartNewFromTemplate(true)
        setPaletteMode('list')
        setPaletteEpoch((value) => value + 1)
      }),
      registerCommandRunner('catalog:switch', () => {
        setFieldsEditColumnId(null)
        setPaletteStartAddView(false)
        setPaletteStartSelectSource(false)
        setPaletteSourceTargetViewId(null)
        setPaletteStartNewFromTemplate(false)
        setPaletteStartSwitchCatalog(true)
        setPaletteMode('list')
        setPaletteEpoch((value) => value + 1)
      }),
      registerCommandRunner('selection:new', () => requestNewSelection()),
      registerCommandRunner('layout:split-left', (target) => applyRef.current('split', { view: target.viewId, zone: 'left' })),
      registerCommandRunner('layout:split-right', (target) => applyRef.current('split', { view: target.viewId, zone: 'right' })),
      registerCommandRunner('layout:split-top', (target) => applyRef.current('split', { view: target.viewId, zone: 'top' })),
      registerCommandRunner('layout:split-bottom', (target) => applyRef.current('split', { view: target.viewId, zone: 'bottom' })),
      registerCommandRunner('columns:hide', (target) => {
        if (target.column) dispatchUi('ui.hide_column', { column: String(target.column) })
      }),
      registerCommandRunner('columns:reset', (target) => {
        const viewId = typeof target.viewId === 'string' ? target.viewId : readUiContext().focused
        if (viewId) dispatchUi('ui.reset_columns', { view: viewId })
      }),
      registerCommandRunner('column:move-left', (target) => {
        dispatchColumnMove('left', target)
      }),
      registerCommandRunner('column:move-right', (target) => {
        dispatchColumnMove('right', target)
      }),
      registerModelCommandRunners(),
    ]
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; target: Record<string, unknown> }>).detail
      if (!detail?.id?.startsWith('columns:show:')) return
      const column = detail.id.slice('columns:show:'.length)
      dispatchUi('ui.show_column', { column })
    }
    const onWorkspaceDelete = () => { requestDeleteActiveRef.current() }
    window.addEventListener('braian:command', onCommand)
    window.addEventListener('braian-workspace-delete', onWorkspaceDelete)
    return () => {
      stops.forEach((stop) => stop())
      window.removeEventListener('braian:command', onCommand)
      window.removeEventListener('braian-workspace-delete', onWorkspaceDelete)
    }
  }, [])


  useEffect(() => {
    if (!booted || !me.isSuccess) return
    const source = new EventSource('/v1/stream', { withCredentials: true })
    const refresh = new SearchRefresh(
      (scope) => {
        // One sweep: Typesense hits (Version) and pathValues (Description / hops)
        // must invalidate together or the row paints in two steps.
        invalidateLiveSearch(queryClient, scope)
      },
      (id, raw) => {
        if (liveOperation(raw) === 'delete') {
          markObjectGone(queryClient, id)
          return
        }
        void queryClient.invalidateQueries({ queryKey: ['object', id] })
        void queryClient.invalidateQueries({ queryKey: ['object-ref', id] })
        void queryClient.invalidateQueries({ queryKey: ['history', id] })
      },
      queryClient,
      () => queryClient.getQueryData<Array<{ id?: string; key?: string }>>(['catalogs']) ?? [],
    )
    source.onopen = () => {
      setLiveState('open')
      void queryClient.invalidateQueries({ queryKey: ['agent-run'] })
      void queryClient.invalidateQueries({ queryKey: ['agent-runs'] })
    }
    source.onmessage = (event) => {
      setLiveState('message')
      if (liveOperation(event.data) === 'agent_run') {
        void queryClient.invalidateQueries({ queryKey: ['agent-runs'] })
        try {
          const payload = JSON.parse(event.data) as { run_id?: string }
          if (payload.run_id) void queryClient.invalidateQueries({ queryKey: ['agent-run', payload.run_id] })
        } catch {
          void queryClient.invalidateQueries({ queryKey: ['agent-run'] })
        }
      }
      if (isModelLiveEvent(event.data)) {
        emitModelLiveEvent(event.data)
        // Catalog create/delete commits with the model. Refresh the cached list
        // so a second catalog of the same type shows up without a remount.
        void queryClient.invalidateQueries({ queryKey: ['catalogs'] })
      }
      const id = objectIdFromLive(event.data)
      if (id) flashObject(id)
      onImportLive(event.data)
      const sentence = humanizeLive(event.data, singularFromLive(event.data, cachedDefinitions(queryClient)))
      if (sentence) push(sentence)
      if (importRefreshesObjects(event.data)) {
        invalidateLiveSearch(queryClient, liveScopeFromEvent(event.data, queryClient.getQueryData(['catalogs']) ?? []))
      }
      refresh.onEvent(event.data)
    }
    source.onerror = () => {
      // CONNECTING: the browser retries on its own. CLOSED: only a new stream recovers.
      setLiveState(source.readyState === EventSource.CLOSED ? 'closed' : 'reconnecting')
    }
    return () => {
      refresh.dispose()
      source.close()
    }
  }, [booted, me.isSuccess, queryClient, streamEpoch])

  // Back online with a broken stream: reconnect now instead of waiting for the retry timer.
  useEffect(() => {
    if (online && liveStateRef.current !== 'open' && liveStateRef.current !== 'message' && liveStateRef.current !== 'connecting') {
      setStreamEpoch((value) => value + 1)
    }
  }, [online])

  const userId = me.data?.user_id ?? ''
  const agentRunList = useQuery({
    queryKey: ['agent-runs'],
    queryFn: listAgentRuns,
    enabled: Boolean(userId),
    notifyOnChangeProps: ['data', 'isSuccess', 'error'],
  })
  const workspaceRef = useRef(workspace.data)
  workspaceRef.current = workspace.data
  shareViewRef.current = async (viewId, shared) => {
    try {
      await api.post('/v1/views/{view_id}/share', {
        params: { path: { view_id: viewId } },
        body: { shared },
      })
      await queryClient.invalidateQueries({ queryKey: ['workspace', workspaceRef.current?.id] })
    } catch (reason) {
      reportWriteError(reason)
    }
  }
  copyViewLinkRef.current = async (viewId) => {
    const surface = workspaceRef.current
    const view = viewRows(surface?.views).find((item) => item.id === viewId)
    let token = view?.share_token ?? ''
    if (!token && viewId) {
      try {
        const loaded = await api.get('/v1/views/{view_id}', { params: { path: { view_id: viewId } } })
        token = String((loaded as { share_token?: string | null }).share_token ?? '')
      } catch (reason) {
        reportWriteError(reason)
        return
      }
    }
    if (!token) {
      reportWriteError(new Error(copy.viewShareNotFound))
      return
    }
    await writeClipboardText(viewShareUrl(token))
  }
  copyViewToMineRef.current = async (viewId) => {
    const surface = workspaceRef.current
    if (!surface) return
    try {
      const copied = await api.post('/v1/views/{view_id}/copy', {
        params: { path: { view_id: viewId } },
        body: { workspace_id: surface.id },
      })
      const fresh = await api.get('/v1/workspaces/{id}', { params: { path: { id: surface.id } } })
      queryClient.setQueryData(['workspace', surface.id], fresh)
      workspaceRef.current = fresh as Workspace
      const id = String(copied.id ?? '')
      if (id) applyRef.current('ui.open_view', { id })
    } catch (reason) {
      reportWriteError(reason)
    }
  }
  const refetchView = async (workspaceId: string, viewId: string) => {
    const fresh = await api.get('/v1/workspaces/{id}', { params: { path: { id: workspaceId } } })
    syncViewClocksFromViews(viewRows(fresh.views))
    const found = viewRows(fresh.views).find((view) => view.id === viewId)
    return { state: viewStateRecord(found?.state), updated_at: found?.updated_at ?? null }
  }
  const mergeViewRef = useRef<(view: View, workspaceId: string, next: Json, previous?: View) => Promise<void>>(async () => {})
  mergeViewRef.current = async (view, workspaceId, next, previous) => {
    if (!viewCanEdit(view) || !viewCanEdit(previous)) return
    const surfaceBefore = workspaceRef.current
    const live = surfaceBefore?.id === workspaceId
      ? viewRows(surfaceBefore.views).find((item) => item.id === view.id)
      : undefined
    const liveClock = workspaceRef.current?.id === workspaceId
      ? viewRows(workspaceRef.current.views).find((item) => item.id === view.id)?.updated_at
      : undefined
    const clock = readViewClock(view.id) ?? liveClock
    const saved = await saveViewChange({
      id: view.id,
      workspaceId,
      type: view.type,
      title: view.title,
      pane: view.pane ?? 'center',
      position: view.position ?? 0,
      baseState: viewStateRecord(previous?.state ?? live?.state ?? view.state),
      nextState: viewStateRecord(next),
      updatedAt: clock ?? previous?.updated_at ?? live?.updated_at ?? view.updated_at,
      previous: previous
        ? {
            type: previous.type,
            title: previous.title,
            pane: previous.pane ?? 'center',
            position: previous.position ?? 0,
          }
        : undefined,
      post: async (body) => {
        const saved = await api.post('/v1/views', {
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
        })
        recordViewClock(body.id, saved.updated_at)
        return saved
      },
      refetch: () => refetchView(workspaceId, view.id),
      isConflict: (error) => error instanceof ApiError && error.status === 409,
      onConflict: () => acknowledgeWriteError(409),
    })
    const surface = workspaceRef.current
    if (!surface || surface.id !== workspaceId) return
    const mergedState = freeObject(saved.state)
    const views = viewRows(surface.views).map((item) => (
      item.id === view.id ? { ...item, state: mergedState, updated_at: saved.updated_at } : item
    ))
    const nextSurface = {
      ...surface,
      views: views.map((item) => ({
        ...item,
        pane: item.pane ?? 'center',
        position: item.position ?? 0,
        state: freeObject(item.state),
      })),
    }
    workspaceRef.current = nextSurface
    queryClient.setQueryData(['workspace', workspaceId], nextSurface)
  }
  const viewKeySaver = useRef<ReturnType<typeof createViewKeySaver> | null>(null)
  if (!viewKeySaver.current) {
    viewKeySaver.current = createViewKeySaver({
      readViewClock: (viewId) => {
        const shared = readViewClock(viewId)
        if (shared !== undefined) return shared
        const surface = workspaceRef.current
        if (!surface) return undefined
        return viewRows(surface.views).find((view) => view.id === viewId)?.updated_at
      },
      post: async (body) => {
        const saved = await api.post('/v1/views', {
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
        })
        recordViewClock(body.id, saved.updated_at)
        return saved
      },
      refetch: (viewId) => refetchView(workspaceRef.current?.id ?? '', viewId),
      isConflict: (error) => error instanceof ApiError && error.status === 409,
      onConflict: () => acknowledgeWriteError(409),
      onError: (error) => reportWriteError(error),
      onSaved: (viewId, updatedAt) => {
        const surface = workspaceRef.current
        if (!surface) return
        const views = viewRows(surface.views).map((view) => (
          view.id === viewId ? { ...view, updated_at: updatedAt } : view
        ))
        const next = { ...surface, views }
        workspaceRef.current = next
        queryClient.setQueryData(['workspace', surface.id], next)
      },
    })
  }
  persistTreeSelection = (view, structureKey, groupKey) => {
    const surfaceNow = workspaceRef.current
    if (!surfaceNow || surfaceNow.locked || !viewKeySaver.current || !viewCanEdit(view)) return
    const token = `${structureKey}:${groupKey}`
    const views = viewRows(surfaceNow.views).map((item) => (
      item.id === view.id ? { ...item, state: { ...item.state, selected_group: token } } : item
    ))
    const next = { ...surfaceNow, views }
    workspaceRef.current = next
    queryClient.setQueryData(['workspace', surfaceNow.id], next)
    const current = viewRows(surfaceNow.views).find((item) => item.id === view.id)
    viewKeySaver.current.schedule(
      {
        id: view.id,
        workspaceId: surfaceNow.id,
        type: view.type,
        title: view.title,
        pane: view.pane,
        position: view.position,
        updatedAt: current?.updated_at ?? view.updated_at,
      },
      { selected_group: token },
    )
  }

  useEffect(() => {
    const surface = workspace.data
    if (!surface || !doc || !userId) return
    if (restoredAgents.current === surface.id) return
    restoredAgents.current = surface.id
    void listAgentRuns()
      .then((runs) => {
        const openViewIds = layoutViews(doc.layout)
        const { restore, stale } = agentRunsToRestoreInLayout(runs, surface.id, openViewIds)
        for (const run of stale) {
          void patchAgentRun(run.id, { tab_open: false }).catch((reason: unknown) => reportWriteError(reason))
        }
        for (const run of restore) openAgentRunRef.current(run)
      })
      .catch((reason: unknown) => reportWriteError(reason))
  }, [workspace.data, doc, userId])

  const searchRef = useRef(search)
  searchRef.current = search
  // Capture `?run=` before URL sync rewrites the address without that one-shot param.
  const bootUrlRun = useRef(
    parseAgentRunParam(search)
      ?? (typeof window === 'undefined' ? undefined : parseAgentRunParam(Object.fromEntries(new URLSearchParams(window.location.search)))),
  )
  const openedUrlRun = useRef('')
  useEffect(() => {
    if (!workspace.data || !doc || !userId) return
    const runId = parseAgentRunParam(search) ?? bootUrlRun.current
    if (!runId) return
    const stripRunParam = () => {
      bootUrlRun.current = undefined
      const current = parseUrlState(searchRef.current)
      if (!current.run) return
      const next = { ...current }
      delete next.run
      void navigate({ to: '/', search: next, replace: true })
    }
    if (openedUrlRun.current === runId) {
      stripRunParam()
      return
    }
    openedUrlRun.current = runId
    void openAgentRunById(runId)
      .catch((reason: unknown) => reportWriteError(reason))
      .finally(stripRunParam)
  }, [workspace.data, doc, userId, search, navigate])

  useEffect(() => {
    const onRun = (event: Event) => {
      const run = (event as CustomEvent<AgentRunSummary>).detail
      if (run?.id) openAgentRunRef.current(run)
    }
    const onTable = () => openAgentsTableRef.current()
    const onTrash = () => openTrashTableRef.current()
    const onChannels = () => openChannelsTableRef.current()
    const onActivity = () => openActivityViewRef.current()
    const onImportMappings = () => openImportMappingsRef.current()
    const onShow = (event: Event) => {
      const run = (event as CustomEvent<AgentRunSummary>).detail
      if (run?.id) showAgentSessionRef.current(run)
    }
    const onBack = () => backToMineRef.current()
    const onAskSelection = (event: Event) => {
      const detail = (event as CustomEvent<AskAgentRequest>).detail
      if (detail?.context) openComposeAgentRef.current(detail.context)
    }
    window.addEventListener(openAgentEvent, onRun)
    window.addEventListener(openAgentsTableEvent, onTable)
    window.addEventListener(openTrashTableEvent, onTrash)
    window.addEventListener(openChannelsTableEvent, onChannels)
    window.addEventListener(openActivityViewEvent, onActivity)
    window.addEventListener(openImportMappingsEvent, onImportMappings)
    window.addEventListener(showAgentSessionEvent, onShow)
    window.addEventListener(backToMySessionEvent, onBack)
    window.addEventListener(REQUEST_ASK_AGENT, onAskSelection)
    return () => {
      window.removeEventListener(openAgentEvent, onRun)
      window.removeEventListener(openAgentsTableEvent, onTable)
      window.removeEventListener(openTrashTableEvent, onTrash)
      window.removeEventListener(openChannelsTableEvent, onChannels)
      window.removeEventListener(openActivityViewEvent, onActivity)
      window.removeEventListener(openImportMappingsEvent, onImportMappings)
      window.removeEventListener(showAgentSessionEvent, onShow)
      window.removeEventListener(backToMySessionEvent, onBack)
      window.removeEventListener(REQUEST_ASK_AGENT, onAskSelection)
    }
  }, [])

  useEffect(() => {
    const onSet = (event: Event) => {
      const detail = (event as CustomEvent<{
        viewId?: string
        catalogId?: string
        catalog?: string
        scope?: 'workspace' | 'view'
        persistDefault?: boolean
      }>).detail
      const surfaceNow = workspaceRef.current
      if (!surfaceNow) return
      const raw = detail?.catalogId || (typeof detail?.catalog === 'string' ? detail.catalog : undefined)
      if (!raw) return
      const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)
      const resolveId = async (): Promise<string | null> => {
        if (looksLikeUuid) return raw
        const response = await fetch('/v1/catalogs', { credentials: 'include' })
        if (!response.ok) return null
        const listed = (await response.json()) as Array<{ id?: string; key?: string }>
        return listed.find((row) => row.key === raw)?.id ?? null
      }
      const applyResolved = (catalogId: string) => {
        const scope = detail.scope === 'view' || detail.viewId ? 'view' : 'workspace'
        if (scope === 'view') {
          const viewId = detail.viewId || docRef.current?.focus
          if (!viewId) return
          const found = viewRows(surfaceNow.views).find((view) => view.id === viewId)
          if (!found) return
          const workspaceCatalogId = workspaceCatalogRef(surfaceNow)?.catalogId ?? ''
          const catalogOverride = catalogId === workspaceCatalogId ? null : { catalogId }
          const state = freeObject({ ...found.state, catalogOverride })
          delete (state as { catalog?: unknown }).catalog
          const updated: View = { ...found, state }
          // Legacy `catalog` is removed with a null so the merge drops it.
          // Only these keys are sent; a fast switch keeps the latest of each.
          const nextViews = viewRows(surfaceNow.views).map((view) =>
            view.id === found.id
              ? {
                  ...updated,
                  pane: updated.pane ?? 'center',
                  position: updated.position ?? 0,
                  state,
                }
              : {
                  ...view,
                  pane: view.pane ?? 'center',
                  position: view.position ?? 0,
                  state: freeObject(view.state),
                },
          )
          const nextSurface = { ...surfaceNow, views: nextViews }
          workspaceRef.current = nextSurface
          queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
          const current = viewRows(nextSurface.views).find((item) => item.id === found.id)
          viewKeySaver.current?.schedule({
            id: found.id,
            workspaceId: surfaceNow.id,
            type: found.type,
            title: found.title,
            pane: found.pane ?? 'center',
            position: found.position ?? 0,
            updatedAt: current?.updated_at ?? found.updated_at,
          }, { catalogOverride, catalog: null })
          return
        }
        if (surfaceNow.id !== workspaceIdRef.current) return
        if (detail.persistDefault) {
          void api.patch('/v1/workspaces/{id}/catalog', {
            params: { path: { id: surfaceNow.id } },
            body: { catalogId },
          }).then(() => {
            setSessionCatalogId(surfaceNow.id, '')
            void queryClient.invalidateQueries({ queryKey: ['workspace', surfaceNow.id] })
            void queryClient.invalidateQueries({ queryKey: ['workspaces'] })
            void queryClient.invalidateQueries({ queryKey: ['objects'] })
            void queryClient.invalidateQueries({ queryKey: ['definitions'] })
            void queryClient.invalidateQueries({ queryKey: ['trash'] })
          }).catch((reason: unknown) => {
            reportWriteError(reason)
          })
          return
        }
        // Ordinary header / URL / peer switches stay in this tab. They must not
        // rewrite workspaces.catalog_id or POST /v1/workspaces.
        setSessionCatalogId(surfaceNow.id, catalogId)
        const nextSurface = overlaySessionCatalog(surfaceNow)
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
        queryClient.setQueryData(['workspaces'], (current: { workspaces?: Array<{ id?: string; catalog?: unknown }> } | undefined) => {
          if (!current?.workspaces) return current
          return {
            ...current,
            workspaces: current.workspaces.map((row) => (
              row.id === surfaceNow.id ? { ...row, catalog: { catalogId } } : row
            )),
          }
        })
        void queryClient.invalidateQueries({ queryKey: ['objects'] })
        void queryClient.invalidateQueries({ queryKey: ['definitions'] })
        void queryClient.invalidateQueries({ queryKey: ['trash'] })
      }
      // URL sync writes the address from workspace state on the next effect.
      // A UUID switch must land in that state before the effect runs, or the
      // previous catalog is written back over `catalog=`.
      if (looksLikeUuid) {
        applyResolved(raw)
        return
      }
      void resolveId().then((catalogId) => {
        if (!catalogId) return
        applyResolved(catalogId)
      }).catch((reason: unknown) => {
        reportWriteError(reason)
      })
    }
    window.addEventListener('braian-set-catalog', onSet)
    return () => window.removeEventListener('braian-set-catalog', onSet)
  }, [queryClient])

  useEffect(() => {
    if (!workspace.data || workspace.data.id !== workspaceId) return
    if (!catalogRows.isSuccess) return
    const rows = catalogRows.data ?? []
    if (rows.length === 0) return
    const stored = workspaceCatalogRef({ catalog: (workspace.data as { storedCatalog?: unknown }).storedCatalog })?.catalogId
      ?? workspaceCatalogRef(workspace.data)?.catalogId
      ?? ''
    const session = sessionCatalogId(workspace.data.id)
    if (session && !rows.some((row) => row.id === session)) {
      setSessionCatalogId(workspace.data.id, '')
    }
    if (stored && rows.some((row) => row.id === stored)) return
    const nextId = fallbackCatalogIdForWorkspace(rows, typeKeyFromShare(workspace.data.share_token))
    if (!nextId || nextId === stored) return
    window.dispatchEvent(new CustomEvent('braian-set-catalog', {
      detail: { scope: 'workspace', catalogId: nextId, persistDefault: true },
    }))
  }, [catalogRows.data, catalogRows.isSuccess, workspace.data, workspaceId])

  useEffect(() => {
    const holdObject = (id: string) => {
      detailHoldRef.current = id
    }
    const focusTable = (viewId: string, objectId: string) => {
      const current = docRef.current
      if (!current) return
      const open = layoutViews(current.layout).includes(viewId)
      if (open) {
        const next = focusView(current, viewId)
        if (next.focus !== current.focus) holdObject(objectId)
        if (next !== current) commitDocRef.current(next)
      } else {
        holdObject(objectId)
        applyRef.current('ui.open_view', { id: viewId })
      }
      dispatchUi('ui.select', { id: objectId, view: viewId })
    }
    const onOpen = (event: Event) => {
      void (async () => {
        const detail = (event as CustomEvent<{ objectId?: string | null; viewType?: string; typeKey?: string; typeId?: string }>).detail
        const objectId = detail?.objectId ?? null
        if (objectId) {
          setObjectAllowDeleted(false)
          setObjectId(objectId)
        }
        const surface = workspaceRef.current
        const current = docRef.current
        if (!surface || !current) return
        const wanted = detail?.viewType || 'object_table'
        const rows = viewRows(surface.views)
        // A selection draft lives in the Selections view, so re-open it if the
        // user closed the tab. Other draft links only focus a view already open.
        if (wanted === 'assortment_list') {
          const view = rows.find((item) => item.type === 'assortment_list')
          if (!view) return
          // Re-open the tab if it was closed. If it is already open, skip
          // ui.open_view: that focuses the pane on the next frame and steals
          // the name field in the selection draft.
          if (layoutViews(current.layout).includes(view.id)) {
            if (current.focus !== view.id) commitDocRef.current(focusView(current, view.id))
          } else {
            applyRef.current('ui.open_view', { id: view.id })
          }
          return
        }
        if (wanted !== 'object_table' || !objectId) {
          const view = rows.find((item) => item.type === wanted) ?? rows.find((item) => item.type === 'object_table')
          if (view) commitDocRef.current(focusView(current, view.id))
          return
        }
        const catalogKey = activeCatalog() || urlCatalogKey || shellCatalogKey
        const defs = await loadDefinitions(queryClient, catalogKey)
        const types = typeNames(defs)
        const hinted = { id: detail?.typeId, key: detail?.typeKey }
        const focusMatchedTable = (
          surfaceNow: NonNullable<typeof workspaceRef.current>,
          docNow: NonNullable<typeof docRef.current>,
          type: { id: string; key: string },
        ) => {
          const openIds = layoutViews(docNow.layout)
          const match = objectTableForTypeToken(viewRows(surfaceNow.views), type, openIds)
          if (match && openIds.includes(match.id)) {
            focusTable(match.id, objectId)
            return true
          }
          if (match) {
            holdObject(objectId)
            applyRef.current('ui.open_view', { id: match.id })
            dispatchUi('ui.select', { id: objectId, view: match.id })
            return true
          }
          const typeId = type.id || types.find((item) => item.key === type.key)?.id
          if (!typeId) return false
          holdObject(objectId)
          openTypeViewRef.current(typeId)
          return true
        }
        const cached = queryClient.getQueryData<Json>(['object', objectId])
        let known = draftTypeRef(cached, hinted, types)
        if (!known && objectId) {
          try {
            const body = await api.get('/v1/objects/{id}', { params: { path: { id: objectId } } })
            queryClient.setQueryData(['object', objectId], body)
            known = draftTypeRef(body, hinted, types)
          } catch (reason) {
            reportWriteError(reason)
            return
          }
        }
        const surfaceNow = workspaceRef.current
        const docNow = docRef.current
        if (!surfaceNow || !docNow || !known) return
        focusMatchedTable(surfaceNow, docNow, known)
      })()
    }
    window.addEventListener('braian-open-draft', onOpen)
    return () => window.removeEventListener('braian-open-draft', onOpen)
  }, [queryClient])

  useEffect(() => {
    const onOpen = (event: Event) => {
      const proposalId = (event as CustomEvent<{ proposalId?: string }>).detail?.proposalId
      if (!proposalId) return
      setProposalId(proposalId)
      const review = orderedWorkspaces.find((workspace) => workspace.share_token === 'braian-review')
      if (review) requestWorkspaceChange(review.id)
    }
    window.addEventListener('braian-open-proposal', onOpen)
    return () => window.removeEventListener('braian-open-proposal', onOpen)
  }, [orderedWorkspaces, requestWorkspaceChange])

  useEffect(() => {
    if (workspace.data && workspace.data.id === workspaceId) {
      canonicalRef.current = migrateLayout(workspace.data.layout)
    }
  }, [workspace.data, workspaceId])

  useEffect(() => {
    const current = workspace.data
    if (!workspaceId || !userId || !current || current.id !== workspaceId) return
    const stamp = `${userId}:${workspaceId}`
    if (loadedFor.current === stamp) return
    loadedFor.current = stamp
    const key = layoutStorageKey(userId, workspaceId)
    const canonical = canonicalDoc(current)
    canonicalRef.current = canonical.layout
    sharedLayoutDirtyRef.current = false
    dirtyRef.current = false
    layoutSaveGate.current = { inflight: false, trailing: false }
    layoutBaseUpdatedAt.current = null
    layoutBaseDoc.current = null
    layoutVersioned.current = false
    layoutBaseReady.current = false
    const local = readLayoutStore(key)
    const listed = viewsForLayout(viewRows(current.views), current.id, layoutViews((local ? migrateDoc(local.document) : canonicalDoc(current)).layout))
    // Paint local or the shared layout first. A dangling or incomplete model
    // layout stays behind the heal gate until the personal-state GET decides,
    // so ghost panes never flash as Unavailable.
    const provisional = local ? migrateDoc(local.document) : canonical
    const holdForHeal = layoutHealNeeded(current, listed, provisional.layout, provisional.focus, { allowOrphanAgentDock: false })
    if (holdForHeal) {
      migratedRef.current.delete(current.id)
      healPendingFor.current = current.id
      setLayoutHealPending(true)
      docRef.current = null
      setDoc(null)
    } else {
      docRef.current = provisional
      setDoc(provisional)
    }
    setPersonalGate(null)
    let cancelled = false
    void api.get('/v1/workspaces/{id}/state', { params: { path: { id: workspaceId }, query: { environment: LAYOUT_ENVIRONMENT } } })
      .then((server) => {
        if (cancelled || loadedFor.current !== stamp) return
        const serverDoc = server.document ? migrateDoc(server.document) : null
        const serverHasPersonal = Boolean(server.document)
        setPersonalGate({ workspaceId, document: serverDoc })
        // An explicit edit landed while the personal document was in flight.
        if (sharedLayoutDirtyRef.current) {
          layoutBaseUpdatedAt.current = server.updated_at ?? null
          layoutBaseDoc.current = serverDoc
          layoutVersioned.current = true
          layoutBaseReady.current = true
          if (dirtyRef.current) setLayoutSaveKick((value) => value + 1)
          return
        }
        const fresh = readLayoutStore(key)
        let next = reconcileLayout(fresh, server, canonical)
        const inlineHeal = healLayoutDocument(
          current,
          viewsForLayout(listed, current.id, layoutViews(next.layout)),
          { layout: next.layout, focus: next.focus },
          { allowOrphanAgentDock: false },
        )
        if (inlineHeal.changed) {
          next = {
            ...next,
            layout: inlineHeal.doc.layout,
            ...(inlineHeal.doc.focus ? { focus: inlineHeal.doc.focus } : {}),
          }
          if (inlineHeal.removedViewIds.length > 0) migratedRef.current.delete(current.id)
          dirtyRef.current = true
          saveGen.current += 1
        }
        if (layoutHealNeeded(current, listed, next.layout, next.focus, { allowOrphanAgentDock: false })) {
          migratedRef.current.delete(current.id)
          healPendingFor.current = current.id
          setLayoutHealPending(true)
          docRef.current = null
          setDoc(null)
          return
        }
        const serverAt = server.updated_at ? Date.parse(server.updated_at) : 0
        const diverged = Boolean(
          fresh && fresh.savedAt > serverAt && (!serverDoc || JSON.stringify(next) !== JSON.stringify(serverDoc)),
        )
        docRef.current = next
        if (diverged) {
          // Retry the personal document only. A heal that wrote localStorage
          // and then failed its PUT looks diverged on the next open; that must
          // not POST the shared workspace layout.
          dirtyRef.current = true
          saveGen.current += 1
        }
        healPendingFor.current = null
        setLayoutHealPending(false)
        setDoc(next)
        // A normalized copy of an existing personal document must not become a
        // newer local edit that the next load writes back over the server.
        const sameAsServer = Boolean(serverDoc && JSON.stringify(next) === JSON.stringify(serverDoc))
        if (!serverHasPersonal || sameAsServer || diverged) writeLayoutStore(key, next)
        layoutBaseUpdatedAt.current = server.updated_at ?? null
        layoutBaseDoc.current = serverDoc
        layoutVersioned.current = true
        layoutBaseReady.current = true
        if (dirtyRef.current) setLayoutSaveKick((value) => value + 1)
      })
      .catch((reason: unknown) => {
        // A missing personal layout is a 200 with a null document. Anything else
        // leaves the local copy on screen, and the user still needs the reason.
        // A heal gate that is still held has nothing on screen: release it.
        layoutVersioned.current = false
        layoutBaseReady.current = true
        if (healPendingFor.current === current.id) {
          healPendingFor.current = null
          setLayoutHealPending(false)
          docRef.current = provisional
          setDoc(provisional)
        }
        if (dirtyRef.current) setLayoutSaveKick((value) => value + 1)
        reportWriteError(reason)
      })
    return () => {
      cancelled = true
    }
  }, [workspaceId, userId, workspace.data?.id])

  useEffect(() => {
    const request = agentFocusRestoreRef.current
    if (!request) return
    agentFocusRestoreRef.current = null
    restoreAgentFocus(request)
  }, [doc])

  useEffect(() => {
    if (layoutFlushHeld()) return
    if (!doc || !dirtyRef.current || !workspaceId || !userId) return
    if (!layoutBaseReady.current) return
    if (layoutSaveGate.current.inflight) {
      layoutSaveGate.current = noteLayoutEdit(layoutSaveGate.current)
      return
    }
    const gen = saveGen.current
    const timer = window.setTimeout(() => {
      // Checked at fire time. The flag is set without a re-render, so the
      // effect cleanup does not cancel this timer before a delete + reload.
      if (layoutSaveBlocked()) return
      const current = docRef.current
      const ws = workspaceRef.current
      if (!current || !ws || ws.id !== workspaceId || saveGen.current !== gen) return
      if (layoutSaveGate.current.inflight) {
        layoutSaveGate.current = noteLayoutEdit(layoutSaveGate.current)
        return
      }
      layoutSaveGate.current = { inflight: true, trailing: false }
      const versioned = layoutVersioned.current
      const putLayout = (document: LayoutDoc, expectedUpdatedAt: string | null) => {
        const body: {
          environment: string
          document: { [key: string]: unknown }
          expected_updated_at?: string | null
        } = {
          environment: LAYOUT_ENVIRONMENT,
          document: stampedLayout(document),
        }
        if (versioned) body.expected_updated_at = expectedUpdatedAt
        return api.put('/v1/workspaces/{id}/state', {
          params: { path: { id: workspaceId } },
          body,
        })
      }
      const persist = versioned
        ? saveVersionedLayout({
            baseUpdatedAt: layoutBaseUpdatedAt.current,
            baseDocument: layoutBaseDoc.current,
            localDocument: current,
            latest: () => docRef.current ?? current,
            put: putLayout,
            refetch: async () => {
              const fresh = await api.get('/v1/workspaces/{id}/state', {
                params: { path: { id: workspaceId }, query: { environment: LAYOUT_ENVIRONMENT } },
              })
              return {
                document: fresh.document ? migrateDoc(fresh.document) : null,
                updated_at: fresh.updated_at ?? null,
              }
            },
            isConflict: (error) => error instanceof ApiError && error.status === 409,
            onConflict: () => acknowledgeWriteError(409),
          })
        : putLayout(current, null).then((saved) => ({ document: current, updated_at: saved.updated_at }))
      void persist.then((saved) => {
        layoutBaseUpdatedAt.current = saved.updated_at
        layoutBaseDoc.current = saved.document
        layoutVersioned.current = true
        if (saveGen.current === gen) dirtyRef.current = false
        else layoutSaveGate.current = noteLayoutEdit({ ...layoutSaveGate.current, inflight: true })
        // Healed and other automatic layouts stay on the personal PUT above.
        // Shared POST is only an explicit layout edit on an unlocked private workspace.
        if (sharedLayoutDirtyRef.current && !editsArePersonal(ws) && saveGen.current === gen) {
          void api.post('/v1/workspaces', { body: {
              id: ws.id,
              name: ws.name,
              locked: ws.locked,
              share_token: ws.share_token,
              layout: saved.document.layout,
            } }).then(() => {
            if (saveGen.current !== gen) return
            sharedLayoutDirtyRef.current = false
            canonicalRef.current = saved.document.layout
          }).catch((reason: unknown) => {
            reportWriteError(reason)
          })
        }
      }).catch((reason: unknown) => {
        reportWriteError(reason)
      }).finally(() => {
        const finished = finishLayoutSave(layoutSaveGate.current)
        layoutSaveGate.current = finished.gate
        if (finished.again && dirtyRef.current) setLayoutSaveKick((value) => value + 1)
      })
    }, 700)
    return () => window.clearTimeout(timer)
  }, [doc, workspaceId, userId, layoutSaveKick])

  useEffect(() => {
    const flush = () => {
      if (layoutSaveBlocked()) return
      const current = docRef.current
      if (!dirtyRef.current || !current || !workspaceId) return
      const body: {
        environment: string
        document: { [key: string]: unknown }
        expected_updated_at?: string | null
      } = {
        environment: LAYOUT_ENVIRONMENT,
        document: stampedLayout(current),
      }
      if (layoutVersioned.current) body.expected_updated_at = layoutBaseUpdatedAt.current
      keepaliveJsonPut(`/v1/workspaces/${workspaceId}/state`, body)
    }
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
  }, [workspaceId])

  useEffect(() => {
    if (!tabMenu) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'Tab') return
      event.preventDefault()
      event.stopPropagation()
      const trigger = tabMenuTriggerRef.current
      setTabMenu(null)
      tabMenuTriggerRef.current = null
      if (!trigger?.isConnected) return
      if (event.key === 'Tab') focusAfterMenuTab(trigger, event.shiftKey)
      else trigger.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [tabMenu])

  openPaletteListAtRootRef.current = () => {
    // Ctrl+K does nothing while the command list is already open.
    // Fields mode is still the palette, and Ctrl+K there returns to the root list.
    const open = document.querySelector('[data-testid="command-palette"]')
    if (open && open.getAttribute('data-fields-mode') !== 'true') return
    captureAgentOpener()
    // Printable keys can arrive before the query input steals focus from the grid; buffer them.
    armPaletteQueryBuffer()
    // Remount at list root (clears Fields › / stack left from Select fields ›) and
    // focus synchronously so the first typed character is not dropped.
    flushSync(() => {
      setFieldsEditColumnId(null)
      setPaletteStartAddView(false)
      setPaletteStartSelectSource(false)
      setPaletteSourceTargetViewId(null)
      setPaletteStartNewFromTemplate(false)
      setPaletteMode('list')
      setPaletteEpoch((value) => value + 1)
    })
    document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')?.focus()
  }

  useShortcutBindings({
    openPalette: () => {
      openPaletteListAtRootRef.current()
    },
    openAi: () => {
      // Ctrl+J while the palette is open asks with the query, even if a pane
      // stole focus and the key never reached the palette input.
      if (paletteModeRef.current) {
        window.dispatchEvent(new Event('braian-palette-ask'))
        return
      }
      void runCommand('agent:open')
    },
    saveReview: () => {
      const active = document.activeElement
      if (active instanceof HTMLElement && active.closest('[data-testid="object-detail"]')) {
        active.blur()
        return
      }
      window.dispatchEvent(new Event('braian-review-save'))
    },
    openFeedback: feedbackEnabled ? openFeedback : undefined,
    openHelp: () => setHelp(true),
    closeHelp: () => {
      setHelp(false)
      setTabMenu(null)
    },
    openWorkspaceAt: (index) => {
      const id = orderWorkspaces(workspaces.data?.workspaces ?? [], typeNames(defs.data))[index]?.id
      if (id) requestWorkspaceChange(id)
    },
    focusPane: (direction) => applyRef.current('focus', { direction }),
    moveView: (direction) => {
      const name =
        direction === 'left'
          ? 'move_view_left'
          : direction === 'right'
            ? 'move_view_right'
            : direction === 'top'
              ? 'move_view_up'
              : 'move_view_down'
      applyRef.current(name, {})
    },
    resize: (direction, delta) => applyRef.current('resize', { direction, delta }),
    zoom: () => applyRef.current('zoom', {}),
    closeView: () => applyRef.current('close_view', {}),
    moveColumn: (direction) => {
      dispatchColumnMove(direction)
    },
    paletteOpen: Boolean(paletteMode),
    helpOpen: help,
    feedbackEnabled,
  })


  useEffect(() => {
    const type = opened.data?.type
    publishMarked(objectId, type == null ? null : String(type))
  }, [objectId, opened.data?.type])

  useEffect(() => {
    const surface = workspace.data
    if (!doc || !surface || surface.id !== workspaceId) return
    const openIds = doc.zoom ? [doc.zoom] : layoutViews(doc.layout)
    const focused = doc.focus && openIds.includes(doc.focus) ? doc.focus : openIds[0] ?? null
    const detail = viewRows(surface.views).find((view) => view.type === 'object_detail')
    const language = typeof detail?.state.language === 'string' ? detail.state.language : 'en'
    const workspaceType = typeKeyFromShare(surface.share_token)
    publishFrame({
      workspace: {
        id: surface.id,
        name: workspaceDisplayName(surface.name, surface.share_token),
        ...(workspaceType ? { type: workspaceType } : {}),
      },
      panes: panesFromCatalog(openIds, focused, viewRows(surface.views)),
      focused,
      language,
    })
  }, [doc, workspace.data, workspaceId])


  const openTypeQueueWorkspaceRef = useRef<string | null>(null)
  useEffect(() => {
    if (openTypeQueueWorkspaceRef.current === null) {
      openTypeQueueWorkspaceRef.current = workspaceId
      return
    }
    if (openTypeQueueWorkspaceRef.current !== workspaceId) {
      openTypeQueueWorkspaceRef.current = workspaceId
      clearQueuedOpenTypeView()
    }
  }, [workspaceId])

  useEffect(() => {
    const typeId = peekQueuedOpenTypeView()
    if (!typeId) return
    if (!workspace.data || workspace.data.id !== workspaceId || !docRef.current) return
    takeQueuedOpenTypeView()
    openTypeViewRef.current(typeId)
  }, [workspace.data, workspaceId, doc])

  useEffect(() => {
    const surface = workspace.data
    if (!doc || !surface || surface.id !== workspaceId) return
    const workspaceType = typeKeyFromShare(surface.share_token)
    if (!workspaceType) return
    const namedViews = viewRows(surface.views).map((view) => ({ id: view.id, label: view.title }))
    const urlViewToken = parseUrlState(search).view
    if (urlViewToken && resolvePublicToken(namedViews, urlViewToken)) return
    const views = viewRows(surface.views)
    const focused = views.find((view) => view.id === doc.focus)
    if (focused?.type !== 'agent') return
    const primary = views.find((view) => {
      if (view.type !== 'object_table') return false
      const source = view.state?.source as { kind?: string } | undefined
      if (source?.kind === 'peer') return false
      const token = String(view.state?.type_key ?? '')
      return token === workspaceType || (!isTypeId(token) && token.length > 0 && token === workspaceType)
    }) ?? views.find((view) => {
      if (view.type !== 'object_table') return false
      const source = view.state?.source as { kind?: string } | undefined
      return source?.kind !== 'peer'
    })
    if (!primary || primary.id === doc.focus) return
    applyRef.current('ui.open_view', { id: primary.id })
  }, [workspaceId, workspace.data, doc, search])

  useEffect(() => {
    const surface = workspace.data
    const wanted = peekQueuedViewType()
    if (!surface || !wanted) return
    const found = viewRows(surface.views).find((view) => view.type === wanted)
    if (!found) return
    clearQueuedViewType()
    applyRef.current('ui.open_view', { id: found.id, zone: 'center' })
  }, [workspace.data])

  useEffect(() => {
    const openType = () => {
      const surfaceNow = workspaceRef.current
      if (!surfaceNow) return
      const found = viewRows(surfaceNow.views).find((view) => view.type === 'object_types')
      if (found) applyRef.current('ui.open_view', { id: found.id, zone: 'center' })
    }
    window.addEventListener(OPEN_MODEL_TYPE, openType)
    return () => window.removeEventListener(OPEN_MODEL_TYPE, openType)
  }, [])

  useEffect(() => {
    const openList = (event: Event) => {
      const key = String((event as CustomEvent<{ key?: string }>).detail?.key ?? '')
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!key || !surfaceNow || !docNow) return
      void (async () => {
        try {
        let views: View[] = viewRows(surfaceNow.views)
        let found = views.find((view) => view.type === 'value_list_values')
        const title = copy.valueListValues
        if (!found) {
          const id = crypto.randomUUID()
          const created: View = {
            id,
            type: 'value_list_values',
            title,
            pane: 'right',
            position: views.length,
            state: freeObject({ list_key: key }),
          }
          await api.post('/v1/views', {
            body: {
              id,
              workspace_id: surfaceNow.id,
              type: created.type,
              title,
              pane: 'right',
              position: views.length,
              state: freeObject({ list_key: key }),
            },
          })
          views = [...views, created]
          found = created
        } else {
          const updated: View = { ...found, state: freeObject({ ...found.state, list_key: key }), title }
          await mergeViewRef.current({ ...found, title }, surfaceNow.id, updated.state, found)
          views = views.map((view) => (view.id === found!.id ? updated : view))
          found = updated
        }
        const nextSurface = { ...surfaceNow, views: views.map((view) => ({ ...view, pane: view.pane ?? 'center', position: view.position ?? 0, state: freeObject(view.state) })) }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
        const current = docRef.current
        if (!current || !found) return
        const lists = views.find((view) => view.type === 'value_lists')
        placeOverride.current = lists
          ? { target: lists.id, zone: 'right' }
          : { zone: 'right' }
        const result = applyLayoutCommand(current, 'ui.open_view', { id: found.id, zone: 'right' }, {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        })
        placeOverride.current = undefined
        if (result.handled && result.doc !== current) commitDoc(result.doc)
        } catch (reason) {
          reportWriteError(reason)
        }
      })()
    }
    window.addEventListener('braian-open-value-list', openList)
    return () => window.removeEventListener('braian-open-value-list', openList)
  }, [queryClient])

  useEffect(() => {
    return onUi((event) => {
      if (event.name === 'ui.set_theme') setTheme(event.args.theme === 'light' ? 'light' : 'dark')
      if (event.name === 'ui.set_language') {
        const raw = typeof event.args.locale === 'string'
          ? event.args.locale
          : typeof event.args.language === 'string'
            ? event.args.language
            : ''
        if (raw === 'en' || raw === 'sv') setUiLocale(raw, userIdRef.current || undefined)
      }
      if (event.name === 'ui.set_catalog') {
        const catalogId = typeof event.args.catalogId === 'string'
          ? event.args.catalogId
          : typeof event.args.catalog === 'string'
            ? event.args.catalog
            : undefined
        if (catalogId) {
          const viewId = typeof event.args.viewId === 'string' ? event.args.viewId : undefined
          window.dispatchEvent(new CustomEvent('braian-set-catalog', {
            detail: viewId
              ? { scope: 'view', viewId, catalogId }
              : { scope: 'workspace', catalogId },
          }))
        }
      }
      if (event.name === 'ui.open_workspace' && typeof event.args.id === 'string') requestWorkspaceChange(event.args.id)
      if (event.name === 'ui.copy_view_link') {
        const viewId = typeof event.args.id === 'string' ? event.args.id : typeof event.args.view_id === 'string' ? event.args.view_id : docRef.current?.focus
        void copyViewLinkRef.current(viewId)
      }
      if (event.name === 'ui.open_changes') applyRef.current('ui.open_view', { title: 'Changes', zone: 'center' })
      if (event.name === 'ui.open_template' && typeof event.args.id === 'string') {
        void openWorkspaceAfterRefetch(
          event.args.id,
          () => queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
          setWorkspaceId,
        )
      }
      if (layoutCommand(event.name)) applyRef.current(event.name, event.args)
    })
  }, [queryClient])

  useEffect(() => {
    const current = workspace.data
    if (!current || !defs.data) return
    // Orphan agent dock heal uses tab_open; wait so seed/login never re-layouts mid-test.
    if (!agentRunList.isSuccess) return
    const listedEarly = nativeWorkspaceViews(viewRows(current.views), current.id)
    const typedEarly = dropUnknownViewTypes(listedEarly)
    const needsAgentRestore = planTypeWorkspaceAgentView(current, typedEarly.views).create.length > 0
    if (migratedRef.current.has(current.id)) {
      if (!needsAgentRestore) return
      // composeAgentRun emits agent_run. A list refetch must not start a second
      // heal while the first Agent view create is still in flight.
      if (healPendingFor.current === current.id) return
      migratedRef.current.delete(current.id)
    }
    if (!userId || !personalGate || personalGate.workspaceId !== current.id) return
    const serverDoc = personalGate.document
    const serverHasPersonal = Boolean(serverDoc)
    const types = typeNames(defs.data)
    const objectPatch =
      types.length > 0
        ? migrateSavedWorkspace(current, nativeWorkspaceViews(viewRows(current.views), current.id), types)
        : { changed: false as const, name: undefined, views: [] as Array<{ id: string; title: string; state: Json; type?: string }> }
    const key = layoutStorageKey(userId, current.id)
    const local = readLayoutStore(key)
    // Personal layout is the server document when this device has no local copy.
    let paintedDoc = local ? migrateDoc(local.document) : serverDoc
    const listed = viewsForLayout(
      viewRows(current.views),
      current.id,
      layoutViews((paintedDoc ?? { layout: migrateLayout(current.layout) }).layout),
    )
    const typedViews = dropUnknownViewTypes(listed)
    const paintedFocus = paintedDoc?.focus
    const plannedAgent = planTypeWorkspaceAgentView(current, typedViews.views)
    const forceDockAgentViewIds = plannedAgent.create.length > 0
      ? new Set(plannedAgent.create.map((row) => row.id))
      : undefined
    const viewsForHeal = withPlannedAgentViews(typedViews.views, plannedAgent.create)
    const suppressedAgentViewIds = agentRunList.isSuccess
      ? new Set(
          (agentRunList.data ?? [])
            .filter((run) => run.tab_open === false && run.view_id)
            .map((run) => String(run.view_id)),
        )
      : undefined
    const personalAgentHeal: AgentDockHealOptions = {
      allowOrphanAgentDock: false,
      suppressedAgentViewIds,
      forceDockAgentViewIds,
    }
    const sharedAgentHeal: AgentDockHealOptions = {
      allowOrphanAgentDock: true,
      suppressedAgentViewIds,
      forceDockAgentViewIds,
    }
    let healedRemovedViewIds: string[] = []
    if (paintedDoc) {
      const docHeal = healLayoutDocument(current, viewsForHeal, { layout: paintedDoc.layout, focus: paintedDoc.focus }, personalAgentHeal)
      healedRemovedViewIds = docHeal.removedViewIds
      if (docHeal.changed) {
        paintedDoc = {
          ...paintedDoc,
          layout: docHeal.doc.layout,
          ...(docHeal.doc.focus ? { focus: docHeal.doc.focus } : {}),
        }
      }
    }
    const hasPersonalLayout = Boolean(paintedDoc)
    const paintedLayout = paintedDoc ? paintedDoc.layout : migrateLayout(current.layout)
    const agentFromPainted = healAgentDockLayout(paintedLayout, viewsForHeal, paintedFocus, personalAgentHeal)
    let layoutForPainted =
      agentFromPainted.changed && agentFromPainted.layout ? agentFromPainted.layout : paintedLayout
    const serverLayout = migrateLayout(current.layout)
    const agentFromServer = healAgentDockLayout(serverLayout, viewsForHeal, undefined, sharedAgentHeal)
    let layoutForServer =
      agentFromServer.changed && agentFromServer.layout ? agentFromServer.layout : serverLayout
    const catalogsFromPainted = healCatalogsWorkspace(current, viewsForHeal, layoutForPainted)
    if (catalogsFromPainted.changed && catalogsFromPainted.layout) {
      layoutForPainted = catalogsFromPainted.layout
    }
    const modelFromPainted = healDataModelWorkspace(current, viewsForHeal, layoutForPainted)
    const catalogsFromServer = healCatalogsWorkspace(current, viewsForHeal, layoutForServer)
    if (catalogsFromServer.changed && catalogsFromServer.layout) {
      layoutForServer = catalogsFromServer.layout
    }
    const modelFromServer = healDataModelWorkspace(current, viewsForHeal, layoutForServer)
    const modelPatch = modelFromPainted.changed
      ? modelFromPainted
      : hasPersonalLayout
        ? { changed: false, views: [], create: [], layout: undefined, removed: [] as string[] }
        : modelFromServer
    const agentLayout = agentFromPainted.layout ?? (hasPersonalLayout ? undefined : agentFromServer.layout)
    const catalogsLayout = catalogsFromPainted.layout ?? (hasPersonalLayout ? undefined : catalogsFromServer.layout)
    // Personal layout heals persist via PUT /state; shared heals POST layout on the workspace row.
    const personalLayoutHeal = serverHasPersonal && paintedDoc
      ? healLayoutDocument(current, viewsForHeal, paintedDoc, personalAgentHeal)
      : null
    if (personalLayoutHeal?.removedViewIds.length) {
      healedRemovedViewIds = [...new Set([...healedRemovedViewIds, ...personalLayoutHeal.removedViewIds])]
    }
    let layout = serverHasPersonal
      ? personalLayoutHeal?.changed
        ? personalLayoutHeal.doc.layout
        : undefined
      : (modelPatch.layout ?? catalogsLayout ?? agentLayout)
    if (plannedAgent.create.length > 0 && layout == null) layout = layoutForPainted
    const patch = {
      changed:
        objectPatch.changed
        || modelPatch.views.length > 0
        || (modelPatch.create?.length ?? 0) > 0
        || plannedAgent.create.length > 0
        || catalogsFromPainted.changed
        || catalogsFromServer.changed
        || typedViews.removed.length > 0
        || Boolean(layout)
        || Boolean(personalLayoutHeal?.changed),
      name: objectPatch.name,
      views: [...objectPatch.views, ...modelPatch.views],
      create: [...(modelPatch.create ?? []), ...plannedAgent.create],
      layout,
    }
    migratedRef.current.add(current.id)
    if (!patch.changed) {
      if (healPendingFor.current === current.id) {
        healPendingFor.current = null
        setLayoutHealPending(false)
      }
      return
    }
    healPendingFor.current = current.id
    setLayoutHealPending(true)
    const buildAgentCreates = async (creates: AgentViewCreate[]): Promise<AgentViewCreate[]> => {
      if (creates.length === 0) return creates
      let runs = agentRunList.data
      if (!runs) {
        try {
          runs = await listAgentRuns()
        } catch {
          runs = []
        }
      }
      const enriched: AgentViewCreate[] = []
      for (const row of creates) {
        if (row.type !== 'agent' || String((row.state as Record<string, unknown>)?.run_id ?? '').trim()) {
          enriched.push(row)
          continue
        }
        const reused = pickEmptyComposeRun(runs, current.id, viewsForHeal, [])
        if (reused) {
          enriched.push({ ...row, state: { ...row.state, run_id: reused.id } })
          continue
        }
        const detail = await composeAgentRun({ context: readUiContext(), workspace_id: current.id })
        enriched.push({ ...row, state: { ...row.state, run_id: detail.id } })
      }
      return enriched
    }
    void (async () => {
      try {
        const create = await buildAgentCreates(patch.create as AgentViewCreate[])
        const migrationPatch = { ...patch, create }
        await persistWorkspaceMigration(current, migrationPatch, {
          postView: async (body) => {
            const cached = queryClient.getQueryData<Workspace>(['workspace', current.id]) ?? current
            const existing = viewRows(cached.views).find((view) => view.id === body.id)
            if (!existing) return api.post('/v1/views', { body })
            await mergeViewRef.current(
              { ...existing, type: body.type, title: body.title, pane: body.pane, position: body.position },
              body.workspace_id,
              body.state,
              existing,
            )
          },
          postWorkspace: (body) => api.post('/v1/workspaces', { body }),
          putPersonalLayout: async (layout) => {
            const next = canonicalDoc({
              id: current.id,
              name: patch.name ?? current.name,
              layout,
              owner_id: current.owner_id,
            })
            const gateFocus = personalGate?.document
              ? migrateDoc(personalGate.document).focus
              : undefined
            const viewing = workspaceIdRef.current === current.id
            const keepFocus = paintedDoc?.focus ?? gateFocus ?? (viewing ? docRef.current?.focus : undefined)
            if (keepFocus) next.focus = keepFocus
            // Snapshot this workspace's save base before any await. A later
            // workspace switch replaces the live refs with the next workspace.
            const saveBase = viewing
              ? {
                  updatedAt: layoutBaseUpdatedAt.current,
                  document: layoutBaseDoc.current,
                  versioned: layoutVersioned.current,
                }
              : null
            // A heal that finishes after the user opens another workspace must
            // still save, and must not paint that layout over the workspace now on screen.
            if (viewing) {
              docRef.current = next
              dirtyRef.current = false
              sharedLayoutDirtyRef.current = false
              setDoc(next)
              loadedFor.current = `${userId}:${current.id}`
            }
            const departed = workspaceIdRef.current === current.id
              ? null
              : await api.get('/v1/workspaces/{id}/state', {
                  params: { path: { id: current.id }, query: { environment: LAYOUT_ENVIRONMENT } },
                })
            const saved = departed || saveBase?.versioned || (!saveBase && layoutVersioned.current)
              ? await saveVersionedLayout({
                  baseUpdatedAt: departed
                    ? departed.updated_at ?? null
                    : saveBase
                      ? saveBase.updatedAt
                      : layoutBaseUpdatedAt.current,
                  baseDocument: departed
                    ? (departed.document ? migrateDoc(departed.document) : null)
                    : saveBase
                      ? saveBase.document
                      : layoutBaseDoc.current,
                  localDocument: next,
                  latest: () => (docRef.current?.id === next.id ? docRef.current : next),
                  put: (document, expectedUpdatedAt) => api.put('/v1/workspaces/{id}/state', {
                    params: { path: { id: current.id } },
                    body: {
                      environment: LAYOUT_ENVIRONMENT,
                      document: stampedLayout(document),
                      expected_updated_at: expectedUpdatedAt,
                    },
                  }),
                  refetch: async () => {
                    const fresh = await api.get('/v1/workspaces/{id}/state', {
                      params: { path: { id: current.id }, query: { environment: LAYOUT_ENVIRONMENT } },
                    })
                    return {
                      document: fresh.document ? migrateDoc(fresh.document) : null,
                      updated_at: fresh.updated_at ?? null,
                    }
                  },
                  isConflict: (error) => error instanceof ApiError && error.status === 409,
                  onConflict: () => acknowledgeWriteError(409),
                })
              : await api.put('/v1/workspaces/{id}/state', {
                  params: { path: { id: current.id } },
                  body: { environment: LAYOUT_ENVIRONMENT, document: stampedLayout(next) },
                }).then((row) => ({ document: next, updated_at: row.updated_at }))
            if (workspaceIdRef.current === current.id) {
              layoutBaseUpdatedAt.current = saved.updated_at
              layoutBaseDoc.current = saved.document
              layoutVersioned.current = true
              layoutBaseReady.current = true
            }
            writeLayoutStore(key, saved.document)
          },
          freeObject,
        })
        // Merge creates into the workspace cache before painting so dock never
        // briefly resolves new template ids as Unavailable / Nothing to show.
        const created = (migrationPatch.create ?? []).map((view) => ({
          id: view.id,
          workspace_id: current.id,
          type: view.type,
          title: view.title,
          pane: view.pane ?? 'main',
          position: view.position ?? 0,
          state: view.state,
        }))
        const byId = new Map(listed.map((view) => [view.id, view]))
        for (const view of migrationPatch.views) {
          const prev = byId.get(view.id)
          if (!prev) continue
          byId.set(view.id, {
            ...prev,
            title: view.title,
            state: view.state,
            ...(view.type ? { type: view.type } : {}),
          })
        }
        for (const view of created) {
          byId.set(view.id, {
            id: view.id,
            type: view.type,
            title: view.title,
            pane: view.pane,
            position: view.position,
            state: freeObject(view.state as object),
          } as typeof listed[number])
        }
        const removedFromHeal = new Set(healedRemovedViewIds)
        const nextViews = [...byId.values()].filter((view) => !removedFromHeal.has(view.id))
        // Keep the shared layout. A healed layout is personal state only, so a
        // catalog switch cannot POST it back onto the workspace row.
        const nextWorkspace = {
          ...current,
          name: migrationPatch.name ?? current.name,
          layout: current.layout,
          views: nextViews,
        }
        queryClient.setQueryData(['workspace', current.id], nextWorkspace)
        if (workspaceIdRef.current === current.id) {
          workspaceRef.current = nextWorkspace
        }
        if (healPendingFor.current === current.id) {
          healPendingFor.current = null
          setLayoutHealPending(false)
        }
        await queryClient.invalidateQueries({ queryKey: ['workspace', current.id] })
        await queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      } catch (reason: unknown) {
        reportWriteError(reason)
        // Allow a later open/reload to retry. Roll the painted layout back to canonical.
        migratedRef.current.delete(current.id)
        if (healPendingFor.current === current.id) {
          healPendingFor.current = null
          setLayoutHealPending(false)
        }
        // Fall back to canonical so the shell is not stuck on a blank gate.
        if (workspaceIdRef.current === current.id) {
          const fallback = canonicalDoc(current)
          docRef.current = fallback
          setDoc(fallback)
        }
      }
    })()
  }, [workspace.data, defs.data, queryClient, userId, personalGate, agentRunList.isSuccess, agentRunList.data])

  const session: Session = {
    group,
    objectId,
    objectAllowDeleted,
    proposalId,
    language: 'en',
    activity: [],
    listType,
    workspaceType: typeKeyFromShare(workspace.data?.share_token),
    setGroup,
    setObjectId: (value) => {
      setObjectAllowDeleted(false)
      setObjectId(value)
    },
    setObjectAllowDeleted,
    openTrashObject: (id) => {
      clearObjectGone(queryClient, id)
      setObjectAllowDeleted(true)
      setObjectId(id)
    },
    setListType,
    setProposalId,
    push,
    clearActivity,
    openWorkspace: requestWorkspaceChange,
    openTypeView: (typeId) => openTypeViewRef.current(typeId),
    openStructureView: (structureKey, placement) => openStructureViewRef.current(structureKey, placement),
    showEntityTypeFromTree: (typeId, treeViewId) => {
      void showEntityTypeFromTreeRef.current(typeId, treeViewId)
    },
    workspaceId,
    userId,
  }

  useProposalFocus(
    session,
    () => applyRef.current('ui.open_view', { title: 'Detail', zone: 'center' }),
    queryClient,
    workspaceId,
  )

  const openConfigReview = (id: string) => {
    const review = orderedWorkspaces.find((workspace) => workspace.share_token === 'braian-review')
    setProposalId(id)
    if (review) requestWorkspaceChange(review.id)
    setConfigFiles(null)
  }

  const requestDeleteActive = () => {
    const id = workspaceIdRef.current
    if (!id) return
    const rows = workspacesRef.current
    const item = rows.find((row) => row.id === id)
    if (!item) return
    if (item.locked || rows.length <= 1) {
      push(item.locked ? copy.deleteWorkspaceLocked : copy.deleteWorkspaceLast)
      return
    }
    setDeleteError('')
    setDeleteConfirm({ id: item.id, name: item.name })
  }
  requestDeleteActiveRef.current = requestDeleteActive

  const deleteWorkspace = async (id: string) => {
    const ordered = orderedWorkspaces
    const index = ordered.findIndex((item) => item.id === id)
    const neighbor =
      index > 0 ? ordered[index - 1]?.id
      : ordered[index + 1]?.id
        ?? ordered.find((item) => item.id !== id)?.id
        ?? null
    setDeleteBusy(true)
    setDeleteError('')
    try {
      await api.delete('/v1/workspaces/{id}', { params: { path: { id } } })
      if (userId) clearModelTableDraftsForWorkspace(userId, id)
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      queryClient.removeQueries({ queryKey: ['workspace', id] })
      if (workspaceId === id && neighbor) requestWorkspaceChange(neighbor)
      push(copy.deleteWorkspace)
      setDeleteConfirm(null)
      setTabMenu(null)
    } catch (reason) {
      const message = writeErrorMessage(reason)
      if (message) setDeleteError(message)
    } finally {
      setDeleteBusy(false)
    }
  }

  const tableScrollRef = useRef<Map<string, number> | null>(null)
  const agentControlledNow = controllingAgentRuns(agentRunList.data ?? []).length > 0
  useEffect(() => {
    const grids = () => [...document.querySelectorAll<HTMLElement>('.workspace .grid')]
    const keyOf = (node: HTMLElement) => node.closest('section.pane')?.getAttribute('data-pane') ?? ''
    if (agentControlledNow) {
      if (!tableScrollRef.current) {
        const saved = new Map<string, number>()
        for (const node of grids()) {
          const key = keyOf(node)
          if (key) saved.set(key, node.scrollLeft)
        }
        tableScrollRef.current = saved
      }
      return
    }
    const saved = tableScrollRef.current
    if (!saved) return
    tableScrollRef.current = null
    const apply = () => {
      for (const node of grids()) {
        const key = keyOf(node)
        node.scrollLeft = key && saved.has(key) ? (saved.get(key) ?? 0) : 0
      }
    }
    apply()
    const frame = requestAnimationFrame(apply)
    return () => cancelAnimationFrame(frame)
  }, [agentControlledNow])

  if (!booted || (me.isPending && !me.data && !signedOut)) return <p className="pane-body">{copy.loading}</p>
  if (signedOut || !me.data) {
    return (
      <>
        <Login
          onDone={() => {
            setSignedOut(false)
            void queryClient.invalidateQueries({ queryKey: ['me'] })
          }}
        />
        <ImportScreen />
      </>
    )
  }
  const user = me.data
  const signOut = () => {
    setSignedOut(true)
    void queryClient.cancelQueries({ queryKey: ['me'] })
    void api.post('/v1/logout').then(() => {
      queryClient.setQueryData(['me'], undefined)
    }).catch((reason: unknown) => {
      setSignedOut(false)
      reportWriteError(reason)
    })
  }
  signOutRef.current = signOut
  const surface = workspace.data

  showAgentSessionRef.current = (run) => {
    const current = docRef.current
    const surfaceNow = workspaceRef.current
    if (!current || !surfaceNow) return
    const known = new Set(viewRows(surfaceNow.views).map((view) => view.id))
    const ids = [...(run.session?.views ?? [])].filter((id) => known.has(id))
    if (run.view_id && known.has(run.view_id) && !ids.includes(run.view_id)) ids.push(run.view_id)
    if (ids.length === 0) return
    if (!mineDocRef.current) mineDocRef.current = current
    holdLayoutFlush(true)
    setViewingAgentRun(run.id)
    const next = agentSessionLayout(current, ids)
    docRef.current = next
    setDoc(next)
  }
  backToMineRef.current = () => {
    const mine = mineDocRef.current
    holdLayoutFlush(false)
    setViewingAgentRun(null)
    mineDocRef.current = null
    if (!mine) return
    docRef.current = mine
    setDoc(mine)
  }

  const applyLayoutDoc = (next: LayoutDoc) => {
    if (!workspaceId || !user.user_id) return
    const prevOpen = openLayoutViewsRef.current
    const nextOpen = layoutViews(next.layout)
    const addedTrees = nextOpen.filter((id) => {
      if (prevOpen.includes(id)) return false
      const view = viewRows(workspaceRef.current?.views ?? []).find((item) => item.id === id)
      return view?.type === 'structure_tree'
    })
    if (layoutFlushHeld()) {
      if (!viewingAgentRunId()) holdLayoutFlush(false)
      else {
        docRef.current = next
        setDoc(next)
        openLayoutViewsRef.current = nextOpen
        for (const treeId of addedTrees) void autoLinkStructureTreeRef.current(treeId)
        return
      }
    }
    docRef.current = next
    dirtyRef.current = true
    sharedLayoutDirtyRef.current = true
    saveGen.current += 1
    writeLayoutStore(layoutStorageKey(user.user_id, workspaceId), next)
    setDoc(next)
    openLayoutViewsRef.current = nextOpen
    for (const treeId of addedTrees) void autoLinkStructureTreeRef.current(treeId)
  }
  const commitDoc = (next: LayoutDoc) => {
    const current = docRef.current
    const dockViews = viewRows(workspaceRef.current?.views ?? []).map((view) => ({
      id: view.id,
      type: view.type,
      title: view.title,
      state: view.state as Record<string, unknown> | undefined,
    }))
    if (current && layoutLeavesTypeAttributes(dockViews, current, next)) {
      tryModelTableLeave(() => applyLayoutDoc(next))
      return
    }
    applyLayoutDoc(next)
  }
  commitDocRef.current = commitDoc
  applyRef.current = (name, args) => {
    const releasingAgent = name === 'focus' && args.direction === 'left' && consumeAgentFocusRelease()
    const current = docRef.current
    const ref = workspaceRef.current
    const live = ref?.id === current?.id ? ref : workspace.data?.id === current?.id ? workspace.data : null
    if (!current || !live) return
    if (name === 'ui.open_view' || name === 'open_view' || name === 'close_view') {
      requestDetailFieldFlush()
    }
    let nextArgs = args
    if ((name === 'open_view' || name === 'ui.open_view') && typeof args.entity === 'string') {
      const entity = args.entity
      const known = viewRows(live.views).some((view) => view.id === entity || view.title === entity || view.type === entity)
      if (!known) {
        setObjectId(entity)
        nextArgs = { ...args, title: 'Detail' }
        delete nextArgs.entity
        delete nextArgs.view
        delete nextArgs.id
      }
    }
    const dockViews = viewRows(live.views).map((view) => ({
      id: view.id,
      type: view.type,
      title: view.title,
      state: view.state as Record<string, unknown> | undefined,
    }))
    const runLayout = () => {
      const place = name === 'open_view' || name === 'ui.open_view' || name === 'ui.place' ? placeOverride.current : undefined
      const closing = name === 'close_view'
        ? (typeof args.view === 'string' ? args.view : typeof args.id === 'string' ? args.id : current.focus)
        : null
      const closingView = closing ? viewRows(live.views).find((view) => view.id === closing) : undefined
      if (closingView?.type === 'agent') {
        const runId = String(closingView.state.run_id ?? '')
        if (runId) void patchAgentRun(runId, { tab_open: false }).catch((reason: unknown) => reportWriteError(reason))
      }
      const result = applyLayoutCommand(current, name, nextArgs, {
        views: viewRows(live.views).map((view) => ({ id: view.id, title: view.title, type: view.type })),
        canonical: canonicalRef.current,
        place,
      })
      if (result.handled && result.doc !== current) commitDoc(result.doc)
      const focus = result.doc.focus
      const closingAgent = closingView?.type === 'agent'
      if (releasingAgent || closingAgent) {
        const leftPaneId = releasingAgent && result.doc.focus !== current.focus ? (result.doc.focus ?? null) : null
        const request = { leftPaneId, preferredPaneId: focus && focus !== closing ? focus : null }
        if (result.handled && result.doc !== current) agentFocusRestoreRef.current = request
        else requestAnimationFrame(() => restoreAgentFocus(request))
      } else if (focus) {
        requestAnimationFrame(() => {
          const active = document.activeElement
          // A layout commit while the palette or a field is focused must not
          // take the caret. Ctrl+J is delivered to the focused node.
          if (
            active instanceof HTMLElement
            && active.closest('[data-testid="command-palette"], input, textarea, select')
          ) return
          document.querySelector<HTMLElement>(`[data-pane="${CSS.escape(focus)}"]`)?.focus()
        })
      }
    }
    if (layoutCommandLeavesTypeAttributes(dockViews, current, name, nextArgs)) {
      tryModelTableLeave(runLayout)
      return
    }
    runLayout()
  }
  const typeCatalog = typeNamesFromSets([defs.data, ...otherDefs.map((query) => query.data)], uiTypeLanguage())
  const openTypeKey = String(opened.data?.type ?? '')

  const peerLabelFor = (view: View) => {
    const peer = peerSourceOf(view.state)
    if (!peer || !surface) return ''
    const source = viewRows(surface.views).find((item) => item.id === peer.viewId)
    if (!source) return ''
    const title = displayViewTitle(source, typeCatalog, openTypeKey)
    const pin = isSourceLocked(view.state) ? sourcePinOf(view.state) : null
    if (pin?.caption) return peerSourceLabel(title, pin.caption)
    if (source.type === 'structure_tree') {
      const node = pin?.selection === 'node'
        ? { structureKey: pin.structureKey, groupKey: pin.groupKey }
        : readTreeNode(peer.viewId)
      return peerSourceLabel(title, node ? structureCaption(node.groupKey, defs.data, node.structureKey) : '')
    }
    if (source.type !== 'object_table') return ''
    const bound = typeOfView(source, typeCatalog)
    if (!bound || bound.kind === 'link') return ''
    const rows = pin?.selection === 'row'
      ? pin.ids.map((id) => ({ id, key: id, name: '', type: '' }))
      : readSelection(peer.viewId)
    const sourceBound = typeOfView(source, typeCatalog)
    const label = peerRowSelectionCaption(rows, sourceBound?.plural)
    return peerSourceLabel(title, label)
  }

  applyViewTypeSourceRef.current = async (typeToken: string, viewId?: string) => {
    try {
    const surfaceNow = workspaceRef.current
    if (!surfaceNow || surfaceNow.locked) return
    const types = typeNamesFromSets(
      queryClient.getQueriesData<Json>({ queryKey: ['definitions'] }).map(([, data]) => data),
    )
    const type = types.find((item) => item.id === typeToken || item.key === typeToken)
    if (!type || type.kind === 'link') return
    const focus = viewId || docRef.current?.focus
    let views: View[] = viewRows(surfaceNow.views)
    const target = views.find((view) => view.id === focus && view.type === 'object_table')
      ?? views.find((view) => view.type === 'object_table')
    if (!target) return
    const nextState = applyTypeSource(target.state, type)
    const updated: View = { ...target, state: freeObject(nextState) }
    await mergeViewRef.current(target, surfaceNow.id, nextState)
    views = views.map((view) => (view.id === updated.id ? updated : view))
    const nextSurface = {
      ...surfaceNow,
      views: views.map((view) => ({
        ...view,
        pane: view.pane ?? 'center',
        position: view.position ?? 0,
        state: freeObject(view.state),
      })),
    }
    workspaceRef.current = nextSurface
    queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
    } catch (reason) {
      reportWriteError(reason)
    }
  }

  showEntityTypeFromTreeRef.current = async (typeId: string, treeViewId: string) => {
    try {
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || surfaceNow.locked || !docNow) return
      const defs = await loadDefinitions(queryClient, shellCatalogKey)
      const types = typeNames(defs)
      const type = types.find((item) => item.id === typeId)
      if (!type || type.kind === 'link') return
      const tree = viewRows(surfaceNow.views).find((view) => view.id === treeViewId)
      if (!tree || tree.type !== 'structure_tree') return

      let views: View[] = viewRows(surfaceNow.views)
      const openIds = layoutViews(docNow.layout)
      const openMatch = objectTableViewForPeerRetarget(views, type, openIds)
      const patchSurface = (nextViews: View[]) => {
        const nextSurface = {
          ...surfaceNow,
          views: nextViews.map((item) => ({
            ...item,
            pane: item.pane ?? 'center',
            position: item.position ?? 0,
            state: freeObject(item.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      }
      const focusView = (viewId: string) => {
        const current = docRef.current
        if (!current) return
        const result = applyLayoutCommand(current, 'ui.open_view', { id: viewId }, {
          views: views.map((item) => ({ id: item.id, title: item.title, type: item.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        })
        if (result.handled && result.doc !== current) commitDoc(result.doc)
      }

      if (openMatch) {
        const nextState = applyPeerSource(openMatch.state, tree.id, 'node')
        await mergeViewRef.current(openMatch, surfaceNow.id, nextState)
        const updated: View = { ...openMatch, state: freeObject(nextState) }
        views = views.map((item) => (item.id === updated.id ? updated : item))
        patchSurface(views)
        focusView(updated.id)
        return
      }

      const template = objectTableTemplateForType(views, type)
      const id = crypto.randomUUID()
      const created: View = template
        ? cloneObjectTableView(template, id, views.length)
        : {
            id,
            type: 'object_table',
            title: type.plural,
            pane: 'center',
            position: views.length,
            state: freeObject({
              object_type: type.id,
              type_key: type.key,
              columns: ['number', 'name', 'type', 'status'],
              sort: 'number',
            }),
          }
      const nextState = applyPeerSource(created.state, tree.id, 'node')
      created.state = freeObject(nextState)
      await api.post('/v1/views', {
        body: {
          id: created.id,
          workspace_id: surfaceNow.id,
          type: created.type,
          title: created.title,
          pane: 'center',
          position: views.length,
          state: freeObject(created.state),
        },
      })
      views = [...views, created]
      patchSurface(views)
      const current = docRef.current
      if (!current) return
      const result = applyLayoutCommand(current, 'ui.open_view', {
        id: created.id,
        zone: 'right',
        target: treeViewId,
      }, {
        views: views.map((item) => ({ id: item.id, title: item.title, type: item.type })),
        canonical: canonicalRef.current,
        place: placeOverride.current,
      })
      if (result.handled && result.doc !== current) commitDoc(result.doc)
    } catch (reason) {
      reportWriteError(reason)
    }
  }

  autoLinkStructureTreeRef.current = async (treeViewId: string, explicitAll = true) => {
    try {
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || surfaceNow.locked || !docNow) return
      const defs = await loadDefinitions(queryClient, shellCatalogKey)
      const types = typeNames(defs)
      const openIds = layoutViews(docNow.layout)
      const views = viewRows(surfaceNow.views)
      const targets = objectTablesToAutoLinkToTree(treeViewId, views, types, openIds, defs, { explicitAll })
      for (const targetId of targets) {
        await applyViewPeerSourceRef.current(treeViewId, targetId)
      }
    } catch (reason) {
      reportWriteError(reason)
    }
  }

  toggleViewSourceLockRef.current = async (viewId?: string) => {
    try {
      const surfaceNow = workspaceRef.current
      if (!surfaceNow || surfaceNow.locked) return
      const focus = viewId || docRef.current?.focus
      const views: View[] = viewRows(surfaceNow.views)
      const view = views.find((item) => item.id === focus && item.type === 'object_table')
        ?? views.find((item) => item.id === viewId && item.type === 'object_table')
      if (!view) return
      const locked = isSourceLocked(view.state)
      let nextState: Json
      if (locked) {
        nextState = withSourceLock(view.state, false, null)
      } else {
        const peer = peerSourceOf(view.state)
        let pin = sourcePinOf(view.state)
        if (peer && !pin) {
          const source = views.find((item) => item.id === peer.viewId)
          if (source?.type === 'structure_tree') {
            const node = readTreeNode(peer.viewId)
            const caption = node ? structureCaption(node.groupKey, defs.data, node.structureKey) : ''
            pin = buildSourcePin(peer, node, [], caption)
          } else if (source?.type === 'object_table') {
            const rows = readSelection(peer.viewId)
            const sourceBound = typeOfView(source, typeNames(defs.data))
            const caption = peerRowSelectionCaption(rows, sourceBound?.plural)
            pin = buildSourcePin(peer, null, rows, caption)
          }
        }
        nextState = withSourceLock(view.state, true, pin)
      }
      const updated: View = { ...view, state: freeObject(nextState) }
      await mergeViewRef.current(view, surfaceNow.id, nextState)
      const nextViews = views.map((item) => (item.id === updated.id ? updated : item))
      const nextSurface = {
        ...surfaceNow,
        views: nextViews.map((item) => ({
          ...item,
          pane: item.pane ?? 'center',
          position: item.position ?? 0,
          state: freeObject(item.state),
        })),
      }
      workspaceRef.current = nextSurface
      queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
    } catch (reason) {
      reportWriteError(reason)
    }
  }

  applyViewPeerSourceRef.current = async (peerViewId: string, viewId?: string, linkType?: string) => {
    try {
    const surfaceNow = workspaceRef.current
    if (!surfaceNow || surfaceNow.locked) return
    const wsCatalog = workspaceCatalogRef(surfaceNow)
    const focus = viewId || docRef.current?.focus
    let views: View[] = viewRows(surfaceNow.views)
    const target = (viewId
      ? views.find((view) => view.id === viewId && view.type === 'object_table')
      : undefined)
      ?? (views.find((view) => view.id === focus && view.type === 'object_table')
        ?? views.find((view) => view.type === 'object_table'))
    // Workspace-catalog definitions still name every type; peer wiring needs
    // both the source and target table types in one projection.
    const defs = await loadDefinitions(queryClient, shellCatalogKey)
    const types = typeNames(defs)
    const source = views.find((view) => view.id === peerViewId)
    if (!target || !source || source.id === target.id) return
    if (isSourceLocked(target.state)) return
    if (source.type !== 'object_table' && source.type !== 'structure_tree') return
    const sourceBound = source.type === 'object_table' ? typeOfView(source, types) : undefined
    // Link types are not records (#153): never accept one as a source.
    if (source.type === 'object_table' && (!sourceBound || sourceBound.kind === 'link')) return
    const kind = source.type === 'structure_tree' ? 'node' : 'row'
    const targetBound = typeOfView(target, types)
    // With several link types between the two types the first one is the default.
    const fallback = sourceBound && targetBound
      ? defaultPeerLinkType(sourceBound.id, targetBound.id, defs)
      : undefined
    const sourceRows = kind === 'row' ? readSelection(peerViewId) : []
    const nextState = applyPeerSource(
      target.state,
      source.id,
      kind,
      linkType || fallback,
      sourceRows.map((row) => row.id),
    )
    const updated: View = { ...target, state: freeObject(nextState) }
    await mergeViewRef.current(target, surfaceNow.id, nextState)
    views = views.map((view) => (view.id === updated.id ? updated : view))
    const nextSurface = {
      ...surfaceNow,
      views: views.map((view) => ({
        ...view,
        pane: view.pane ?? 'center',
        position: view.position ?? 0,
        state: freeObject(view.state),
      })),
    }
    workspaceRef.current = nextSurface
    queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
    } catch (reason) {
      reportWriteError(reason)
    }
  }

  openComposeAgentRef.current = (pinnedContext) => {
    void (async () => {
      captureAgentOpener()
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || !docNow) {
        setFieldsEditColumnId(null)
        setPaletteStartAddView(false)
        setPaletteSourceTargetViewId(null)
        setPaletteStartNewFromTemplate(false)
        setPaletteMode('ai')
        setPaletteEpoch((value) => value + 1)
        return
      }
      let runs = queryClient.getQueryData<AgentRunSummary[]>(['agent-runs'])
      if (!runs) {
        try {
          runs = await listAgentRuns()
          queryClient.setQueryData(['agent-runs'], runs)
        } catch (reason: unknown) {
          reportWriteError(reason)
          runs = []
        }
      }
      const views = viewRows(surfaceNow.views)
      const openIds = new Set(layoutViews(docNow.layout))
      const openAgentView = views.find((view) => view.type === 'agent' && openIds.has(view.id))
      if (openAgentView && !pinnedContext) {
        const runId = String(openAgentView.state.run_id ?? '')
        if (runId) {
          openAgentRunRef.current({
            id: runId,
            title: openAgentView.title,
            view_id: openAgentView.id,
            tab_open: true,
          })
          return
        }
      }
      const context = pinnedContext ?? readUiContext()
      const picked = pinnedContext
        ? null
        : pickEmptyComposeRun(
            runs,
            surfaceNow.id,
            views,
            layoutViews(docNow.layout),
          )
      try {
        const detail = picked
          ? await fetchAgentRun(picked.id)
          : await composeAgentRun({ context, workspace_id: surfaceNow.id })
        queryClient.setQueryData(['agent-run', detail.id], detail)
        queryClient.setQueryData<AgentRunSummary[] | undefined>(['agent-runs'], (current) => {
          const base = current ?? []
          const index = base.findIndex((item) => item.id === detail.id)
          if (index < 0) return [detail, ...base]
          const next = [...base]
          next[index] = { ...next[index], ...detail }
          return next
        })
        openAgentRunRef.current({ ...detail, tab_open: true })
      } catch (reason: unknown) {
        reportWriteError(reason)
      }
    })()
  }

  openAgentRunRef.current = (run) => {
    void (async () => {
      queryClient.removeQueries({ queryKey: ['agent-run', run.id] })
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || !docNow) return
      let views: View[] = viewRows(surfaceNow.views)
      let found = views.find((view) => view.type === 'agent' && String(view.state.run_id ?? '') === run.id)
      if (!found) {
        const id = crypto.randomUUID()
        const prompt = agentRunPrompt(run)
        const title = copy.agent
        found = {
          id,
          type: 'agent',
          title,
          pane: 'center',
          position: views.length,
          state: freeObject({ run_id: run.id, prompt }),
        }
        await api.post('/v1/views', {
          body: {
            id,
            workspace_id: surfaceNow.id,
            type: found.type,
            title: found.title,
            pane: 'center',
            position: views.length,
            state: freeObject(found.state),
          },
        })
        views = [...views, found]
        const nextSurface = {
          ...surfaceNow,
          views: views.map((view) => ({
            ...view,
            pane: view.pane ?? 'center',
            position: view.position ?? 0,
            state: freeObject(view.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      }
      const patch: { view_id?: string; tab_open?: boolean } = {}
      if (found.id !== run.view_id) patch.view_id = found.id
      if (run.tab_open === false) patch.tab_open = true
      if (patch.view_id || patch.tab_open) {
        void patchAgentRun(run.id, patch).catch((reason: unknown) => reportWriteError(reason))
      }
      const current = docRef.current
      if (!current) return
      if (layoutViews(current.layout).includes(found.id)) {
        const pane = findTabs(current.layout, found.id)
        const sharesPane = Boolean(pane && pane.views.some((id) => id !== found.id))
        // An agent that already has its own dock pane only takes focus.
        // One sitting in another tab group is pulled out below, without
        // reordering the tabs it leaves behind.
        if (!sharesPane) {
          let next = current
          if (current.focus !== found.id) next = { ...current, focus: found.id }
          if (next !== current) commitDoc(next)
          window.dispatchEvent(new CustomEvent('braian-focus-agent-input', { detail: { runId: run.id } }))
          return
        }
      }
      const result = applyLayoutCommand(
        current,
        'ui.open_view',
        {
          id: found.id,
          zone: 'right',
          dock: 'edge',
          share: agentDockShare(
            current.layout,
            0.3,
            new Map(views.map((view) => [view.id, view.type])),
          ),
        },
        {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        },
      )
      if (result.handled && result.doc !== current) commitDoc(result.doc)
      window.dispatchEvent(new CustomEvent('braian-focus-agent-input', { detail: { runId: run.id } }))
    })().catch((reason: unknown) => reportWriteError(reason))
  }

  openAgentsTableRef.current = () => {
    void (async () => {
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || !docNow) return
      let views: View[] = viewRows(surfaceNow.views)
      let found = views.find((view) => view.type === 'agents')
      if (!found) {
        const id = crypto.randomUUID()
        found = {
          id,
          type: 'agents',
          title: copy.agents,
          pane: 'center',
          position: views.length,
          state: {},
        }
        await api.post('/v1/views', {
          body: {
            id,
            workspace_id: surfaceNow.id,
            type: found.type,
            title: found.title,
            pane: 'center',
            position: views.length,
            state: {},
          },
        })
        views = [...views, found]
        const nextSurface = {
          ...surfaceNow,
          views: views.map((view) => ({
            ...view,
            pane: view.pane ?? 'center',
            position: view.position ?? 0,
            state: freeObject(view.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      }
      const current = docRef.current
      if (!current || !found) return
      const open = layoutViews(current.layout).includes(found.id)
      const result = applyLayoutCommand(
        current,
        'ui.open_view',
        open ? { id: found.id } : { id: found.id, zone: 'center' },
        {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        },
      )
      if (result.handled && result.doc !== current) commitDoc(result.doc)
    })().catch((reason: unknown) => reportWriteError(reason))
  }

  openImportMappingsRef.current = () => {
    void queryClient.invalidateQueries({ queryKey: ['import-mappings'] })
    void (async () => {
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || !docNow) return
      let views: View[] = viewRows(surfaceNow.views)
      let found = views.find((view) => view.type === 'import_mappings')
      if (!found) {
        const id = crypto.randomUUID()
        found = {
          id,
          type: 'import_mappings',
          title: copy.importMappings,
          pane: 'center',
          position: views.length,
          state: {},
        }
        await api.post('/v1/views', {
          body: {
            id,
            workspace_id: surfaceNow.id,
            type: found.type,
            title: found.title,
            pane: 'center',
            position: views.length,
            state: {},
          },
        })
        views = [...views, found]
        const nextSurface = {
          ...surfaceNow,
          views: views.map((view) => ({
            ...view,
            pane: view.pane ?? 'center',
            position: view.position ?? 0,
            state: freeObject(view.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      }
      const current = docRef.current
      if (!current || !found) return
      const open = layoutViews(current.layout).includes(found.id)
      const result = applyLayoutCommand(
        current,
        'ui.open_view',
        open ? { id: found.id } : { id: found.id, zone: 'center' },
        {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        },
      )
      if (result.handled && result.doc !== current) commitDoc(result.doc)
    })().catch((reason: unknown) => reportWriteError(reason))
  }

  openTrashTableRef.current = () => {
    void queryClient.invalidateQueries({ queryKey: ['trash'] })
    void (async () => {
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || !docNow) return
      let views: View[] = viewRows(surfaceNow.views)
      let found = views.find((view) => view.type === 'trash')
      if (!found) {
        const id = crypto.randomUUID()
        found = {
          id,
          type: 'trash',
          title: copy.trash,
          pane: 'center',
          position: views.length,
          state: {},
        }
        await api.post('/v1/views', {
          body: {
            id,
            workspace_id: surfaceNow.id,
            type: found.type,
            title: found.title,
            pane: 'center',
            position: views.length,
            state: {},
          },
        })
        views = [...views, found]
        const nextSurface = {
          ...surfaceNow,
          views: views.map((view) => ({
            ...view,
            pane: view.pane ?? 'center',
            position: view.position ?? 0,
            state: freeObject(view.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      }
      const current = docRef.current
      if (!current || !found) return
      const open = layoutViews(current.layout).includes(found.id)
      // Tab onto the object table so Detail stays mounted for Restore.
      const anchor = views.find((view) => view.type === 'object_table')
      const result = applyLayoutCommand(
        current,
        'ui.open_view',
        open ? { id: found.id } : { id: found.id, target: anchor?.id, zone: 'center' },
        {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        },
      )
      if (result.handled && result.doc !== current) commitDoc(result.doc)
    })().catch((reason: unknown) => reportWriteError(reason))
  }

  openChannelsTableRef.current = () => {
    void queryClient.invalidateQueries({ queryKey: ['channels'] })
    void (async () => {
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || !docNow) return
      let views: View[] = viewRows(surfaceNow.views)
      let found = views.find((view) => view.type === 'channels')
      if (!found) {
        const id = crypto.randomUUID()
        found = {
          id,
          type: 'channels',
          title: copy.channels,
          pane: 'center',
          position: views.length,
          state: {},
        }
        await api.post('/v1/views', {
          body: {
            id,
            workspace_id: surfaceNow.id,
            type: found.type,
            title: found.title,
            pane: 'center',
            position: views.length,
            state: {},
          },
        })
        views = [...views, found]
        const nextSurface = {
          ...surfaceNow,
          views: views.map((view) => ({
            ...view,
            pane: view.pane ?? 'center',
            position: view.position ?? 0,
            state: freeObject(view.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      }
      const current = docRef.current
      if (!current || !found) return
      const open = layoutViews(current.layout).includes(found.id)
      const result = applyLayoutCommand(
        current,
        'ui.open_view',
        open ? { id: found.id } : { id: found.id, zone: 'center' },
        {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        },
      )
      if (result.handled && result.doc !== current) commitDoc(result.doc)
    })().catch((reason: unknown) => reportWriteError(reason))
  }

  openActivityViewRef.current = () => {
    void queryClient.invalidateQueries({ queryKey: ['activity'] })
    void (async () => {
      const surfaceNow = workspaceRef.current
      const docNow = docRef.current
      if (!surfaceNow || !docNow) return
      let views: View[] = viewRows(surfaceNow.views)
      let found = views.find((view) => view.type === 'activity')
      if (!found) {
        const id = crypto.randomUUID()
        found = {
          id,
          type: 'activity',
          title: copy.myActivity,
          pane: 'center',
          position: views.length,
          state: {},
        }
        await api.post('/v1/views', {
          body: {
            id,
            workspace_id: surfaceNow.id,
            type: found.type,
            title: found.title,
            pane: 'center',
            position: views.length,
            state: {},
          },
        })
        views = [...views, found]
        const nextSurface = {
          ...surfaceNow,
          views: views.map((view) => ({
            ...view,
            pane: view.pane ?? 'center',
            position: view.position ?? 0,
            state: freeObject(view.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      }
      const current = docRef.current
      if (!current || !found) return
      const open = layoutViews(current.layout).includes(found.id)
      const result = applyLayoutCommand(
        current,
        'ui.open_view',
        open ? { id: found.id } : { id: found.id, zone: 'center' },
        {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        },
      )
      if (result.handled && result.doc !== current) commitDoc(result.doc)
    })().catch((reason: unknown) => reportWriteError(reason))
  }

  openStructureViewRef.current = (structureKey: string, placement: { zone: 'center' | 'right'; target?: string } = { zone: 'center' }) => {
    const surfaceNow = workspaceRef.current
    const docNow = docRef.current
    if (!surfaceNow || !docNow) {
      announce(copy.workspaceOpeningWhenReady)
      return
    }
    const defs = cachedDefinitions(queryClient)
    void (async () => {
      try {
        let views: View[] = viewRows(surfaceNow.views)
        const matched = findStructureTreeView(views, structureKey, defs)
        let tree = matched ? views.find((view) => view.id === matched.id) : undefined
        if (!tree && surfaceNow.locked) {
          toast.error(copy.layoutLocked)
          return
        }
        const backfill = tree
          ? structureTreeBackfillState(tree, structureKey, defs, Boolean(surfaceNow.locked))
          : null
        if (tree && backfill) {
          const state = freeObject(backfill)
          await mergeViewRef.current(tree, surfaceNow.id, state)
          const updated: View = { ...tree, state }
          tree = updated
          views = views.map((view) => (view.id === updated.id ? updated : view))
        }
        if (!tree) {
          const id = crypto.randomUUID()
          const title = structureTreeViewTitle(structureKey, defs)
          const created: View = {
            id,
            type: 'structure_tree',
            title,
            pane: 'center',
            position: views.length,
            state: freeObject(structureTreeViewState(structureKey, defs)),
          }
          await api.post('/v1/views', {
            body: {
              id: created.id,
              workspace_id: surfaceNow.id,
              type: created.type,
              title: created.title,
              pane: 'center',
              position: views.length,
              state: freeObject(created.state),
            },
          })
          views = [...views, created]
          tree = created
        }
        const nextSurface = {
          ...surfaceNow,
          views: views.map((view) => ({
            ...view,
            pane: view.pane ?? 'center',
            position: view.position ?? 0,
            state: freeObject(view.state),
          })),
        }
        workspaceRef.current = nextSurface
        queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
        const current = docRef.current
        if (!current || !tree) return
        const openIds = layoutViews(current.layout)
        const target = resolveStructureOpenTarget(
          views,
          placement.target ?? current.focus,
          openIds,
          placement.zone,
        )
        placeOverride.current = placement.zone === 'right'
          ? { zone: 'right', ...(target ? { target } : {}) }
          : { target, zone: 'center' }
        const result = applyLayoutCommand(current, 'ui.open_view', {
          id: tree.id,
          zone: placement.zone,
          ...(target ? { target } : {}),
        }, {
          views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
          canonical: canonicalRef.current,
          place: placeOverride.current,
        })
        placeOverride.current = undefined
        if (result.handled && result.doc !== current) commitDoc(result.doc)
      } catch (reason) {
        reportWriteError(reason)
      }
    })()
  }

  openTypeViewRef.current = (typeId: string) => {
    const surfaceNow = workspaceRef.current
    const docNow = docRef.current
    if (!surfaceNow || !docNow) {
      // Notion 112: palette already closes on select — queue until doc+workspace paint.
      queueOpenTypeView(typeId)
      announce(copy.workspaceOpeningWhenReady)
      return
    }
    clearQueuedOpenTypeView()
    void (async () => {
      try {
      const defs = await loadDefinitions(queryClient, shellCatalogKey)
      const type = typeNames(defs).find((item) => item.id === typeId)
      if (!type || type.kind === 'link') return
      let views: View[] = viewRows(surfaceNow.views)
      let current = docRef.current
      const openIds = current ? layoutViews(current.layout) : []
      const openMatch = objectTableViewForType(views, type, openIds)
      const template = openMatch ?? objectTableTemplateForType(views, type)
      const id = crypto.randomUUID()
      const created: View = template
        ? cloneObjectTableView(template, id, views.length)
        : {
            id,
            type: 'object_table',
            title: type.plural,
            pane: 'center',
            position: views.length,
            state: freeObject({
              object_type: type.id,
              type_key: type.key,
              columns: ['number', 'name', 'type', 'status'],
              sort: 'number',
            }),
          }
      await api.post('/v1/views', {
        body: {
          id: created.id,
          workspace_id: surfaceNow.id,
          type: created.type,
          title: created.title,
          pane: 'center',
          position: views.length,
          state: freeObject(created.state),
        },
      })
      views = [...views, created]
      const nextSurface = { ...surfaceNow, views: views.map((view) => ({ ...view, pane: view.pane ?? 'center', position: view.position ?? 0, state: freeObject(view.state) })) }
      workspaceRef.current = nextSurface
      queryClient.setQueryData(['workspace', surfaceNow.id], nextSurface)
      current = docRef.current
      if (!current) return
      const result = applyLayoutCommand(current, 'ui.open_view', {
        id: created.id,
        zone: 'right',
        ...(openMatch ? { target: openMatch.id } : {}),
      }, {
        views: views.map((view) => ({ id: view.id, title: view.title, type: view.type })),
        canonical: canonicalRef.current,
        place: placeOverride.current,
      })
      if (result.handled && result.doc !== current) commitDoc(result.doc)
      } catch (reason) {
        reportWriteError(reason)
      }
    })()
  }


  const toggleLock = (item: ListedWorkspace) => {
    void api.post('/v1/workspaces', { body: {
        id: item.id,
        name: item.name,
        locked: !item.locked,
        share_token: item.share_token,
        layout: freeObject(item.layout ?? { tabs: [] }),
      } }).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      void queryClient.invalidateQueries({ queryKey: ['workspace', item.id] })
      push(item.locked ? copy.unlockWorkspace : copy.lockWorkspace)
    }).catch((reason: unknown) => {
      reportWriteError(reason)
    })
    setTabMenu(null)
  }

  const controlling = controllingAgentRuns(agentRunList.data ?? [])
  const agentControlled = controlling.length > 0
  const agentViews = agentMarkerViewIds(
    agentRunList.data ?? [],
    viewingRunId,
    viewRows(surface?.views ?? []),
  )
  const takeOver = () => {
    for (const run of controlling) {
      void takeOverAgentRun(run.id).then((detail) => {
        queryClient.setQueryData(['agent-run', run.id], detail)
        queryClient.setQueryData(['agent-runs'], (current: AgentRunSummary[] | undefined) =>
          current?.map((item) => item.id === detail.id ? { ...item, ...detail } : item))
      }).catch((reason: unknown) => reportWriteError(reason))
    }
  }

  return (
    <div className="app" data-agent-control={agentControlled ? 'true' : undefined} data-agent-session={viewingRunId && !agentControlled ? 'true' : undefined}>
      <header className="app-bar" ref={appBarRef} inert={agentControlled || undefined}>
        <div className="brand">
          <img src="/brand/braian-mark.svg" alt="" width={16} height={16} />
          <span>{copy.product}</span>
        </div>
        <nav className="tabs">
          {orderedWorkspaces.map((item, index) => (
            <button
              key={item.id}
              className={item.id === workspaceId ? 'tab active' : 'tab'}
              onClick={() => requestWorkspaceChange(item.id)}
              onContextMenu={(event) => {
                if (prefersNativeContextMenu(event.target)) return
                event.preventDefault()
                tabMenuTriggerRef.current = event.currentTarget
                setTabMenu({ x: event.clientX, y: event.clientY, id: item.id })
              }}
              onKeyDown={(event) => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                event.preventDefault()
                const box = event.currentTarget.getBoundingClientRect()
                tabMenuTriggerRef.current = event.currentTarget
                setTabMenu({ x: box.left, y: box.bottom, id: item.id })
              }}
            >
              {workspaceTabLabel(item.name, item.share_token, typeCatalog)}
              {index < 9 ? <span className="tab-index">{index + 1}</span> : null}
            </button>
          ))}
          <button
            type="button"
            className="tab tab-new"
            data-testid="workspace-new-button"
            aria-label={copy.newWorkspaceButton}
            title={copy.newWorkspaceButton}
            onClick={() => { void runCommand('workspace:new') }}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </nav>
        <span className="spacer" />
        <AgentPresence
          enabled={Boolean(userId)}
          onReview={(run) => {
            void patchAgentRun(run.id, { mode: 'foreground', tab_open: true }).catch((reason: unknown) => reportWriteError(reason))
            openAgentRunRef.current({ ...run, tab_open: true })
          }}
        />
        <CatalogSelector
          catalogId={workspaceCatalogRef(workspace.data ? overlaySessionCatalog(workspace.data) : null)?.catalogId ?? ''}
          disabled={Boolean(workspace.data?.locked)}
          onSelect={(catalogId) => {
            if (!workspace.data || workspace.data.id !== workspaceId) return
            window.dispatchEvent(new CustomEvent('braian-set-catalog', {
              detail: { scope: 'workspace', catalogId },
            }))
          }}
        />
        <UserMenu
          name={user.display_name}
          email={user.email}
          handle={user.handle}
          role={user.role}
          connection={isConnected(online, liveState) ? 'online' : 'offline'}
          theme={theme}
          locale={uiLocale}
          onToggleTheme={() => { void runCommand('theme:toggle') }}
          onSetLocale={(next: UiLocale) => { void runCommand('ui:set-language', { locale: next }) }}
          onOpenTrash={() => requestOpenTrashTable()}
          onSignOut={() => { void runCommand('session:sign-out') }}
        />
      </header>
      {agentControlled ? (
        <div className="agent-control-bar" data-testid="agent-control-bar">
          <span>{copy.agentUsingYourSession}</span>
          <Button type="button" variant="primary" data-testid="agent-take-over" autoFocus onClick={takeOver}>{copy.agentTakeOver}</Button>
        </div>
      ) : viewingRunId ? (
        <div className="agent-session-bar" data-testid="agent-session-bar">
          <span>{copy.agentViewingSession}</span>
          <Button
            type="button"
            variant="ghost"
            className="agent-mode"
            data-testid="agent-back"
            onClick={() => {
              const runId = viewingRunId
              requestBackToMySession()
              if (runId) {
                void patchAgentRun(runId, { hidden: true }).catch((reason: unknown) => reportWriteError(reason))
              }
            }}
          >
            {copy.agentBackToMine}
          </Button>
        </div>
      ) : null}
      <main className="workspace" data-testid="workspace" inert={agentControlled || undefined}>
        {doc && surface && !layoutHealPending ? (
          <WorkspaceDock
            doc={doc}
            views={viewRows(surface.views).map((view) => {
              const prompt = agentDockTabSessionLabel(view, agentRunList.data)
              return {
                ...view,
                title: view.type === 'agent' ? copy.agent : displayViewTitle(view, typeCatalog, openTypeKey),
                prompt,
                ownerLabel: sharedViewOwnerLabel(view, me.data?.user_id ?? undefined),
                sourceLabel: viewSourceLabel(view, typeCatalog, workspaceCatalogRef(surface), catalogNamesById, peerLabelFor(view)),
                sourceLocked: view.type === 'object_table' && isSourceLocked(view.state),
              }
            })}
            onChange={commitDoc}
            onSourceLabelPick={(viewId) => {
              sourceLabelPickerOpenRef.current = true
              void runCommand('view:select-source', { viewId })
            }}
            onToggleSourceLock={(viewId) => {
              void toggleViewSourceLockRef.current(viewId)
            }}
            agentViews={agentViews}
            renderView={(item) => {
              const full = viewRows(surface.views).find((view) => view.id === item.id)
              return full ? <ViewBody view={full} session={session} workspace={surface} catalogKey={shellCatalogKey} /> : <p>{copy.empty}</p>
            }}
            onAddView={(target) => {
              placeOverride.current = { target, zone: 'center' }
              setPaletteStartNewFromTemplate(false)
              setPaletteStartSelectSource(false)
              setPaletteSourceTargetViewId(null)
              setPaletteStartAddView(true)
              setPaletteMode('list')
            }}
          />
        ) : (
          <p data-testid="layout-heal-loading">{copy.loading}</p>
        )}
      </main>
      <div className="bottom-bar">
        <pre className="activity" data-testid="activity-log" data-live={liveState}>{logText}</pre>
        <StatusBar online={online} live={liveState} locked={Boolean(workspace.data?.locked)} inert={agentControlled} />
      </div>
      <ModelRevisionReloadBanner
        enabled={Boolean(
          workspace.data
          && (
            isDataModelWorkspace(workspace.data, nativeWorkspaceViews(viewRows(workspace.data.views), workspace.data.id))
            || nativeWorkspaceViews(viewRows(workspace.data.views), workspace.data.id).some((view) => view.type === 'class_attributes')
          ),
        )}
        loadedRevision={modelRevisionFromDefinitions(defs.data as Json | undefined)}
      />
      <ModelDraftHost />
      <ModelTableBeforeUnload />
      <ModelTableLeaveDialog />
      <ConsequenceHost session={session} />
      <SharedContextMenuHost feedbackEnabled={feedbackEnabled} />
      {feedbackEnabled ? (
        <FeedbackDialog
          open={feedbackOpen}
          onClose={() => {
            setFeedbackOpen(false)
            setFeedbackCapture(null)
          }}
          capture={feedbackCapture}
          user={{ handle: user.handle || '', role: user.role }}
          object={objectId ? {
            id: objectId,
            type: String(opened.data?.type ?? ''),
            key: String(jsonRecord(opened.data)?.key ?? ''),
            title: recordTitle(opened.data?.values as Json | undefined),
          } : null}
        />
      ) : null}
      <ConfigApplyDialog
        open={Boolean(configFiles)}
        files={configFiles ?? NO_FILES}
        onClose={() => setConfigFiles(null)}
        onOpenInReview={openConfigReview}
      />
      <SelectionHost session={session} />
      <LinkDropHost />
      {paletteMode ? (
        <CommandPalette
              fieldsMode={paletteMode === 'fields'}
              fieldsEditColumnId={fieldsEditColumnId}
              onFieldsConsumed={() => setFieldsEditColumnId(null)}
          key={`${paletteMode}:${paletteEpoch}:${paletteStartAddView ? 'add-view' : paletteStartSelectSource ? 'select-source' : paletteStartNewFromTemplate ? 'new-template' : paletteStartSwitchCatalog ? 'switch-catalog' : 'root'}`}
          ai={paletteMode === 'ai'}
          session={session}
          onAgentRun={(run) => openAgentRunRef.current(run)}
          workspaces={orderedWorkspaces}
          views={workspace.data?.views ?? []}
          viewerId={me.data?.user_id ?? undefined}
          workspaceReady={Boolean(workspace.data && doc)}
          catalogKey={shellCatalogKey}
          feedbackEnabled={feedbackEnabled}
          onSendFeedback={openFeedback}
          theme={theme}
          onSignOut={() => { void runCommand('session:sign-out') }}
          focusViewId={doc?.focus ?? null}
          sourceTargetViewId={paletteSourceTargetViewId}
          startAddView={paletteStartAddView}
          startSelectSource={paletteStartSelectSource}
          startNewFromTemplate={paletteStartNewFromTemplate}
          startSwitchCatalog={paletteStartSwitchCatalog}
          workspaceCatalogId={workspaceCatalogRef(workspace.data)?.catalogId ?? ''}
          onSelectSourceType={(typeId, targetViewId) => {
            void applyViewTypeSourceRef.current(typeId, targetViewId)
          }}
          onSelectSourcePeer={(peerViewId, linkType, targetViewId) => {
            void applyViewPeerSourceRef.current(peerViewId, targetViewId, linkType)
          }}
          onPrepareAddView={() => {
            const focus = docRef.current?.focus
            placeOverride.current = focus ? { target: focus, zone: 'center' } : { zone: 'center' }
          }}
          onPrepareOpenStructure={() => {
            const focus = docRef.current?.focus
            placeOverride.current = focus ? { target: focus, zone: 'center' } : { zone: 'center' }
          }}
          onClose={() => {
            disarmPaletteQueryBuffer()
            placeOverride.current = undefined
            setPaletteStartAddView(false)
            setPaletteStartSelectSource(false)
            setPaletteSourceTargetViewId(null)
            setPaletteStartNewFromTemplate(false)
            setPaletteStartSwitchCatalog(false)
            const opener = fieldsOpenerRef.current
            fieldsOpenerRef.current = null
            const restoreSourceLabel = sourceLabelPickerOpenRef.current
            sourceLabelPickerOpenRef.current = false
            if (paletteModeRef.current === 'fields' && opener) {
              // A backdrop mousedown tears the overlay down before the click lands
              // on the page underneath; restore after that click or it steals focus.
              window.setTimeout(() => {
                if (opener.isConnected) opener.focus()
              }, 0)
            }
            setPaletteMode(null)
            window.setTimeout(() => {
              if (paletteModeRef.current) return
              restoreRememberedFocusIfLost()
            }, 0)
            if (restoreSourceLabel) {
              window.setTimeout(() => {
                document.querySelector<HTMLButtonElement>('.pane.focused [data-testid="view-source-label"]')?.focus()
              }, 0)
            }
          }}
        />
      ) : null}
      {tabMenu ? workspaces.data?.workspaces.filter((item) => item.id === tabMenu.id).map((item) => (
        <WorkspaceTabMenu
          key={item.id}
          x={tabMenu.x}
          y={tabMenu.y}
          locked={Boolean(item.locked)}
          last={orderedWorkspaces.length <= 1}
          canShare={Boolean(item.share_token)}
          onToggleLock={() => toggleLock(item)}
          onCopyShare={() => {
            if (!item.share_token) return
            const link = `${window.location.origin}/share/${item.share_token}`
            void copyText(link).then((ok) => {
              if (ok) push(copy.copyShare)
            })
            setTabMenu(null)
          }}
          onDelete={() => {
            setTabMenu(null)
            setDeleteError('')
            setDeleteConfirm({ id: item.id, name: item.name })
          }}
        />
      )) : null}
      {stopShareConfirm ? (
        <Dialog open onOpenChange={(open) => { if (!open) setStopShareConfirm(null) }}>
          <DialogContent data-testid="view-stop-share-dialog">
            <DialogTitle>{copy.stopSharing}</DialogTitle>
            <DialogDescription>{copy.stopSharingConfirm}</DialogDescription>
            <p>{stopShareConfirm.title}</p>
            <div className="dialog-actions">
              <Button type="button" variant="default" onClick={() => setStopShareConfirm(null)}>{copy.cancel}</Button>
              <Button
                type="button"
                variant="danger"
                data-testid="view-stop-share-confirm"
                autoFocus
                onClick={() => {
                  const id = stopShareConfirm.id
                  setStopShareConfirm(null)
                  void shareViewRef.current(id, false)
                }}
              >
                {copy.stopSharing}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      {deleteConfirm ? (
        <Dialog open onOpenChange={(open) => { if (!open && !deleteBusy) setDeleteConfirm(null) }}>
          <DialogContent data-testid="workspace-delete-dialog">
            <DialogTitle>{copy.deleteWorkspace}</DialogTitle>
            <DialogDescription>{copy.deleteWorkspaceConfirm}</DialogDescription>
            <p>{workspaceDisplayName(deleteConfirm.name, workspaces.data?.workspaces.find((w) => w.id === deleteConfirm.id)?.share_token)}</p>
            {deleteError ? <p className="error" data-testid="workspace-delete-error">{deleteError}</p> : null}
            <div className="dialog-actions">
              <Button type="button" variant="default" disabled={deleteBusy} onClick={() => setDeleteConfirm(null)}>{copy.cancel}</Button>
              <Button
                type="button"
                variant="danger"
                data-testid="workspace-delete-confirm"
                disabled={deleteBusy}
                autoFocus
                onClick={() => { void deleteWorkspace(deleteConfirm.id) }}
              >
                {copy.deleteWorkspace}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
      <DeleteObjectsHost />
      <ChannelsHost />
      <ActivityHost />
      <ImportScreen />
      {help ? <HelpDialog onClose={() => setHelp(false)} placeholder={commandPlaceholder(typeCatalog)} /> : null}
      <Toaster theme={theme} />
    </div>
  )
}

export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('admin@braian.io')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  return (
    <div className="login">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void api.post('/v1/login', { body: { email, password } })
            .then(onDone)
            .catch((reason: unknown) => {
              setError(writeErrorMessage(reason) ?? copy.loginFailed)
            })
        }}
      >
        <div className="brand">
          <img src="/brand/braian-mark.svg" alt="" width={16} height={16} />
          <span>{copy.product}</span>
        </div>
        <h1>{copy.loginTitle}</h1>
        <label>
          {copy.email}
          <Input
            data-testid="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'login-error' : undefined}
          />
        </label>
        <label>
          {copy.password}
          <Input
            data-testid="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'login-error' : undefined}
          />
        </label>
        {error ? <p className="error" role="alert" id="login-error" data-testid="login-error">{error}</p> : null}
        <Button type="submit" variant="primary">{copy.signIn}</Button>
      </form>
    </div>
  )
}

function ViewBody({ view, session, workspace, catalogKey }: { view: View; session: Session; workspace: Workspace; catalogKey: string }) {
  if (view.type === 'structure_tree') return <StructureTree session={session} view={view} catalogKey={catalogKey} />
  if (view.type === 'assortment_list') return <AssortmentList session={session} />
  if (view.type === 'object_table') {
    const sourceKey = String(view.state?.type_key ?? view.state?.object_type ?? '')
    const catalogOverride = String((view.state as { catalogOverride?: { catalogId?: string } } | undefined)?.catalogOverride?.catalogId ?? '')
    return <ObjectTable key={`${view.id}:${sourceKey}:${catalogOverride}`} session={session} view={view} workspace={workspace} />
  }
  if (view.type === 'object_detail') return <ObjectDetail session={session} />
  if (view.type === 'graph') return <GraphView session={session} view={view} />
  if (view.type === 'history') return <HistoryView session={session} />
  if (view.type === 'class_attributes') return <ClassAttributes session={session} />
  if (view.type === 'object_types' || view.type === 'link_types' || view.type === 'value_lists' || view.type === 'value_list_values' || view.type === 'units') {
    return <ModelTableView view={view} draftScope={{ userId: session.userId, workspaceId: session.workspaceId ?? '' }} />
  }
  if (view.type === 'data_model') {
    return (
      <DataModel
        view={view}
        draftScope={{ userId: session.userId, workspaceId: session.workspaceId ?? '' }}
      />
    )
  }
  if (view.type === 'attribute_definitions') return <AttributeDefinitions />
  if (view.type === 'agent') {
    const prompt = String(view.state?.prompt ?? '').trim()
    return <AgentView runId={String(view.state.run_id ?? '')} title={prompt || view.title} push={session.push} />
  }
  if (view.type === 'agents') return <AgentsTable />
  if (view.type === 'trash') return <TrashTable catalogKey={catalogKey} onOpenObject={(id) => session.openTrashObject(id)} />
  if (view.type === 'channels') return <ChannelsView catalogKey={catalogKey} />
  if (view.type === 'activity') {
    return (
      <ActivityView
        view={view}
        workspaceId={workspace.id}
        catalogKey={catalogKey}
        onOpenObject={({ id, deleted }) => {
          if (deleted) session.openTrashObject(id)
          else session.setObjectId(id)
        }}
        onOpenProposal={(id) => session.setProposalId(id)}
      />
    )
  }
  if (view.type === 'proposal') return <ProposalView session={session} />
  if (view.type === 'proposal_list') return <ProposalListView session={session} />
  if (view.type === 'import_mappings') return <ImportMappingsView view={view} workspace={workspace} />
  if (view.type === 'catalogs') return <CatalogsView />
  if (view.type === 'batch_log') return <BatchLog />
  if (view.type === 'job_history') return <JobHistory view={view} />
  if (view.type === 'embed') return <EmbedView session={session} view={view} />
  // Dropped / unknown types must never paint a removed pane (e.g. old ModelNav/Preview).
  if (!isKnownViewType(view.type)) {
    return <StateNote tone="empty" title={copy.unknownView} detail={copy.unknownViewDetail} />
  }
  return <StateNote tone="empty" title={copy.unknownView} detail={copy.unknownViewDetail} />
}

function treeRowDomId(structureKey: string, key: string) {
  return `tree-row-${structureKey}-${key}`
}

type TreeEntry = {
  structureKey: string
  key: string
  id: string
  parentKey: string | null
  depth: number
  kids: boolean
  open: boolean
  count: number
}

export function StructureTree({ session, view, catalogKey }: { session: Session; view: View; catalogKey?: string }) {
  const treeCatalogKey = catalogKey || activeCatalog()
  const defs = useQuery({
    queryKey: ['definitions', treeCatalogKey],
    queryFn: () => inCatalog(treeCatalogKey, () => api.get('/v1/definitions')),
    enabled: Boolean(treeCatalogKey),
  })
  const counts = useQuery({
    queryKey: ['group-counts', treeCatalogKey],
    queryFn: () => inCatalog(treeCatalogKey, () => api.get('/v1/search', { params: { query: { group: "groups", per_page: 250 } } })),
    enabled: Boolean(treeCatalogKey),
  })
  const [openKeys, setOpenKeys] = useState<string[]>(() => (view.state.expanded as string[] | undefined) ?? [])
  const [menu, setMenu] = useState<{ x: number; y: number; row: TreeEntry } | null>(null)
  const [editing, setEditing] = useState<{ row: TreeEntry; mode: 'rename' | 'child' | 'sibling' | 'key'; value: string } | null>(null)
  const [dropId, setDropId] = useState<string | null>(null)
  const [dropMode, setDropMode] = useState<TreeDropMode | null>(null)
  const [dropDenyId, setDropDenyId] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState('')
  const [dropError, setDropError] = useState('')
  const [pendingDrop, setPendingDrop] = useState<{
    ids: string[]
    groups: Record<string, GroupPatchValue>
    impact: string
    title: string
    confirmLabel?: string
  } | null>(null)
  const dropWriteRef = useRef(false)
  const shiftHeld = useRef(false)
  const hoverRef = useRef<{ row: TreeEntry; typeKeys: string[] } | null>(null)
  const paintDropRef = useRef<(row: TreeEntry, typeKeys: string[], shift: boolean) => void>(() => {})
  const queryClient = useQueryClient()
  useEffect(() => {
    const sync = (event: KeyboardEvent) => {
      if (event.key !== 'Shift') return
      shiftHeld.current = event.type === 'keydown'
      const hover = hoverRef.current
      if (!hover) return
      paintDropRef.current(hover.row, hover.typeKeys, shiftHeld.current)
    }
    window.addEventListener('keydown', sync)
    window.addEventListener('keyup', sync)
    return () => {
      window.removeEventListener('keydown', sync)
      window.removeEventListener('keyup', sync)
    }
  }, [])
  const allStructures = (defs.data?.structures as Json[] | undefined) ?? []
  const boundStructureKey = String(view.state?.structure_key ?? view.state?.structure ?? '').trim()
  const structures = boundStructureKey
    ? allStructures.filter((structure) => String(structure.key ?? '') === boundStructureKey)
    : allStructures
  const typeKey = session.workspaceType || session.listType || ''
  const typeRow = ((defs.data?.types as Json[]) ?? []).find((item) => String(item.key) === typeKey)
  const allowedTrees = Array.isArray(typeRow?.structures) ? (typeRow.structures as unknown[]).map(String) : null
  const unplacedCounts = useQueries({
    queries: structures.map((structure) => {
      const token = String(structure.id ?? structure.key)
      const shown = allowedTrees == null
        ? true
        : allowedTrees.length > 0 && (allowedTrees.includes(token) || allowedTrees.includes(String(structure.key)))
      return {
        queryKey: ['unplaced', treeCatalogKey, String(typeRow?.id ?? ''), token],
        enabled: Boolean(typeRow?.id) && shown && Boolean(treeCatalogKey),
        queryFn: () => inCatalog(treeCatalogKey, () => api.get('/v1/types/{id}/unplaced', { params: { path: { id: String(typeRow?.id) }, query: { structure: token } } })),
      }
    }),
  })
  const countOf = (structure: string, key: string) => {
    const groups = (counts.data?.groups as Json[] | undefined) ?? []
    const hit = groups.find((group) => String(group.key) === `${structure}:${key}`)
    return Number(hit?.found ?? 0)
  }
  const toggle = (key: string) => {
    setOpenKeys((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]))
  }
  const entries: TreeEntry[] = []
  for (const structure of structures) {
    const groups = (structure.groups as Json[]) ?? []
    const structureKey = String(structure.key)
    const walk = (parentId: string | undefined, parentKey: string | null, depth: number) => {
      for (const group of groups) {
        const child = parentId ? String(group.parent ?? '') === parentId : !group.parent
        if (!child) continue
        const key = String(group.key)
        const id = String(group.id)
        const kids = groups.some((item) => String(item.parent ?? '') === id)
        const open = openKeys.includes(key) || openKeys.includes(id) || openKeys.includes(`${structureKey}:${key}`) || openKeys.includes(`${String(structure.id ?? '')}:${id}`)
        entries.push({ structureKey, key, id, parentKey, depth, kids, open, count: countOf(structureKey, key) })
        if (kids && open) walk(id, key, depth + 1)
      }
    }
    walk(undefined, null, 0)
    const token = String(structure.id ?? structure.key)
    const shown = allowedTrees == null
      ? Boolean(typeRow)
      : allowedTrees.includes(token) || allowedTrees.includes(structureKey)
    if (shown) {
      const found = Number(unplacedCounts[structures.indexOf(structure)]?.data?.count ?? 0)
      entries.push({
        structureKey,
        key: 'unplaced',
        id: `${token}:unplaced`,
        parentKey: null,
        depth: 0,
        kids: false,
        open: false,
        count: found,
      })
    }
  }
  const activeIndex = entries.findIndex((row) => session.group === `${row.structureKey}:${row.key}`)
  const activeRow = activeIndex >= 0 ? entries[activeIndex] : undefined
  useEffect(() => {
    if (!activeRow) return
    document.getElementById(treeRowDomId(activeRow.structureKey, activeRow.key))?.scrollIntoView({ block: 'nearest' })
  }, [session.group, entries.length])
  const restoredTreeSelection = useRef('')
  useLayoutEffect(() => {
    const selected = treeSelectedGroup(view.state)
    if (!selected) return
    const token = `${selected.structureKey}:${selected.groupKey}`
    const mark = `${view.id}:${token}`
    if (restoredTreeSelection.current === mark) return
    restoredTreeSelection.current = mark
    const structure = ((defs.data?.structures as Json[] | undefined) ?? [])
      .find((item) => String(item.key) === selected.structureKey || String(item.id) === selected.structureKey)
    publishTreeNode(view.id, {
      structureId: String(structure?.id ?? view.state?.structure_id ?? ''),
      structureKey: selected.structureKey,
      groupKey: selected.groupKey,
    })
    if (session.group !== token) session.setGroup(token)
  }, [view.id, view.state, defs.data, session])
  useEffect(() => {
    if (!session.group) return
    const [structureKey, groupKey] = session.group.split(':')
    if (!structureKey || !groupKey) return
    const structure = ((defs.data?.structures as Json[] | undefined) ?? [])
      .find((item) => String(item.key) === structureKey || String(item.id) === structureKey)
    publishTreeNode(view.id, { structureId: String(structure?.id ?? ''), structureKey, groupKey })
  }, [session.group, view.id, defs.data])
  useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest('[data-testid="context-menu"], [data-testid="delete-group"]')) return
      setMenu(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [menu])
  useEffect(() => {
    if (!editing) return
    const close = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest('[data-testid="tree-edit"]')) return
      setEditing(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [editing])
  const selectGroup = (structureKey: string, groupKey: string) => {
    const structure = ((defs.data?.structures as Json[] | undefined) ?? [])
      .find((item) => String(item.key) === structureKey || String(item.id) === structureKey)
    const token = `${structureKey}:${groupKey}`
    publishTreeNode(view.id, {
      structureId: String(structure?.id ?? view.state?.structure_id ?? ''),
      structureKey,
      groupKey,
    })
    persistTreeSelection(view, structureKey, groupKey)
    session.setGroup(token)
  }
  const choose = (index: number) => {
    const row = entries[index]
    if (!row) return
    selectGroup(row.structureKey, row.key)
  }
  const propose = async (name: string, args: Json) => {
    setMenu(null)
    try {
      const result = await stageModel(name, args)
      setEditing(null)
      const id = operationId(result)
      if (id && name.includes('delete')) {
        publishProposal(id)
        session.setProposalId(id)
        session.push(copy.proposed)
      } else {
        session.push(`${copy.unsavedChanges}`)
      }
    } catch (reason) {
      reportWriteError(reason)
    }
  }
  const startEdit = (row: TreeEntry, mode: 'rename' | 'child' | 'sibling' | 'key') => {
    if (row.key === 'unplaced') return
    setMenu(null)
    if (mode === 'child' && !openKeys.includes(row.key)) setOpenKeys((current) => [...current, row.key])
    const value = mode === 'rename'
      ? structureCaption(row.key, defs.data, row.structureKey)
      : mode === 'key'
        ? row.key
        : ''
    setEditing({ row, mode, value })
  }
  const commitEdit = (typedRaw?: string) => {
    if (!editing) return
    const { row, mode } = editing
    const typed = (typedRaw ?? editing.value).trim()
    if (!typed) {
      setEditing(null)
      return
    }
    if (typedRaw != null) setEditing({ ...editing, value: typedRaw })
    if (mode === 'rename') {
      if (typed === structureCaption(row.key, defs.data, row.structureKey) || typed === row.key) {
        setEditing(null)
        return
      }
      void propose('model.rename_group', { structure: row.structureKey, group: row.key, label: typed })
      return
    }
    if (mode === 'key') {
      if (typed === row.key) {
        setEditing(null)
        return
      }
      void propose('model.rename_group_key', { structure: row.structureKey, group: row.key, new_key: typed })
      return
    }
    const name = groupKeyFromLabel(typed)
    if (!name) {
      setEditing(null)
      return
    }
    const parent = mode === 'child' ? row.key : row.parentKey
    void propose('model.create_group', {
      structure: row.structureKey,
      group: name,
      label: typed,
      ...(parent ? { parent } : {}),
    })
  }
  const openMenu = (row: TreeEntry, x: number, y: number) => {
    selectGroup(row.structureKey, row.key)
    if (row.key === 'unplaced') {
      setMenu(null)
      return
    }
    setMenu({
      row,
      x: Math.max(8, Math.min(x, window.innerWidth - 220)),
      y: Math.max(8, Math.min(y, window.innerHeight - 240)),
    })
  }
  const groupsOf = (structureKey: string) => {
    const structure = structures.find((item) => String(item.key) === structureKey)
    return ((structure?.groups as Json[]) ?? []).map((group) => ({
      id: String(group.id),
      parent: group.parent ? String(group.parent) : null,
    }))
  }
  const typeCatalog = typeNames(defs.data)
  const entityTypesForRow = (row: TreeEntry) => {
    const structure = structures.find((item) => String(item.key) === row.structureKey)
    const structureId = String(structure?.id ?? row.structureKey)
    return entityTypesForStructure(row.structureKey, structureId, typeCatalog)
  }
  const openMenuAt = (row: TreeEntry, x: number, y: number) => {
    openMenu(row, x, y)
  }
  const openContextMenuForTarget = (target: EventTarget | null, row: TreeEntry) => {
    if (!(target instanceof Element)) return
    const box = target.getBoundingClientRect()
    openMenuAt(row, box.left + Math.min(box.width, 48), box.top + box.height / 2)
  }
  const groupLabelOf = (row: TreeEntry) => (
    row.key === 'unplaced' ? copy.unplaced : structureCaption(row.key, defs.data, row.structureKey)
  )
  const decideObjectDrop = (row: TreeEntry, typeKeys: string[], shift: boolean) => {
    const structure = structures.find((item) => String(item.key) === row.structureKey)
    return treeDropDecision({
      loading: defs.isLoading,
      defs: defs.data,
      structureId: String(structure?.id ?? row.structureKey),
      structureKey: row.structureKey,
      structureLabel: structureCaption(row.structureKey, defs.data, row.structureKey),
      groupKey: row.key,
      groupLabel: groupLabelOf(row),
      draggedTypes: typeKeys,
      mode: shift || shiftHeld.current ? 'move' : 'add',
    })
  }
  paintDropRef.current = (row, typeKeys, shift) => {
    const decision = decideObjectDrop(row, typeKeys, shift)
    if (!decision.accept) {
      setDropId((current) => (current === row.id ? null : current))
      setDropMode(null)
      setDropDenyId(row.id)
      setDropHint(decision.hint)
      setLinkDragHint(decision.hint)
      return
    }
    setDropHint('')
    setLinkDragHint(decision.hint)
    setDropDenyId((current) => (current === row.id ? null : current))
    setDropMode(decision.mode)
    setDropId(row.id)
  }
  const placeObjects = async (ids: string[], groups: Record<string, GroupPatchValue>) => {
    if (dropWriteRef.current || ids.length === 0) return
    dropWriteRef.current = true
    setDropHint('')
    setPendingDrop(null)
    try {
      const loaded = await loadTreeDropTargets(ids, new Map())
      const written = await commitTreeDrop({
        targets: loaded.targets,
        groups,
        onSaved: async (saved) => {
          await applyObjectWrite(queryClient, saved)
        },
      })
      void queryClient.invalidateQueries({ queryKey: ['group-counts'] })
      void queryClient.invalidateQueries({ queryKey: ['unplaced'] })
      const failed = [...loaded.failed, ...written.failed]
      setDropError(failed.length > 0 ? treeDropFailureMessage(failed, written.applied.length) : '')
    } finally {
      dropWriteRef.current = false
    }
  }
  const onObjectDragOver = (row: TreeEntry, event: ReactDragEvent<HTMLButtonElement>) => {
    if (!linkDragActive(event.dataTransfer.types)) return false
    event.preventDefault()
    const dragged = linkDragPayload()
    const typeKeys = dragged.map((item) => item.typeKey)
    hoverRef.current = { row, typeKeys }
    const decision = decideObjectDrop(row, typeKeys, event.shiftKey)
    paintDropRef.current(row, typeKeys, event.shiftKey)
    event.dataTransfer.dropEffect = decision.accept ? 'copy' : 'none'
    return true
  }
  const onObjectDrop = (row: TreeEntry, event: ReactDragEvent<HTMLButtonElement>) => {
    if (!linkDragActive(event.dataTransfer.types)) return false
    event.preventDefault()
    event.stopPropagation()
    setDropId(null)
    setDropMode(null)
    setDropDenyId(null)
    hoverRef.current = null
    const fromEvent = readLinkDrag(event.dataTransfer.getData(linkDragMime))
    const carried = fromEvent.length > 0 ? fromEvent : linkDragPayload()
    const matchingResolver = takeLinkDragMatchingIdsResolver()
    const shift = event.shiftKey
    endLinkDrag()
    void (async () => {
      let ids: string[]
      try {
        ids = matchingResolver
          ? [...new Set(await matchingResolver())]
          : [...new Set(carried.map((item) => item.id).filter(Boolean))]
      } catch (reason: unknown) {
        setDropError(writeErrorMessage(reason) ?? copy.writeFailed)
        return
      }
      if (ids.length === 0) return
      setDropError('')
      const typeKeys = linkDragTypeKeys(ids, carried)
      const decision = decideObjectDrop(row, typeKeys, shift)
      if (!decision.accept) {
        setDropHint(decision.hint)
        return
      }
      const plainBulk = Boolean(matchingResolver) && tableCopyNeedsConfirm(ids.length)
      const impact = plainBulk ? tableCopyConfirmMessage(ids.length) : decision.confirm
      if (impact) {
        setPendingDrop({
          ids,
          groups: decision.groups,
          impact,
          title: plainBulk ? copy.bulkWrite : treeDropVerb(decision.mode),
          confirmLabel: plainBulk ? copy.bulkWrite : treeDropVerb(decision.mode),
        })
        return
      }
      void placeObjects(ids, decision.groups)
    })()
    return true
  }
  return (
    <div
      className="tree"
      data-testid="structure-tree"
      role="tree"
      tabIndex={0}
      aria-activedescendant={activeRow ? treeRowDomId(activeRow.structureKey, activeRow.key) : undefined}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement) return
        if (event.key === 'Escape') {
          setMenu(null)
          setEditing(null)
          return
        }
        if (event.key === 'F2' && activeRow) {
          event.preventDefault()
          startEdit(activeRow, 'rename')
          return
        }
        if (event.key === 'Insert' && activeRow) {
          event.preventDefault()
          startEdit(activeRow, 'child')
          return
        }
        if ((event.key === 'Delete' || event.key === 'Backspace') && activeRow && activeRow.key !== 'unplaced') {
          event.preventDefault()
          setMenu(null)
          void propose('model.delete_group', { structure: activeRow.structureKey, group: activeRow.key })
          return
        }
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          if (activeRow) {
            const target = document.getElementById(treeRowDomId(activeRow.structureKey, activeRow.key))
            if (target) openContextMenuForTarget(target, activeRow)
            return
          }
          for (const structure of structures) {
            const structureKey = String(structure.key)
            if (session.group !== `${structureKey}:${structureKey}`) continue
            const target = document.querySelector<HTMLElement>(`[data-testid="structure-root"][data-structure-key="${structureKey}"]`)
            if (target) {
              openContextMenuForTarget(target, {
                structureKey,
                key: structureKey,
                id: `${structureKey}:root`,
                parentKey: null,
                depth: -1,
                kids: true,
                open: true,
                count: 0,
              })
            }
            return
          }
          return
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        if (entries.length === 0) return
        const next = event.key === 'ArrowDown'
          ? Math.min(entries.length - 1, activeIndex + 1)
          : event.key === 'ArrowUp'
            ? Math.max(0, activeIndex < 0 ? entries.length - 1 : activeIndex - 1)
            : event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? entries.length - 1
                : Math.max(0, activeIndex)
        choose(next)
      }}
    >
      {dropHint ? <p className="warn" data-testid="tree-drop-hint">{dropHint}</p> : null}
      {dropError ? <p className="error" role="alert" data-testid="tree-drop-error">{dropError}</p> : null}
      {structures.map((structure) => {
        const structureKey = String(structure.key)
        const rows = entries.filter((row) => row.structureKey === structureKey)
        return (
          <div key={structureKey}>
            <button
              type="button"
              data-testid="structure-root"
              data-structure-key={structureKey}
              aria-pressed={session.group === `${structureKey}:${structureKey}`}
              className={session.group === `${structureKey}:${structureKey}` ? 'tree-row on' : 'tree-row'}
              onClick={() => selectGroup(structureKey, structureKey)}
              onContextMenu={(event) => {
                if (prefersNativeContextMenu(event.target)) return
                event.preventDefault()
                openMenuAt(
                  {
                    structureKey,
                    key: structureKey,
                    id: `${structureKey}:root`,
                    parentKey: null,
                    depth: -1,
                    kids: true,
                    open: true,
                    count: 0,
                  },
                  event.clientX,
                  event.clientY,
                )
              }}
            >
              {structureCaption(structureKey, defs.data, structureKey)}
            </button>
            {rows.map((row) => {
              const selected = session.group === `${structureKey}:${row.key}`
              const Icon = row.kids ? (row.open ? FolderOpen : Folder) : File
              return (
                <div key={row.id} className="tree-branch">
                  <button
                    type="button"
                    id={treeRowDomId(structureKey, row.key)}
                    role="treeitem"
                    aria-selected={selected}
                    aria-expanded={row.kids ? row.open : undefined}
                    tabIndex={-1}
                    draggable
                    data-tree-drop={dropId === row.id && dropMode ? dropMode : undefined}
                    data-tree-deny={dropDenyId === row.id ? 'true' : undefined}
                    className={dropId === row.id ? 'tree-row drop' : selected ? 'tree-row on' : 'tree-row'}
                    style={{ paddingLeft: 8 + row.depth * 16 }}
                    onClick={() => selectGroup(structureKey, row.key)}
                    onContextMenu={(event) => {
                      if (prefersNativeContextMenu(event.target)) return
                      event.preventDefault()
                      openMenu(row, event.clientX, event.clientY)
                    }}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', JSON.stringify({ structureKey, id: row.id, key: row.key }))
                      event.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragEnter={(event) => {
                      onObjectDragOver(row, event)
                    }}
                    onDragOver={(event) => {
                      if (onObjectDragOver(row, event)) return
                      event.preventDefault()
                      setDropMode(null)
                      setDropDenyId((current) => (current === row.id ? null : current))
                      setDropId(row.id)
                    }}
                    onDragLeave={(event) => {
                      const next = event.relatedTarget
                      if (next instanceof Node && event.currentTarget.contains(next)) return
                      if (hoverRef.current?.row.id === row.id) hoverRef.current = null
                      setDropId((current) => (current === row.id ? null : current))
                      setDropDenyId((current) => (current === row.id ? null : current))
                      setDropMode(null)
                      setLinkDragHint(null)
                    }}
                    onDrop={(event) => {
                      if (onObjectDrop(row, event)) return
                      event.preventDefault()
                      setDropId(null)
                      const raw = event.dataTransfer.getData('text/plain')
                      if (!raw) return
                      let dragged: { structureKey?: string; id?: string; key?: string }
                      try {
                        dragged = JSON.parse(raw) as { structureKey?: string; id?: string; key?: string }
                      } catch {
                        return
                      }
                      if (dragged.structureKey !== structureKey || !dragged.id || !dragged.key) return
                      if (!dropReparents(groupsOf(structureKey), dragged.id, row.id)) return
                      void propose('model.move_group', { structure: structureKey, group: dragged.key, parent: row.key })
                    }}
                  >
                    {Array.from({ length: row.depth }, (_, level) => (
                      <span key={level} className="tree-guide" style={{ left: 15 + level * 16 }} aria-hidden="true" />
                    ))}
                    {row.kids ? (
                      <span
                        className="tree-chevron"
                        aria-hidden="true"
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          toggle(row.key)
                        }}
                      >
                        {row.open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                      </span>
                    ) : (
                      <span className="tree-chevron" aria-hidden="true" />
                    )}
                    <Icon size={14} className="tree-icon" aria-hidden="true" />
                    <span className="tree-label">{row.key === 'unplaced' ? copy.unplaced : structureCaption(row.key, defs.data, structureKey)}</span>
                    {row.count > 0 ? (
                      <>
                        {' '}
                        <span className="tree-count">{formatCount(row.count)}</span>
                      </>
                    ) : null}
                  </button>
                  {editing?.row.id === row.id ? (
                    <input
                      className="tree-edit"
                      data-testid="tree-edit"
                      autoFocus
                      placeholder={editing.mode === 'key' ? copy.key : editing.mode === 'rename' ? '' : copy.newGroup}
                      aria-label={editing.mode === 'key' ? copy.renameKey : copy.rename}
                      value={editing.value}
                      style={{ marginLeft: 28 + row.depth * 16 }}
                      onChange={(event) => setEditing({ ...editing, value: event.target.value })}
                      onKeyDown={(event) => {
                        event.stopPropagation()
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          commitEdit(event.currentTarget.value)
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          setEditing(null)
                        }
                      }}
                    />
                  ) : null}
                  {editing?.row.id === row.id && editing.mode === 'key' && editing.value.trim() && editing.value.trim() !== row.key ? (
                    <p className="warn" data-testid="key-rename-warning">{copy.keyRenameWarning.replace('{key}', row.key)}</p>
                  ) : null}
                </div>
              )
            })}
          </div>
        )
      })}
      <BulkWriteConfirm
        open={pendingDrop !== null}
        field={pendingDrop?.title ?? ''}
        count={pendingDrop?.ids.length ?? 0}
        title={pendingDrop?.title}
        impact={pendingDrop?.impact}
        confirmLabel={pendingDrop?.confirmLabel}
        onCancel={() => {
          if (dropWriteRef.current) return
          setPendingDrop(null)
        }}
        onConfirm={() => {
          if (!pendingDrop || dropWriteRef.current) return
          void placeObjects(pendingDrop.ids, pendingDrop.groups)
        }}
      />
      {menu ? (
        <div
          className="menu"
          data-testid="context-menu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Button type="button" variant="default" onClick={() => { selectGroup(menu.row.structureKey, menu.row.key); setMenu(null) }}>{copy.open}</Button>
          {entityTypesForRow(menu.row).map((type) => (
            <Button
              key={type.id}
              type="button"
              variant="default"
              onClick={() => {
                session.showEntityTypeFromTree(type.id, view.id)
                setMenu(null)
              }}
            >
              {showEntityTypeMenuLabel(type)}
            </Button>
          ))}
          {menu.row.key === menu.row.structureKey ? null : (
            <>
          <Button type="button" variant="default" onClick={() => startEdit(menu.row, 'rename')}>{copy.rename}<kbd>F2</kbd></Button>
          <Button type="button" variant="default" onClick={() => startEdit(menu.row, 'key')}>{copy.renameKey}</Button>
          <Button type="button" variant="default" onClick={() => startEdit(menu.row, 'child')}>{copy.addChild}<kbd>Ins</kbd></Button>
          <Button type="button" variant="default" onClick={() => startEdit(menu.row, 'sibling')}>{copy.addSibling}</Button>
          <Button
            type="button"
            variant="default"
            onClick={() => void propose('model.duplicate_group', {
              structure: menu.row.structureKey,
              group: menu.row.key,
              name: `${menu.row.key}_copy`,
            })}
          >
            {copy.duplicate}
          </Button>
          <Button type="button" variant="default" className="danger" onClick={() => void propose('model.delete_group', { structure: menu.row.structureKey, group: menu.row.key })}>{copy.deleteMenu}<kbd>Del</kbd></Button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}


function BatchLog() {
  const history = useQuery({ queryKey: ['batches'], queryFn: () => api.get('/v1/history', { params: { query: { limit: 50 } } }) })
  const rows = (history.data?.changes as Json[]) ?? []
  return (
    <div className="timeline" data-testid="batch-log">
      {rows.map((row) => (
        <article key={String(row.seq)}>
          <span data-testid="batch-log-line">{formatBatchLogLine(row)}</span>
        </article>
      ))}
    </div>
  )
}

function EmbedView({ session, view }: { session: Session; view: View }) {
  const template = String(view.state.url ?? '')
  const src = template.replace('{object}', session.objectId ?? '').replace('{key}', session.objectId ?? '').replace('{token}', 'session')
  if (!src) return <p>{copy.empty}</p>
  return <iframe title={copy.product} src={src} style={{ width: '100%', height: '100%', border: 0 }} />
}




function singularFromLive(raw: string, defs: Json | undefined) {
  try {
    const event = JSON.parse(raw) as Record<string, unknown>
    const key = typeof event.type === 'string' ? event.type : ''
    return key ? singularOf(defs, key) || undefined : undefined
  } catch {
    return undefined
  }
}
