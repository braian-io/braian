import { useEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type SetStateAction, useLayoutEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { MetaChip, type ChipTone } from './chips'
import { announce, takeShortcutTip } from './shortcut-tip'
import { ApiError, api, operationId, textValue, type Json } from './api'
import { reportWriteError } from './write-error'
import { agentPaletteRows, agentsPaletteRoot, agentsTablePaletteItem, createAgentRun, listAgentRuns, requestOpenAgent, requestOpenAgentsTable } from './agent-runs'
import { renderAgentAnswer } from './agent-answer'
import { Button } from './components/ui/button'
import { Command, CommandInput, CommandItem, CommandList } from './components/ui/command'
import { Kbd } from './components/ui/kbd'
import { dynamicSelectionFilter, emitSavedSelection, requestDeleteSelection, requestEditSelection, requestNewSelection, selectionMatchesType } from './assortment-filter'
import { workspaceDisplayName } from './demo-labels'
import { suggestedTitle } from './field-diff'
import { copy, uiLanguage } from './i18n'
import { requestOpenImportMappings } from './import/open-mappings'
import { structureCaption } from './graph-scene'
import { chordForCommand } from './shortcuts'
import { mergeFrecency, readFrecency, touch, writeFrecency } from './frecency'
import { withModelCommand } from './model-command'
import { activeAfterQuery, filterPaletteRows, frecencyId, groupOrder, groupTitle, markedTitle, readPaletteMemory, rememberPaletteItem, rememberRecent, resolveActiveAfterQuery, resultAnnouncement, selectedObjectId, sublistPlaceholder, visibleRows, withRecent, type PaletteItem } from './palette-model'
import { argumentBreadcrumb, isObjectParam, objectTypeFilter, paletteKeyEffect, placeTargetId, tabHint, type PaletteFrame } from './palette-core'
import { takePaletteQueryBuffer } from './palette-query-buffer'
import { resetPaletteListScroll, scrollPaletteActiveItem } from './palette-list-scroll'
import { argumentCommands, type OperationRecord } from './palette-operations'
import { objectPaletteRows } from './palette-objects'
import { viewPaletteRows } from './palette-views'
import { sharedViewOwnerLabel, viewShareTarget, type ShareableView } from './view-share'
import { workspacePaletteRows } from './palette-workspaces'
import { addViewRootItem, addViewSubmenuRows, isAddViewRoot, parseAddViewChoice } from './palette-add-view'
import { isLanguageRoot, languageSubmenuRows, parseLanguageChoice } from './palette-language'
import {
  isOpenStructureSubmenuFrame,
  isOpenStructureRoot,
  openStructureRootItem,
  openStructureSubmenuRows,
  parseOpenStructureChoice,
} from './palette-open-structure'
import {
  isSelectSourceRoot,
  parseSelectSourceChoice,
  resolveSourceTarget,
  selectSourceMenuRows,
  selectSourceRootItem,
  type PeerSourceOption,
} from './palette-select-source'
import {
  createWorkspaceFromSavedTemplate,
  isNewFromTemplateRoot,
  newFromTemplateRootItem,
  newFromTemplateSubmenuRows,
  parseSavedTemplateChoice,
  useSavedWorkspaceTemplatesQuery,
} from './palette-new-from-template'
import {
  isSwitchCatalogRoot,
  parseSwitchCatalogChoice,
  switchCatalogEventDetail,
  switchCatalogRootItem,
  switchCatalogSubmenuRows,
} from './palette-switch-catalog'
import { useCatalogsQuery } from './catalog-list'
import { activeCatalog, inCatalog } from './catalog-scope'
import { catalogDeleteAvailable, catalogSelection, subscribeCatalogSelection } from './catalog-selection'
import { publishProposal } from './proposal-bus'
import { modelFocus, openModelDialog, requestDiscardDraft, requestReview, stageModel } from './model-stage'
import { isStandardAttribute, queueViewType, requestAttributeAction } from './attribute-actions'
import { createWorkspaceFromTemplate, isTypeWorkspaceTemplate, workspaceTemplates } from './templates'
import {
  commandPlaceholder,
  displayViewTitle,
  searchGroupTitle,
  typeNames,
  typeOfView,
  typeViewPaletteItems,
} from './type-labels'
import { isSourceLocked, linkedTypeLinks, peerSourceOf } from './view-source'
import { resolveColumnMoveTarget } from './column-move'
import { dispatchUi } from './ui-bus'
import {
  readColumns,
  readSelection,
  readTreeNode,
  readTrashActive,
  readChannelActive,
  readUiContext,
  subscribeUiSelections,
  uiSelectionVersion,
  type UiColumn,
} from './ui-context'
import { runCommand } from './command-registry'
import { objectTableFocus } from './object-table-focus'
import { registryColumnMovePaletteRows, registryLayoutFocusPaletteRows, registryPaletteCommandIds, registryPaletteRows } from './palette-registry-rows'
import { FieldsMode, type FieldsPaletteOpen } from './fields/fields-mode'
import { readFieldsHost, subscribeFieldsHost } from './fields-host'
import { makeViewColumn, parseColumnId } from './fields/columns'
import { requestDeleteObjects } from './delete-objects'
import { viewingAgentRunId } from './agent-session'

/** Root palette search. The open catalog is first; the other catalogs add their hits. */
async function searchPaletteObjects(
  query: string,
  options: { perPage: number; filter?: string; signal: AbortSignal; catalogs: readonly string[] },
): Promise<Json> {
  const request = {
    params: {
      query: {
        q: query,
        per_page: options.perPage,
        lang: uiLanguage,
        ...(options.filter ? { filter: options.filter } : {}),
      },
    },
    signal: options.signal,
  }
  const primary = (await api.get('/v1/search', request)) as Json
  const restKeys = options.catalogs.filter((key) => key && key !== activeCatalog())
  if (restKeys.length === 0) return primary
  const rest = await Promise.all(restKeys.map(async (key) => {
    try {
      return (await inCatalog(key, () => api.get('/v1/search', request))) as Json
    } catch {
      return null
    }
  }))
  const hits: Json[] = []
  const seen = new Set<string>()
  for (const page of [primary, ...rest]) {
    if (!page) continue
    for (const hit of (page.hits as Json[] | undefined) ?? []) {
      const document = (hit.document as Json | undefined) ?? hit
      const id = String(document.id ?? '')
      if (id && seen.has(id)) continue
      if (id) seen.add(id)
      hits.push(hit)
    }
  }
  return { ...primary, hits }
}

type SessionLike = {
  objectId: string | null
  listType?: string | null
  workspaceType?: string | null
  group?: string | null
  setObjectId: (value: string | null) => void
  setProposalId: (value: string | null) => void
  push: (line: string) => void
  openWorkspace: (id: string) => void
  openTypeView?: (typeId: string) => void
  openStructureView?: (structureKey: string, placement?: { zone: 'center' | 'right'; target?: string }) => void
  workspaceId?: string | null
}

type Turn = { role: 'user' | 'assistant'; text: string }
type Step = { id: string; text: string; state: 'run' | 'done' }

/** True when the key event targets the palette query field (caret / selection). */
function isPaletteQueryInput(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches('[data-testid="palette-input"], [cmdk-input]')
}

export function CommandPalette({
  session,
  workspaces,
  views,
  ai,
  feedbackEnabled,
  onSendFeedback,
  theme = 'dark',
  onSignOut,
  focusViewId,
  sourceTargetViewId,
  onPrepareAddView,
  onPrepareOpenStructure,
  startAddView,
  startSelectSource,
  startNewFromTemplate,
  startSwitchCatalog,
  workspaceCatalogId,
  onSelectSourceType,
  onSelectSourcePeer,
  onClose,
  onAgentRun,
  fieldsMode,
  fieldsEditColumnId,
  onFieldsConsumed,
  workspaceReady = true,
  catalogKey,
  viewerId,
}: {
  session: SessionLike
  workspaces: Array<{ id: string; name: string; share_token?: string | null }>
  views: Array<{ id: string; title: string; type: string; state?: Json } & ShareableView>
  viewerId?: string
  ai?: boolean
  feedbackEnabled?: boolean
  onSendFeedback?: () => void
  theme?: 'dark' | 'light'
  onSignOut?: () => void
  focusViewId?: string | null
  /** Dock menu target. Keeps the picker on that view even when another pane has focus. */
  sourceTargetViewId?: string | null
  onPrepareAddView?: () => void
  onPrepareOpenStructure?: () => void
  startAddView?: boolean
  startSelectSource?: boolean
  startNewFromTemplate?: boolean
  startSwitchCatalog?: boolean
  workspaceCatalogId?: string
  onSelectSourceType?: (typeId: string, targetViewId?: string) => void
  onSelectSourcePeer?: (viewId: string, linkType?: string, targetViewId?: string) => void
  onClose: () => void
  onAgentRun?: (run: { id: string; title: string; workspace_id?: string | null }) => void
  fieldsMode?: boolean
  fieldsEditColumnId?: string | null
  onFieldsConsumed?: () => void
  /** False while the workspace document is not painted. Layout commands stay open and say so. */
  workspaceReady?: boolean
  /**
   * Catalog key for definition reads. Omitted in unit tests, which still call
   * `/v1/definitions` directly. An empty string waits until the shell knows the
   * catalog, so an unscoped read does not 422 and then stay failed.
   */
  catalogKey?: string
}) {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'list' | 'ai' | 'fields'>(fieldsMode || ai ? (fieldsMode ? 'fields' : 'ai') : 'list')
  const inputRef = useRef<HTMLInputElement>(null)
  // Focus before paint; apply any keys typed while the pane still had focus.
  useLayoutEffect(() => {
    if (mode === 'fields') return
    const buffered = takePaletteQueryBuffer()
    if (buffered) setQuery(buffered)
    inputRef.current?.focus()
  }, [mode])
  const [fieldsHost, setFieldsHost] = useState(() => readFieldsHost())
  useEffect(() => subscribeFieldsHost(() => setFieldsHost(readFieldsHost())), [])
  useEffect(() => {
    if (fieldsMode) setMode('fields')
  }, [fieldsMode])
  useEffect(() => {
    if (mode === 'fields' && fieldsEditColumnId) onFieldsConsumed?.()
  }, [mode, fieldsEditColumnId, onFieldsConsumed])
  const [active, setActive] = useState<number | null>(0)
  const [stack, setStackState] = useState<PaletteFrame[]>([])
  const paletteListRef = useRef<HTMLDivElement>(null)
  const stackDepthRef = useRef(0)
  const activeRef = useRef(active)
  const listScrollAtDepth = useRef<number[]>([])
  const activeAtDepth = useRef<(number | null)[]>([])
  stackDepthRef.current = stack.length
  activeRef.current = active
  const setStack = (update: SetStateAction<PaletteFrame[]>) => {
    const list = paletteListRef.current
    const depth = stackDepthRef.current
    if (list) listScrollAtDepth.current[depth] = list.scrollTop
    activeAtDepth.current[depth] = activeRef.current
    setStackState(update)
  }
  // Drilling a sub-list replaces the rows under the cursor. Keep the query field
  // focused so Backspace and Esc still reach the palette.
  useLayoutEffect(() => {
    if (mode === 'fields') return
    inputRef.current?.focus()
  }, [stack.length, mode])
  const [turns, setTurns] = useState<Turn[]>([])
  const [steps, setSteps] = useState<Step[]>([])
  const [answer, setAnswer] = useState('')
  const [running, setRunning] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [debouncedQuery, setDebouncedQuery] = useState(query)
  useEffect(() => {
    if (!query.trim()) {
      setDebouncedQuery('')
      return
    }
    const timer = window.setTimeout(() => setDebouncedQuery(query), 120)
    return () => window.clearTimeout(timer)
  }, [query])
  const topFrame = stack.at(-1)
  const objectParam = isObjectParam(topFrame?.paramType) ? topFrame?.paramType : undefined
  const searchFilter = objectTypeFilter(objectParam)
  const paletteCatalogs = useCatalogsQuery(mode === 'list')
  const paletteCatalogKeys = (paletteCatalogs.data ?? []).flatMap((row) => (row.key ? [row.key] : []))
  const found = useQuery({
    queryKey: ['palette', debouncedQuery, searchFilter ?? '', paletteCatalogKeys.join(',')],
    queryFn: ({ signal }) =>
      searchPaletteObjects(debouncedQuery, {
        perPage: objectParam ? 20 : 8,
        filter: searchFilter,
        signal,
        catalogs: paletteCatalogKeys,
      }),
    enabled: mode === 'list' && (Boolean(objectParam) || (debouncedQuery.trim().length > 0 && stack.length === 0)),
  })
  const agentRunList = useQuery({
    queryKey: ['agent-runs'],
    queryFn: listAgentRuns,
    enabled: mode === 'list',
    staleTime: 1000,
  })
  const operations = useQuery({
    queryKey: ['operations'],
    queryFn: () => api.get('/v1/operations'),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  })
  const remoteFrecency = useQuery({
    queryKey: ['frecency'],
    queryFn: () => api.get('/v1/frecency'),
    staleTime: 30_000,
  })
  const [frecencyTick, setFrecencyTick] = useState(0)
  useEffect(() => {
    const entries = remoteFrecency.data?.entries
    if (!entries) return
    writeFrecency(mergeFrecency(readFrecency(), entries))
    setFrecencyTick((value) => value + 1)
  }, [remoteFrecency.data])
  const frecency = useMemo(() => readFrecency(), [query, turns.length, frecencyTick])
  const paletteMemory = useMemo(() => readPaletteMemory(), [query, turns.length, frecencyTick])

  const defsKey = catalogKey ?? ''
  const defs = useQuery({
    queryKey: ['definitions', defsKey],
    queryFn: () => inCatalog(defsKey, () => api.get('/v1/definitions')),
    enabled: defsKey.length > 0,
    staleTime: 60_000,
  })
  const workspaceType = session.workspaceType || session.listType || ''
  const selections = useQuery({
    queryKey: ['assortments', workspaceType],
    queryFn: () => api.get('/v1/assortments', { params: { query: { type: workspaceType } } }),
    enabled: Boolean(workspaceType),
  })
  const selectedObject = useQuery({
    queryKey: ['object', session.objectId],
    queryFn: () => api.get('/v1/objects/{id}', { params: { path: { id: session.objectId ?? '' } } }),
    enabled: Boolean(session.objectId),
    staleTime: 30_000,
  })
  const types = useMemo(() => typeNames(defs.data, uiLanguage), [defs.data])
  const workspaceTypeId = types.find((type) => type.key === workspaceType)?.id ?? ''
  const selectionItems = ((selections.data?.assortments ?? []) as Json[]).filter((item) =>
    selectionMatchesType(item, workspaceType, workspaceTypeId),
  )
  const suggestions = useQuery({
    queryKey: ['proposals'],
    queryFn: () => api.get('/v1/proposals'),
  })
  const savedTemplates = useSavedWorkspaceTemplatesQuery()
  const savedTemplateList = useMemo(() => savedTemplates.data ?? [], [savedTemplates.data])
  const suggestionTotal = Number(((suggestions.data?.pending as Json | undefined)?.total) ?? 0)
  const selectedKey = String(selectedObject.data?.type ?? '')
  // Live selections in other views become peer sources (Notion 103 PR 2).
  const selectionVersion = useSyncExternalStore(subscribeUiSelections, uiSelectionVersion, uiSelectionVersion)
  const catalogPick = useSyncExternalStore(subscribeCatalogSelection, catalogSelection, catalogSelection)
  // Delete follows the focused table's marked rows, else the object open in Detail.
  const deleteIds = (() => {
    const marked = focusViewId ? readSelection(focusViewId).map((row) => row.id) : []
    if (marked.length > 0) return marked
    return selectedObject.data?.id ? [String(selectedObject.data.id)] : []
  })()
  const peerSourceByView = useMemo(() => {
    const next = new Map<string, string>()
    for (const view of views) {
      const peer = peerSourceOf(view.state)
      if (peer) next.set(view.id, peer.viewId)
    }
    return next
  }, [views])
  const sourceTarget = useMemo(
    () => resolveSourceTarget(views, sourceTargetViewId, focusViewId),
    [views, focusViewId, sourceTargetViewId],
  )
  const peerSourceOptions = useMemo<PeerSourceOption[]>(() => {
    const options: PeerSourceOption[] = []
    for (const sourceView of views) {
      const viewTitle = displayViewTitle(sourceView, types, selectedKey)
      if (sourceView.type === 'structure_tree') {
        const node = readTreeNode(sourceView.id)
        if (!node) continue
        const typeIds = types
          .filter((type) => {
            if (type.kind === 'link') return false
            if (type.structures === undefined) return true
            return type.structures.includes(node.structureId) || type.structures.includes(node.structureKey)
          })
          .map((type) => type.id)
        if (typeIds.length === 0) continue
        options.push({
          viewId: sourceView.id,
          viewTitle,
          selection: 'node',
          label: structureCaption(node.groupKey, defs.data, node.structureKey),
          typeIds,
        })
      }
      if (sourceView.type === 'object_table') {
        const bound = typeOfView(sourceView, types)
        if (!bound || !bound.id || bound.kind === 'link') continue
        // Ignore the table's global marked-object fallback: a source row must
        // belong to the view's own type.
        const rows = readSelection(sourceView.id).filter((row) =>
          !row.type || row.type === bound.id || row.type === bound.key,
        )
        // Every table that can reach a target type is a source, even before it
        // has a selected row: choosing it shows "Select a row in {view}" and
        // then follows the first row picked. The target itself stays visible so
        // a self-source can be shown disabled.
        const links = linkedTypeLinks(bound.id, defs.data)
        if (links.length === 0) continue
        const typeIds = [...new Set(links.map((link) => link.typeId))]
        options.push({
          viewId: sourceView.id,
          viewTitle,
          selection: 'row',
          label: rows.map((row) => row.key || row.name || row.id).filter(Boolean).slice(0, 3).join(', '),
          typeIds,
          links,
        })
      }
    }
    return options
    // selectionVersion re-reads the live registry; the other inputs shape the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views, types, defs.data, selectedKey, selectionVersion])
  const currentSource = useMemo(() => {
    if (!sourceTarget) return null
    const bound = typeOfView(sourceTarget, types)
    const peer = peerSourceOf(sourceTarget.state)
    return peer
      ? { typeId: bound?.id ?? '', peerViewId: peer.viewId, selection: peer.selection, linkType: peer.linkType }
      : { typeId: bound?.id ?? '' }
  }, [sourceTarget, types])
  const sourceCycle = useMemo(() => {
    if (!sourceTarget) return undefined
    return {
      targetViewId: sourceTarget.id,
      sourceOf: (viewId: string) => peerSourceByView.get(viewId),
    }
  }, [sourceTarget, peerSourceByView])
  // Columns of the open table, read once when the palette opens.
  const tableColumns = useMemo(() => readUiContext().columns, [])
  // Move column follows the focused table, or the table whose header was last clicked.
  const moveTarget = useMemo(() => resolveColumnMoveTarget(), [focusViewId])
  const moveColumns = useMemo(
    () => (moveTarget.viewId ? readColumns(moveTarget.viewId) : tableColumns),
    [moveTarget.viewId, tableColumns],
  )
  const columnPrefsOverride = useMemo(() => readUiContext().columnPrefsOverride, [focusViewId])
  const catalogsList = useCatalogsQuery()
  const catalogOptions = (catalogsList.data ?? []).flatMap((row) => {
    if (!row.id || !row.key) return []
    return [{ id: row.id, key: row.key, name: row.name || row.key }]
  })
  const currentCatalogName = catalogOptions.find((row) => row.id === workspaceCatalogId)?.name
  const operationRecords = useMemo(
    () => (operations.data?.operations ?? []) as OperationRecord[],
    [operations.data],
  )
  const catalog = useMemo(
    () => [
      ...argumentCommands(operationRecords, types),
      agentsPaletteRoot(),
      agentsTablePaletteItem(),
      ...buildCatalog(workspaces, views, viewerId, types, selectedKey, suggestionTotal, feedbackEnabled, theme, focusViewId),
      switchCatalogRootItem(currentCatalogName),
      {
        id: 'selections',
        group: 'views' as const,
        title: `${copy.assortments} ›`,
        subtitle: copy.savedSelectionsForType,
        keywords: ['assortment', 'selection'],
      },
      {
        id: 'selection:new',
        group: 'views' as const,
        title: copy.newSelection,
        subtitle: copy.assortments,
        keywords: ['assortment', 'selection'],
      },
      {
        id: 'selection:save-filter',
        group: 'views' as const,
        title: copy.saveFilterAsSelection,
        subtitle: copy.saveFilterAsSelectionHint,
        keywords: ['assortment', 'selection', 'filter', 'save', 'dynamic'],
      },
      {
        id: 'selection:edit',
        group: 'views' as const,
        title: copy.editSelection,
        subtitle: copy.assortments,
        keywords: ['assortment', 'selection', 'edit', 'rename', 'filter'],
      },
      {
        id: 'selection:delete',
        group: 'views' as const,
        title: copy.deleteSelection,
        subtitle: copy.assortments,
        keywords: ['assortment', 'selection', 'delete', 'remove'],
      },
      ...(deleteIds.length > 0 && !viewingAgentRunId()
        ? [{
            id: 'object:delete',
            group: 'object' as const,
            title: copy.deleteMenu,
            subtitle: deleteIds.length > 1
              ? copy.moveObjectsToTrash.replace('{count}', String(deleteIds.length))
              : copy.moveObjectToTrash,
            keywords: ['delete', 'remove', 'trash'],
          }]
        : []),
      ...columnEntries(moveColumns, moveTarget.column ?? null, columnPrefsOverride),
      ...(session.group
        ? [{
            id: 'model:delete-group',
            group: 'model' as const,
            title: copy.deleteMenu,
            subtitle: copy.deleteSelectedGroup,
            keywords: ['delete', 'remove', 'group'],
          }]
        : []),
      { id: 'model:new-type', group: 'model' as const, title: copy.newType, subtitle: copy.dataModel, keywords: ['create', 'type'] },
      { id: 'model:new-link-type', group: 'model' as const, title: copy.newLinkType, subtitle: copy.dataModel, keywords: ['create', 'link', 'type'] },
      { id: 'link:to', group: 'views' as const, title: `${copy.linkTo} ›`, subtitle: copy.addLink, keywords: ['link', 'relation'] },
      { id: 'link:add', group: 'views' as const, title: copy.addLink, subtitle: copy.linkTypes, keywords: ['link', 'add'] },
      { id: 'link:remove', group: 'views' as const, title: copy.removeLink, subtitle: copy.linkTypes, keywords: ['link', 'remove'] },
      { id: 'model:delete-link-type', group: 'model' as const, title: copy.deleteLinkType, subtitle: copy.dataModel, keywords: ['delete', 'link', 'type'] },
      { id: 'model:new-list', group: 'model' as const, title: copy.newValueList, subtitle: copy.dataModel, keywords: ['create', 'list', 'option'] },
      { id: 'model:new-family', group: 'model' as const, title: copy.newUnitFamily, subtitle: copy.dataModel, keywords: ['create', 'unit'] },
      { id: 'model:new-tree', group: 'model' as const, title: copy.newTree, subtitle: copy.dataModel, keywords: ['create', 'structure', 'tree'] },
      { id: 'catalog:new', group: 'model' as const, title: copy.newCatalog, subtitle: copy.catalogs, keywords: ['catalog', 'source', 'create'] },
      { id: 'catalog:rename', group: 'model' as const, title: copy.renameCatalog, subtitle: copy.catalogs, keywords: ['catalog', 'rename', 'name'] },
      ...(catalogDeleteAvailable(catalogPick)
        ? [{ id: 'catalog:delete', group: 'model' as const, title: copy.deleteCatalog, subtitle: copy.catalogs, keywords: ['catalog', 'delete', 'remove', 'source'] }]
        : []),
      { id: 'model:review', group: 'model' as const, title: copy.reviewAndSave, subtitle: copy.dataModel, keywords: ['draft', 'save'], kbd: 'Ctrl+S' },
      { id: 'model:discard', group: 'model' as const, title: copy.discardDraft, subtitle: copy.dataModel, keywords: ['draft'] },
      { id: 'model:undo', group: 'model' as const, title: copy.undoModel, subtitle: copy.dataModel, keywords: ['undo'] },
      { id: 'model:delete-type', group: 'model' as const, title: copy.deleteType, subtitle: copy.dataModel, keywords: ['delete', 'type'] },
      ...(focusedStandard(defs.data)
        ? []
        : [{ id: 'model:delete-attribute', group: 'model' as const, title: copy.deleteAttribute, subtitle: copy.dataModel, keywords: ['delete', 'attribute'] }]),
      { id: 'model:delete-structure', group: 'model' as const, title: copy.deleteStructure, subtitle: copy.dataModel, keywords: ['delete', 'structure', 'tree'] },
      { id: 'model:delete-list', group: 'model' as const, title: copy.deleteValueList, subtitle: copy.dataModel, keywords: ['delete', 'list'] },
      { id: 'model:delete-option', group: 'model' as const, title: copy.deleteOption, subtitle: copy.dataModel, keywords: ['delete', 'option'] },
      { id: 'model:delete-family', group: 'model' as const, title: copy.deleteUnitFamily, subtitle: copy.dataModel, keywords: ['delete', 'unit'] },
      { id: 'model:delete-unit', group: 'model' as const, title: copy.deleteUnit, subtitle: copy.dataModel, keywords: ['delete', 'unit'] },
      { id: 'attr:add-type', group: 'model' as const, title: copy.addToType, subtitle: copy.attributeDefinitions, keywords: ['attribute', 'type', 'attach'] },
      { id: 'attr:add-group', group: 'model' as const, title: copy.addToGroup, subtitle: copy.attributeDefinitions, keywords: ['attribute', 'group', 'attach'] },
      { id: 'attr:rename', group: 'model' as const, title: copy.renameAttribute, subtitle: copy.attributeDefinitions, keywords: ['attribute', 'label', 'rename'] },
      ...(focusedStandard(defs.data)
        ? []
        : [
            { id: 'attr:rename-key', group: 'model' as const, title: copy.renameKey, subtitle: copy.attributeDefinitions, keywords: ['attribute', 'key', 'rename'] },
            { id: 'attr:delete', group: 'model' as const, title: copy.deleteMenu, subtitle: copy.attributeDefinitions, keywords: ['attribute', 'delete'] },
          ]),
      { id: 'attr:new', group: 'model' as const, title: copy.newAttribute, subtitle: copy.attributeDefinitions, keywords: ['attribute', 'create'] },
    ],
    [workspaces, views, viewerId, session.group, types, selectedKey, suggestionTotal, feedbackEnabled, theme, moveColumns, moveTarget, defs.data, operationRecords, focusViewId, deleteIds.join(','), selectionVersion, catalogPick],
  )
  const hits: PaletteItem[] = objectPaletteRows((found.data?.hits as Json[] | undefined) ?? [], defs.data)
  useEffect(() => {
    if (!startAddView) return
    onPrepareAddView?.()
    setStack([{
      label: `${copy.addView} ›`,
      rows: addViewSubmenuRows(views, types, selectedKey),
    }])
    setActive(0)
    // Mount-only: right-click Add view opens the submenu immediately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAddView])
  useEffect(() => {
    if (!startNewFromTemplate) return
    setStack([{
      label: `${copy.newWorkspace} ›`,
      rows: newFromTemplateSubmenuRows(types, workspaces, savedTemplateList),
    }])
    setActive(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNewFromTemplate, savedTemplateList])
  useEffect(() => {
    setStack((current) => {
      const top = current.at(-1)
      if (!top || top.label !== `${copy.newWorkspace} ›`) return current
      return [...current.slice(0, -1), {
        ...top,
        rows: newFromTemplateSubmenuRows(types, workspaces, savedTemplateList),
      }]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedTemplateList])

  useEffect(() => {
    if (!startSelectSource) return
    setStack([{
      label: `${copy.dataSource} ›`,
      rows: selectSourceMenuRows({ types, peerOptions: peerSourceOptions, current: currentSource, cycleCheck: sourceCycle, targetView: sourceTarget }),
    }])
    setActive(0)
    // Mount-only: dock menu Select source opens the submenu immediately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startSelectSource])

  useEffect(() => {
    if (!startSwitchCatalog) return
    setStack([{
      label: `${copy.switchCatalog} ›`,
      rows: switchCatalogSubmenuRows(catalogOptions),
    }])
    setActive(0)
    // Re-run when catalogs finish loading so the submenu is not stuck on the
    // master-only fallback from the first paint.
  }, [startSwitchCatalog, catalogOptions])

  useEffect(() => {
    if (!defs.data) return
    setStack((current) => {
      const top = current.at(-1)
      if (!top || !isOpenStructureSubmenuFrame(top.label)) return current
      const rows = openStructureSubmenuRows(defs.data)
      if (top.rows.length === rows.length && top.rows.every((row, index) => row.id === rows[index]?.id)) {
        return current
      }
      return [...current.slice(0, -1), { ...top, rows }]
    })
  }, [defs.data])

  const rootRows = withModelCommand(query, visibleRows(query, catalog, stack.length === 0 ? hits : [], frecency, Date.now(), paletteMemory, stack.length === 0 ? session.objectId : null))
  const frameRows = topFrame
    ? filterPaletteRows(isObjectParam(topFrame.paramType) ? hits : topFrame.rows, query)
    : undefined
  const frameExtras = topFrame && isObjectParam(topFrame.paramType)
    ? paletteMemory.filter((item) => topFrame.paramType === 'object' || item.typeKey === topFrame.paramType)
    : []
  const rows = frameRows ? withRecent(frameRows, frecency, Date.now(), query, frameExtras) : rootRows
  const activeRow = active == null ? undefined : rows[active]
  const queryMatchId = !query.trim() || stack.length > 0
    ? ''
    : rows[resolveActiveAfterQuery(rows, query) ?? -1]?.id ?? ''

  const paletteScrollList = useRef(false)
  const paletteStackScroll = useRef(false)
  const paletteActiveFromPointer = useRef(false)
  const filterScrollQuery = useRef('')
  useLayoutEffect(() => {
    if (mode !== 'list' || stack.length > 0) return
    if (!query.trim()) {
      if (filterScrollQuery.current !== '') filterScrollQuery.current = ''
      return
    }
    const pick = resolveActiveAfterQuery(rows, query)
    const queryChanged = filterScrollQuery.current !== query
    if (queryChanged) {
      filterScrollQuery.current = query
      paletteScrollList.current = true
      setActive(pick)
      return
    }
    if (active == null && pick != null) {
      paletteScrollList.current = true
      setActive(pick)
    }
  }, [query, mode, stack.length, queryMatchId, active])
  useEffect(() => {
    if (mode !== 'list' || stack.length === 0 || !query.trim()) return
    paletteScrollList.current = true
    setActive(0)
  }, [query, mode, stack.length])
  const openStructurePlacementRef = useRef<'center' | 'right'>('center')
  useEffect(() => {
    paletteStackScroll.current = true
  }, [stack.length])
  const paletteDepthRef = useRef(stack.length)
  useLayoutEffect(() => {
    if (mode !== 'list') return
    const list = paletteListRef.current
    const previous = paletteDepthRef.current
    const depth = stack.length
    const returning = depth < previous
    paletteDepthRef.current = depth
    if (list) {
      if (returning) {
        const saved = listScrollAtDepth.current[depth]
        list.scrollTop = typeof saved === 'number' ? saved : 0
      } else if (depth !== previous) {
        resetPaletteListScroll(list)
      }
    }
    // cmdk measures the new rows after this layout pass.
    const frame = requestAnimationFrame(() => {
      const current = paletteListRef.current
      if (!current) return
      if (returning) {
        const saved = listScrollAtDepth.current[depth]
        if (typeof saved === 'number') current.scrollTop = saved
      }
      scrollPaletteActiveItem(current)
    })
    return () => cancelAnimationFrame(frame)
  }, [stack.length, mode])
  useLayoutEffect(() => {
    if (mode !== 'list') return
    if (paletteActiveFromPointer.current) {
      paletteActiveFromPointer.current = false
      paletteScrollList.current = false
      paletteStackScroll.current = false
      return
    }
    const shouldScroll = paletteScrollList.current || paletteStackScroll.current
    paletteScrollList.current = false
    paletteStackScroll.current = false
    if (!shouldScroll) return
    scrollPaletteActiveItem(paletteListRef.current)
  }, [active, rows.length, stack.length, queryMatchId, mode])

  const needsWorkspace = (commandId: string) =>
    commandId.startsWith('view:')
    || commandId.startsWith('layout:')
    || commandId.startsWith('place:')
    || commandId.startsWith('right:')
    || commandId === 'object:open'
    || commandId === 'object:right'
    || commandId === 'object:history'
    || commandId === 'object:graph'

  const blockUntilWorkspace = (commandId: string) => {
    if (workspaceReady || !needsWorkspace(commandId)) return false
    announce(copy.workspaceOpeningWhenReady)
    return true
  }

  const run = (item: PaletteItem) => {
    if (item.disabled) return
    const id = item.sourceId ?? item.id
    if (item.id.startsWith('right:') && item.sourceId) {
      if (blockUntilWorkspace(item.id)) return
      dispatchUi('ui.place', { id: placeTargetId(item.sourceId), zone: 'right' })
      onClose()
      return
    }
    if (item.id.startsWith('place:')) {
      if (blockUntilWorkspace(item.id)) return
      const zone = item.id.split(':').at(-1) ?? 'right'
      dispatchUi('ui.place', { id: placeTargetId(item.sourceId ?? ''), zone })
      onClose()
      return
    }
    if (item.id.startsWith('copy:') && item.sourceId) {
      void navigator.clipboard?.writeText(item.sourceId)
      onClose()
      return
    }
    if (item.id.startsWith('open:') && item.sourceId) {
      session.setObjectId(item.sourceId)
      dispatchUi('ui.select', { id: item.sourceId })
      onClose()
      return
    }
    if (rememberRecent(item)) {
      const remembered = frecencyId(item)
      touch(remembered)
      rememberPaletteItem(item)
      setFrecencyTick((value) => value + 1)
      void api.post('/v1/frecency', { body: { id: remembered } }).catch((reason: unknown) => {
        reportWriteError(reason)
      })
    }
    if (item.argument) {
      const paramType = item.argument.type
      const pushRows = (rows: PaletteItem[]) => {
        setStack((current) => [...current, { label: argumentBreadcrumb(item.title), paramType, rows }])
        setQuery('')
        setActive(0)
      }
      if (paramType === 'agent') {
        void listAgentRuns()
          .then((runs) => pushRows(agentPaletteRows(runs)))
          .catch((reason: unknown) => reportWriteError(reason))
        return
      }
      const rows = paramType === 'view'
        ? viewPaletteRows(views, types, selectedKey, viewerId)
        : paramType === 'workspace'
          ? workspacePaletteRows(workspaces)
          : []
      pushRows(rows)
      return
    }
    if (id === 'agents:table') {
      requestOpenAgentsTable()
      onClose()
      return
    }
    if (id.startsWith('agent-run:')) {
      const runId = id.slice('agent-run:'.length)
      const run = agentRunList.data?.find((item) => item.id === runId)
      requestOpenAgent(run ?? {
        id: runId,
        title: item.title,
        status: 'done',
        mode: 'foreground',
        session_kind: 'own',
        hidden: false,
        tab_open: true,
        created_at: '',
        updated_at: '',
      })
      onClose()
      return
    }
    if (isLanguageRoot(id)) {
      setStack((current) => [...current, {
        label: `${copy.changeLanguage} ›`,
        rows: languageSubmenuRows(),
      }])
      setQuery('')
      setActive(0)
      return
    }
    {
      const locale = parseLanguageChoice(id)
      if (locale) {
        void runCommand('ui:set-language', { locale })
        onClose()
        return
      }
    }
    if (isSwitchCatalogRoot(id)) {
      setStack((current) => [...current, {
        label: `${copy.switchCatalog} ›`,
        rows: switchCatalogSubmenuRows(catalogOptions),
      }])
      setQuery('')
      setActive(0)
      return
    }
    {
      const catalogId = parseSwitchCatalogChoice(id)
      if (catalogId) {
        // A focused view gets an override. Without focus the picker sets the
        // session catalog for this workspace, not the stored workspace default.
        window.dispatchEvent(
          new CustomEvent('braian-set-catalog', {
            detail: switchCatalogEventDetail(catalogId, focusViewId),
          }),
        )
        onClose()
        return
      }
    }
    if (isAddViewRoot(id)) {
      onPrepareAddView?.()
      setStack((current) => [...current, {
        label: item.title,
        rows: addViewSubmenuRows(views, types, selectedKey),
      }])
      setQuery('')
      setActive(0)
      return
    }
    if (isOpenStructureRoot(id)) {
      onPrepareOpenStructure?.()
      setStack((current) => [...current, {
        label: item.title,
        list: 'structures',
        rows: openStructureSubmenuRows(defs.data),
      }])
      setQuery('')
      setActive(0)
      return
    }
    const structureKey = parseOpenStructureChoice(id)
    if (structureKey) {
      session.openStructureView?.(structureKey, {
        zone: openStructurePlacementRef.current,
        target: focusViewId || undefined,
      })
      openStructurePlacementRef.current = 'center'
      onClose()
      return
    }
    if (isNewFromTemplateRoot(id)) {
      setStack((current) => [...current, {
        label: item.title,
        rows: newFromTemplateSubmenuRows(types, workspaces, savedTemplateList),
      }])
      setQuery('')
      setActive(0)
      return
    }
    const addChoice = parseAddViewChoice(id)
    if (addChoice) {
      if (addChoice.kind === 'type') {
        onPrepareAddView?.()
        session.openTypeView?.(addChoice.value)
      } else {
        const target = focusViewId || undefined
        dispatchUi('ui.open_view', {
          id: addChoice.value,
          zone: 'center',
          ...(target ? { target } : {}),
        })
      }
      onClose()
      return
    }

    if (isSelectSourceRoot(id)) {
      setStack((current) => [...current, {
        label: item.title,
        rows: selectSourceMenuRows({ types, peerOptions: peerSourceOptions, current: currentSource, cycleCheck: sourceCycle, targetView: sourceTarget }),
      }])
      setQuery('')
      setActive(0)
      return
    }
    const sourceChoice = parseSelectSourceChoice(id)
    if (sourceChoice) {
      if ('typeId' in sourceChoice) onSelectSourceType?.(sourceChoice.typeId, sourceTarget?.id)
      else onSelectSourcePeer?.(sourceChoice.peerViewId, sourceChoice.linkType, sourceTarget?.id)
      onClose()
      return
    }
    if (id === 'filter:by' || id === 'export:columns') {
      const type = session.workspaceType || session.listType || ''
      const mode = id === 'filter:by' ? 'filter' : 'export'
      void api.get('/v1/types/{id}/attribute-paths', { params: { path: { id: type } } })
        .then((body) => {
          setStack((current) => [...current, {
            label: item.title,
            rows: (body.paths ?? []).map((path) => ({
              id: `path:${mode}:${path.text}`,
              sourceId: `path:${mode}:${path.text}`,
              group: 'views' as const,
              title: path.label,
              subtitle: path.text,
            })),
          }])
          setQuery('')
          setActive(0)
        })
        .catch((reason: unknown) => {
          reportWriteError(reason)
        })
      return
    }
    if (id.startsWith('path:filter:')) {
      window.dispatchEvent(new CustomEvent('braian-path-filter', { detail: { text: id.slice('path:filter:'.length), label: item.title } }))
      onClose()
      return
    }
    if (id.startsWith('path:export:')) {
      window.dispatchEvent(new CustomEvent('braian-export-column', { detail: { text: id.slice('path:export:'.length), label: item.title } }))
      onClose()
      return
    }
    if (id === 'columns:hide') {
      setStack((current) => [...current, { label: item.title, rows: columnRows(tableColumns, true) }])
      setQuery('')
      setActive(0)
      return
    }
    if (id === 'columns:reset') {
      // The published frame already remaps focus to the zoomed table; doc.focus
      // may still point at a hidden sibling such as Detail.
      const viewId = readUiContext().focused ?? focusViewId ?? undefined
      void runCommand(id, { viewId, columnPrefsOverride })
      onClose()
      return
    }
    if (id === 'fields:select') {
      setMode('fields')
      return
    }
    if (id === 'fields:edit') {
      setMode('fields')
      return
    }
    if (id.startsWith('column:hide:') || id.startsWith('column:show:')) {
      const column = id.slice('column:hide:'.length)
      dispatchUi(id.startsWith('column:hide:') ? 'ui.hide_column' : 'ui.show_column', { column })
      onClose()
      return
    }
    if (id === 'column:move-left' || id === 'column:move-right') {
      void runCommand(id, {
        column: moveTarget.column,
        columnHeader: moveColumns.find((column) => column.id === moveTarget.column)?.header,
        viewId: moveTarget.viewId,
      })
      onClose()
      return
    }
    if (id === 'model:new-type' || id === 'model:new-list' || id === 'model:new-family' || id === 'model:new-tree' || id === 'model:new-link-type') {
      const kind = id === 'model:new-type' ? 'type' : id === 'model:new-list' ? 'list' : id === 'model:new-family' ? 'family' : id === 'model:new-link-type' ? 'link' : 'tree'
      openModelDialog(kind)
      onClose()
      return
    }
    if (id === 'link:to') {
      const rows = ((defs.data?.types as Json[]) ?? [])
        .filter((item) => item.kind === 'link')
        .map((item) => ({
          id: `link:type:${String(item.key)}`,
          sourceId: `link:type:${String(item.key)}`,
          group: 'object' as const,
          title: textValue(item.labels, uiLanguage) || textValue(item.singular, uiLanguage) || String(item.key),
          subtitle: copy.linkTo,
        }))
      setStack((current) => [...current, { label: copy.linkTo, rows }])
      setQuery('')
      setActive(0)
      return
    }
    if (id.startsWith('link:type:')) {
      window.dispatchEvent(new CustomEvent('braian-add-link', { detail: { linkType: id.slice('link:type:'.length) } }))
      onClose()
      return
    }
    if (id === 'link:add') {
      window.dispatchEvent(new CustomEvent('braian-add-link', { detail: {} }))
      onClose()
      return
    }
    if (id === 'link:remove') {
      window.dispatchEvent(new Event('braian-remove-link'))
      onClose()
      return
    }
    if (id === 'model:delete-link-type') {
      const target = modelFocus()
      if (target?.kind === 'type') {
        void stageModel('model.delete_link_type', { key: target.key }).catch((reason: unknown) => {
          reportWriteError(reason)
        })
      }
      onClose()
      return
    }
    if (id === 'model:review') {
      requestReview()
      onClose()
      return
    }
    if (id === 'model:discard') {
      requestDiscardDraft()
      onClose()
      return
    }
    if (id === 'model:undo') {
      void api.post('/v1/operations/{name}', { params: { path: { name: "model.undo" } }, body: {} }).catch((reason: unknown) => {
        reportWriteError(reason)
      })
      onClose()
      return
    }
    if (id.startsWith('model:delete-') && id !== 'model:delete-group') {
      const target = modelFocus()
      const runDelete = (name: string, args: Json) => {
        void stageModel(name, args).catch((reason: unknown) => {
          reportWriteError(reason)
        })
      }
      if (id === 'model:delete-type' && target?.kind === 'type') runDelete('model.delete_type', { type: target.key })
      if (id === 'model:delete-attribute' && target?.kind === 'attribute') runDelete('model.delete_attribute', { attribute: target.key })
      if (id === 'model:delete-structure' && target?.kind === 'structure') runDelete('model.delete_structure', { structure: target.key })
      if (id === 'model:delete-list' && target?.kind === 'value_list') runDelete('model.delete_value_list', { value_list: target.key })
      if (id === 'model:delete-option' && target?.kind === 'option') runDelete('model.delete_value_option', { value_list: target.list, option: target.code })
      if (id === 'model:delete-family' && target?.kind === 'unit_family') runDelete('model.delete_unit_family', { unit_family: target.key })
      if (id === 'model:delete-unit' && target?.kind === 'unit') runDelete('model.delete_unit', { unit_family: target.family, unit: target.code })
      onClose()
      return
    }
    if (id === 'model:delete-group' && session.group) {
      const [structure, group] = session.group.split(':')
      if (structure && group) {
        void api.post('/v1/operations/{name}', { params: { path: { name: "model.delete_group" } }, body: { structure, group } }).then((result) => {
          const proposal = operationId(result)
          if (proposal) {
            void import('./proposal-bus').then(({ publishProposal }) => publishProposal(proposal))
          }
        }).catch((reason: unknown) => {
          reportWriteError(reason)
        })
      }
      onClose()
      return
    }
    if (id === 'selections') {
      setStack((current) => [...current, {
        label: copy.assortments,
        rows: [
          ...selectionItems.map((item) => ({
            id: `selection:open:${String(item.id)}`,
            sourceId: `selection:open:${String(item.id)}`,
            group: 'views' as const,
            title: String(item.name ?? ''),
            subtitle: copy.assortments,
          })),
          { id: 'selection:new', sourceId: 'selection:new', group: 'views' as const, title: copy.newSelection, subtitle: copy.assortments },
          { id: 'selection:edit', sourceId: 'selection:edit', group: 'views' as const, title: copy.editSelection, subtitle: copy.assortments },
          { id: 'selection:delete', sourceId: 'selection:delete', group: 'views' as const, title: copy.deleteSelection, subtitle: copy.assortments },
        ],
      }])
      setQuery('')
      setActive(0)
      return
    }
    if (id === 'selection:new') {
      requestNewSelection()
      onClose()
      return
    }
    if (id === 'selection:save-filter') {
      const snapshot = readUiContext()
      const filter = snapshot.filterExpression
      const q = snapshot.q.trim()
      if (!filter && !q) {
        session.push(copy.saveFilterNeeds)
        onClose()
        return
      }
      const type = session.workspaceType || session.listType || ''
      requestNewSelection({
        kind: 'dynamic',
        query: dynamicSelectionFilter(filter, type),
        q,
        type,
      })
      onClose()
      return
    }
    if (id === 'selection:edit' || id === 'selection:delete') {
      const action = id
      setStack((current) => [...current, {
        label: action === 'selection:edit' ? copy.editSelection : copy.deleteSelection,
        rows: selectionItems.map((item) => ({
          id: `${action}:${String(item.id)}`,
          sourceId: `${action}:${String(item.id)}`,
          group: 'views' as const,
          title: String(item.name ?? ''),
          subtitle: copy.assortments,
        })),
      }])
      setQuery('')
      setActive(0)
      return
    }
    if (id.startsWith('selection:edit:')) {
      const item = selectionItems.find((row) => String(row.id) === id.slice('selection:edit:'.length))
      if (item) requestEditSelection(item)
      onClose()
      return
    }
    if (id.startsWith('selection:delete:')) {
      const item = selectionItems.find((row) => String(row.id) === id.slice('selection:delete:'.length))
      if (item) requestDeleteSelection(item)
      onClose()
      return
    }
    if (id.startsWith('selection:open:')) {
      const item = selectionItems.find((row) => String(row.id) === id.slice('selection:open:'.length))
      if (item) emitSavedSelection(item)
      onClose()
      return
    }
    if (id === 'assortment:save') {
      const name = query.replace(/^save (?:assortment|selection)\s+/i, '').trim()
      const type = session.workspaceType || session.listType || ''
      void api.post('/v1/operations/{name}', { params: { path: { name: "assortment.save" } }, body: {
          name,
          ...(type ? { type } : {}),
          query: {
            ...(session.group ? { group: session.group } : {}),
          },
        } })
        .then((result) => {
          const proposalId = operationId(result)
          if (!proposalId) return
          publishProposal(proposalId)
          session.setProposalId(proposalId)
          onClose()
        })
        .catch((reason: unknown) => {
          reportWriteError(reason)
        })
      return
    }
    if (id === 'goto:attribute-definitions') {
      const here = views.find((view) => view.type === 'attribute_definitions')
      if (here) {
        dispatchUi('ui.open_view', { id: here.id, zone: 'center' })
      } else {
        queueViewType('attribute_definitions')
        const model = workspaces.find((workspace) => workspace.share_token === 'braian-model')
        if (model) {
          dispatchUi('ui.open_workspace', { id: model.id })
          session.openWorkspace(model.id)
        }
      }
      onClose()
      return
    }
    if (id === 'attr:add-type' || id === 'attr:add-group' || id === 'attr:rename' || id === 'attr:new') {
      const action = id === 'attr:add-type' ? 'add-type' : id === 'attr:add-group' ? 'add-group' : id === 'attr:rename' ? 'rename' : 'new'
      requestAttributeAction(action)
      onClose()
      return
    }
    if (id === 'attr:delete') {
      requestAttributeAction('delete')
      onClose()
      return
    }
    if (id === 'catalog:new' || id === 'catalog:rename' || id === 'catalog:delete' || id === 'catalog:infer') {
      void runCommand(id)
      onClose()
      return
    }
    if (id === 'model:rename-key' || id === 'attr:rename-key') {
      if (requestAttributeAction('rename-key')) {
        onClose()
        return
      }
      setQuery('rename attribute key ')
      setActive(0)
      return
    }
    if (id === 'object:move-group') {
      window.dispatchEvent(new Event('braian-move-group'))
      onClose()
      return
    }
    if (id === 'model:allowed-trees') {
      window.dispatchEvent(new Event('braian-allowed-trees'))
      onClose()
      return
    }
    if (id === 'model:command') {
      const deleting = /^delete\b/i.test(query.trim())
      const call = deleting
        ? api.post('/v1/operations/{name}', { params: { path: { name: "model.command" } }, body: { text: query } })
        : stageModel('model.command', { text: query })
      void call
        .then((result) => {
          const proposalId = operationId(result)
          if (proposalId) {
            publishProposal(proposalId)
            session.setProposalId(proposalId)
          }
          onClose()
        })
        .catch((reason: unknown) => {
          reportWriteError(reason)
        })
      return
    }
    if (item.shortcut) {
      const tip = takeShortcutTip(item.sourceId ?? item.id, item.shortcut, item.subtitle || item.title)
      if (tip) {
        announce(tip)
      }
    }
    if (id === 'ask' || item.group === 'ask') {
      void ask(query)
      return
    }
    const opened = selectedObjectId(item)
    if (opened) {
      session.setObjectId(opened)
      dispatchUi('ui.select', { id: opened })
      onClose()
      return
    }
    if (id === 'suggestions:review') {
      const review = workspaces.find((workspace) => workspace.share_token === 'braian-review')
      if (review) {
        dispatchUi('ui.open_workspace', { id: review.id })
        session.openWorkspace(review.id)
      }
      onClose()
      return
    }
    if (id === 'workspace:delete') {
      window.dispatchEvent(new Event('braian-workspace-delete'))
      onClose()
      return
    }
    if (id.startsWith('workspace:')) {
      const workspaceId = id.slice('workspace:'.length)
      dispatchUi('ui.open_workspace', { id: workspaceId })
      session.openWorkspace(workspaceId)
      onClose()
      return
    }
    if (id.startsWith('layout:')) {
      if (blockUntilWorkspace(id)) return
      const rest = id.slice('layout:'.length)
      if (rest.startsWith('focus:')) dispatchUi('focus', { direction: rest.slice('focus:'.length) })
      else dispatchUi(rest, {})
      onClose()
      return
    }
    if (id.startsWith('type-view:')) {
      session.openTypeView?.(id.slice('type-view:'.length))
      onClose()
      return
    }
    if (id.startsWith('view:') && !registryPaletteCommandIds.has(id)) {
      if (blockUntilWorkspace(id)) return
      // Open view focuses an open view in place; only Add view moves one into
      // the focused pane.
      dispatchUi('ui.open_view', { id: id.slice(5) })
      onClose()
      return
    }
    if (id === 'feedback:send') {
      onSendFeedback?.()
      onClose()
      return
    }
    if (id.startsWith('template:')) {
      const template = workspaceTemplates(types).find((item) => item.id === id.slice('template:'.length))
      if (!template) return
      void createWorkspaceFromTemplate(template, { forceNew: isTypeWorkspaceTemplate(template) }).then((workspaceId) => {
        dispatchUi('ui.open_template', { template: template.id, id: workspaceId })
        session.push(copy.openedWorkspace.replace('{name}', template.name))
        onClose()
      }).catch((error: unknown) => {
        reportWriteError(error)
      })
      return
    }
    const savedTemplateKey = parseSavedTemplateChoice(id)
    if (savedTemplateKey) {
      const template = savedTemplateList.find((item) => item.key === savedTemplateKey)
      if (!template) return
      void createWorkspaceFromSavedTemplate(template).then((workspaceId) => {
        dispatchUi('ui.open_template', { template: `saved:${template.key}`, id: workspaceId })
        session.push(copy.openedWorkspace.replace('{name}', template.name))
        onClose()
      }).catch((error: unknown) => {
        reportWriteError(error)
      })
      return
    }
    if (id === 'import:file') {
      window.dispatchEvent(new Event('braian-import-open'))
      onClose()
      return
    }
    if (id === 'import:mappings') {
      requestOpenImportMappings()
      onClose()
      return
    }
    if (id === 'object:delete') {
      if (viewingAgentRunId()) return
      requestDeleteObjects(deleteIds)
      onClose()
      return
    }
    if (id === 'object:open') {
      if (blockUntilWorkspace(id)) return
      dispatchUi('ui.open_view', { title: 'Detail', zone: 'center' })
      onClose()
      return
    }
    if (id === 'object:right') {
      if (blockUntilWorkspace(id)) return
      dispatchUi('ui.place', { title: 'Detail', zone: 'right' })
      onClose()
      return
    }
    if (id === 'object:history') {
      if (blockUntilWorkspace(id)) return
      dispatchUi('ui.open_view', { title: 'History', zone: 'center' })
      onClose()
      return
    }
    if (id === 'object:graph') {
      if (blockUntilWorkspace(id)) return
      dispatchUi('ui.open_view', { title: 'Graph', zone: 'center' })
      onClose()
      return
    }
    if (id === 'object:copy' && session.objectId) {
      void navigator.clipboard?.writeText(session.objectId)
      session.push(session.objectId)
      onClose()
      return
    }
    if (registryPaletteCommandIds.has(id)) {
      const channel = readChannelActive()
      const focused = focusViewId ? views.find((view) => view.id === focusViewId) : undefined
      void runCommand(id, {
        ...(focused ? viewShareTarget(focused, viewerId) : {}),
        ...(channel?.id ? { channelId: channel.id, channelName: channel.name } : {}),
      })
      if (id !== 'agent:open') onClose()
      return
    }
  }

  const secondaryOf = (item: PaletteItem | undefined): PaletteItem[] => {
    if (!item) return []
    const id = item.sourceId ?? item.id
    if (item.entity || item.group === 'search' || id.startsWith('hit:')) {
      const objectId = id.startsWith('hit:') ? id.slice(4) : id
      return [
        { id: `open:${objectId}`, sourceId: objectId, group: 'object', title: copy.open, subtitle: copy.selectThisObject, kbd: 'Enter' },
        { id: `right:${objectId}`, sourceId: objectId, group: 'object', title: copy.placeRight, subtitle: copy.splitThePane, kbd: 'Ctrl+Enter' },
        { id: `copy:${objectId}`, sourceId: objectId, group: 'object', title: copy.copyId, subtitle: objectId },
      ]
    }
    if ((id.startsWith('view:') && !registryPaletteCommandIds.has(id)) || id.startsWith('workspace:')) {
      return [
        ...(['left', 'right', 'top', 'bottom'] as const).map((zone) => ({
          id: `place:${id}:${zone}`,
          sourceId: id,
          group: 'views' as const,
          title: zone === 'left'
            ? copy.placeZoneLeft
            : zone === 'right'
              ? copy.placeZoneRight
              : zone === 'top'
                ? copy.placeZoneTop
                : copy.placeZoneBottom,
          subtitle: copy.dockViewInZone,
        })),
        {
          id: `place:${id}:center`,
          sourceId: id,
          group: 'views' as const,
          title: copy.newTab,
          subtitle: copy.addViewAsTab,
        },
      ]
    }
    return []
  }

  const ask = async (text: string) => {
    const prompt = text.trim()
    if (!prompt || running) return
    setRunning(true)
    setQuery('')
    try {
      const run = await createAgentRun({
        messages: [{ role: 'user', content: prompt }],
        context: readUiContext(),
        workspace_id: session.workspaceId,
      })
      onAgentRun?.(run)
      onClose()
    } catch (error) {
      const message = error instanceof ApiError || error instanceof Error ? error.message : copy.agentNoReply
      setMode('ai')
      setTurns([{ role: 'user', text: prompt }])
      setAnswer(agentText(message))
    } finally {
      setRunning(false)
    }
  }

  useEffect(() => {
    const onAsk = () => {
      const live = inputRef.current?.value ?? ''
      if (live.trim()) void ask(live)
      else setMode('ai')
    }
    window.addEventListener('braian-palette-ask', onAsk)
    return () => window.removeEventListener('braian-palette-ask', onAsk)
  }, [ask])

  const openActions = (item: PaletteItem | undefined) => {
    if (!item) return
    const actions = secondaryOf(item)
    if (actions.length === 0) return
    setStack((current) => [...current, { label: argumentBreadcrumb(item.title), rows: actions }])
    setQuery('')
    setActive(0)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const row = active == null ? undefined : rows[active]
    const effect = paletteKeyEffect({
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      query,
      inQueryField: isPaletteQueryInput(event.target),
      mode,
      stackDepth: stack.length,
      escapeCloses: Boolean(startNewFromTemplate || startSwitchCatalog),
      activeIndex: active,
      rowCount: rows.length,
      row: row
        ? {
            argument: Boolean(row.argument),
            entity: secondaryOf(row).length > 0,
            ask: row.group === 'ask' || row.id === 'ask',
            disabled: row.disabled,
            openStructure: Boolean(parseOpenStructureChoice(row.sourceId ?? row.id)),
          }
        : undefined,
    })
    if (event.key === 'Tab' || (event.key === 'Enter' && mode === 'list' && active == null)) {
      event.preventDefault()
      event.stopPropagation()
    }
    // Typing highlights a row in a layout effect. Enter can arrive first.
    // Run the same row that highlight would, instead of leaving the palette open.
    if (event.key === 'Enter' && mode === 'list' && active == null && query.trim() && stack.length === 0) {
      const pick = resolveActiveAfterQuery(rows, query)
      const item = pick == null ? undefined : rows[pick]
      if (item && !item.disabled) {
        event.preventDefault()
        event.stopPropagation()
        if (parseOpenStructureChoice(item.sourceId ?? item.id)) {
          openStructurePlacementRef.current = event.ctrlKey || event.metaKey ? 'right' : 'center'
        }
        run(item)
      }
      return
    }
    if (effect.type === 'caret' || effect.type === 'none') return
    event.preventDefault()
    event.stopPropagation()
    if (effect.type === 'close') {
      onClose()
      return
    }
    if (effect.type === 'back') {
      paletteScrollList.current = true
      const restore = activeAtDepth.current[stack.length - 1]
      setStack((current) => current.slice(0, -1))
      setActive(restore ?? null)
      return
    }
    if (effect.type === 'ask') {
      // The document shortcut already asked (and preventDefault) when it saw Ctrl+J.
      if (event.defaultPrevented) return
      const live = inputRef.current?.value ?? query
      if (live.trim()) void ask(live)
      else setMode('ai')
      return
    }
    if (effect.type === 'actions') {
      paletteScrollList.current = true
      openActions(rows[effect.index])
      return
    }
    if (effect.type === 'activate') {
      const item = rows[effect.index]
      if (item && parseOpenStructureChoice(item.sourceId ?? item.id)) {
        openStructurePlacementRef.current = event.ctrlKey || event.metaKey ? 'right' : 'center'
      }
      if (item) run(item)
      return
    }
    if (effect.type === 'move') paletteScrollList.current = true
    setActive(effect.index)
  }

  const tab = tabHint({
    activeIndex: active,
    argument: Boolean(activeRow?.argument) && !activeRow?.disabled,
    ask: activeRow?.group === 'ask' || activeRow?.id === 'ask',
  })
  const highlighted = rows[active ?? 0]
  const highlightedActions = secondaryOf(highlighted)
  const highlightedRef = useRef(highlighted)
  const highlightedActionsRef = useRef(highlightedActions)
  highlightedRef.current = highlighted
  highlightedActionsRef.current = highlightedActions
  useEffect(() => {
    const onActions = () => {
      const item = highlightedRef.current
      const actions = highlightedActionsRef.current
      if (!item || actions.length === 0) return
      setStack((current) => [...current, { label: argumentBreadcrumb(item.title), rows: actions }])
      setQuery('')
      setActive(0)
    }
    window.addEventListener('braian-palette-actions', onActions)
    return () => window.removeEventListener('braian-palette-actions', onActions)
  }, [])

  const sublist = stack.length > 0
  const groups = groupBlocks(rows.filter((row) => row.group !== 'ask'), sublist)
  const askRow = rows.find((row) => row.group === 'ask')
  const resultCount = rows.filter((row) => row.group !== 'ask' && row.id !== 'ask').length
  const showEmpty = mode === 'list' && query.trim().length > 0 && resultCount === 0
  const showOpenStructureEmpty = mode === 'list'
    && !query.trim()
    && stack.length > 0
    && isOpenStructureSubmenuFrame(stack[stack.length - 1]?.label ?? '')
    && resultCount === 0
  const placeholder = mode === 'ai'
    ? copy.askAi
    : topFrame
      ? sublistPlaceholder(topFrame, types.map((type) => type.plural))
      : commandPlaceholder(types)
  const userTurns = turns.filter((turn) => turn.role === 'user')
  const question = userTurns.at(-1)?.text ?? ''
  const selected = active


  if (mode === 'fields') {
    const host = fieldsHost
    const editId = fieldsEditColumnId
    const open: FieldsPaletteOpen = (() => {
      if (editId && host) {
        const col = host.columns.find((item) => item.id === editId)
        if (col) return { kind: 'edit', column: col }
      }
      return { kind: 'browse' }
    })()
    if (!host) {
      return (
        <div className="palette" role="dialog" data-testid="command-palette">
          <p className="muted">{copy.openObjectTableForFields}</p>
          <Button type="button" variant="default" onClick={onClose}>{copy.close}</Button>
        </div>
      )
    }
    return (
      <div className="palette" role="dialog" data-testid="command-palette" data-fields-mode="true">
        <FieldsMode
          open={open}
          columns={host.columns}
          fields={host.fields}
          onClose={onClose}
          onToggleColumn={host.onToggleColumn}
          onShowColumn={host.onShowColumn}
          onReplaceColumn={host.onReplaceColumn}
          peerOptionsForField={host.peerOptionsForField}
          searchPeersForField={host.searchPeersForField}
        />
      </div>
    )
  }

  return (
    <div
      className="palette"
      role="dialog"
      data-testid="command-palette"
      data-entity-row={highlightedActions.length > 0 ? 'true' : 'false'}
      onMouseDown={onClose}
    >
      <Command
        className={mode === 'ai' ? 'ai-panel' : undefined}
        shouldFilter={false}
        loop={false}
        disablePointerSelection
        value={selected == null ? '' : rows[selected]?.id ?? ''}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDownCapture={onKeyDown}
      >
        <div className="palette-query">
          {mode === 'ai' ? <span className="ai-badge" data-testid="ai-badge">AI</span> : null}
          <div
            className="crumb"
            data-testid="palette-crumb"
            aria-label={crumbAccessibleName(stack.map((crumb) => crumb.label).join(' '))}
          >
            {stack.map((crumb) => crumb.label).join(' ')}
          </div>
          <CommandInput
            ref={inputRef}
            data-testid="palette-input"
            autoFocus
            role="combobox"
            aria-autocomplete="list"
            aria-controls="palette-list"
            aria-expanded={mode === 'list'}
            data-palette-active={selected == null ? '' : String(selected)}
            value={query}
            placeholder={placeholder}
            onValueChange={(value) => {
              if (value.trim() && mode === 'list') paletteScrollList.current = true
              setQuery(value)
              if (stack.length > 0) setActive(value.trim() ? 0 : 0)
              else if (!value.trim()) setActive(0)
            }}
          />
          {mode === 'ai' ? (
            <Button type="button" variant="icon" className="palette-close" onClick={onClose}>{copy.close}</Button>
          ) : null}
        </div>
        <div className="sr-only" aria-live="polite" data-testid="palette-results">{resultAnnouncement(resultCount, query)}</div>
        {mode === 'ai' ? (
          <div className="ai-log" data-testid="ai-log">
            {userTurns.slice(0, -1).map((turn, index) => (
              <Button key={`earlier-${index}`} type="button" variant="ghost" className="ai-earlier" onClick={() => { setQuery(turn.text); setEditing(index) }}>
                {turn.text}
              </Button>
            ))}
            {question ? <h2 className="ai-question" data-testid="ai-question">{question}</h2> : null}
            {running ? <div className="progress" data-testid="ai-progress"><div className="progress-bar" /></div> : null}
            {steps.length > 0 ? (
              <ol className="ai-steps">
                {steps.map((step) => (
                  <li key={step.id} className={step.state === 'done' ? 'ai-step done' : 'ai-step'} data-testid="ai-step">
                    {step.state === 'done' ? <Check size={14} /> : <span className="ai-step-mark" aria-hidden="true">…</span>}
                    <span>{step.text}</span>
                  </li>
                ))}
              </ol>
            ) : null}
            {answer ? <p className="ai-answer" data-testid="ai-answer">{renderAgentAnswer(answer)}</p> : null}
          </div>
        ) : (
            <CommandList ref={paletteListRef} id="palette-list" data-testid="palette-list" role="listbox">
              {showEmpty ? (
                <p className="palette-empty" data-testid="palette-empty">{copy.noResultsFor.replace('{query}', query.trim())}</p>
              ) : null}
              {showOpenStructureEmpty ? (
                <p className="palette-empty" data-testid="palette-open-structure-empty">{copy.openStructureEmpty}</p>
              ) : null}
              {groups.map((group) => (
                <div key={group.name} className="palette-group">
                  {group.name !== 'ask' && !(sublist && group.name !== 'recent') ? <div className="palette-heading">{group.name === 'search' ? searchGroupTitle(hits.map((hit) => hit.typeKey ?? ''), types) : groupTitle[group.name]}</div> : null}
                  {group.rows.map((row) => {
                    const index = rows.indexOf(row)
                    return (
                      <CommandItem
                        key={row.id}
                        id={`palette-opt-${index}`}
                        data-palette-index={index}
                        value={row.id}
                        role="option"
                        aria-selected={index === selected}
                        className={`${index === selected ? 'hit on' : 'hit'}${row.group === 'ask' ? ' ask' : ''}${row.disabled ? ' disabled' : ''}`}
                        disabled={row.disabled}
                        aria-disabled={row.disabled ? true : undefined}
                        onPointerDown={() => {
                          paletteActiveFromPointer.current = true
                          setActive(index)
                        }}
                        onSelect={() => run(row)}
                      >
                        <span className="hit-copy">
                          <span className="hit-title">{highlight(markedTitle(row), query)}</span>
                          {row.subtitle ? <small>{row.subtitle}</small> : null}
                        </span>
                        {row.chips && row.chips.length > 0 ? (
                          <span className="hit-chips">
                            {row.chips.map((chip) => (
                              <MetaChip key={chip.text} tone={chip.tone as ChipTone}>{chip.text}</MetaChip>
                            ))}
                          </span>
                        ) : null}
                        {row.kbd ? <Kbd>{row.kbd}</Kbd> : null}
                      </CommandItem>
                    )
                  })}
                </div>
              ))}
            </CommandList>
        )}
        {mode === 'list' && askRow ? (
          <CommandItem
            id={`palette-opt-${rows.indexOf(askRow)}`}
            data-palette-index={rows.indexOf(askRow)}
            value={askRow.id}
            role="option"
            aria-selected={rows.indexOf(askRow) === selected}
            className={rows.indexOf(askRow) === selected ? 'hit on ask' : 'hit ask'}
            onPointerDown={() => {
              paletteActiveFromPointer.current = true
              setActive(rows.indexOf(askRow))
            }}
            onSelect={() => run(askRow)}
          >
            <span className="hit-copy">
              <span className="hit-title">{highlight(markedTitle(askRow), query)}</span>
              {askRow.subtitle ? <small>{askRow.subtitle}</small> : null}
            </span>
            {askRow.kbd ? <Kbd>{askRow.kbd}</Kbd> : null}
          </CommandItem>
        ) : null}
        {mode === 'ai' ? (
          <div className="palette-foot" data-testid="palette-ai-foot">
            <span><Kbd>Enter</Kbd> {copy.send}</span>
            <span><Kbd>Esc</Kbd> {copy.close}</span>
          </div>
        ) : (
          <div className="palette-foot" data-testid="palette-foot">
            <span><Kbd>Enter</Kbd> {copy.run}</span>
            {tab === 'open' ? <span data-testid="palette-tab-hint"><Kbd>Tab</Kbd> {copy.open}</span> : null}
            {stack.length > 0 ? <span data-testid="palette-back-hint">⌫ {copy.back}</span> : null}
            <span><Kbd>Ctrl</Kbd>+<Kbd>J</Kbd> {copy.askAi}</span>
            <span><Kbd>Esc</Kbd> {copy.close}</span>
          </div>
        )}
      </Command>
    </div>
  )
}

function focusedStandard(defs: Json | undefined) {
  const target = modelFocus()
  if (target?.kind !== 'attribute' || !defs) return false
  const row = ((defs.attributes as Json[] | undefined) ?? []).find((item) => String(item.key) === target.key)
  if (!row) return false
  return isStandardAttribute(String(row.id ?? ''), String(row.key ?? ''))
}

function buildCatalog(
  workspaces: Array<{ id: string; name: string; share_token?: string | null }>,
  views: Array<{ id: string; title: string; type: string; state?: Json } & ShareableView>,
  viewerId: string | undefined,
  types: ReturnType<typeof typeNames>,
  openTypeKey: string,
  suggestions: number,
  feedbackEnabled?: boolean,
  theme: 'dark' | 'light' = 'dark',
  focusViewId?: string | null,
): PaletteItem[] {
  const focused = focusViewId ? views.find((view) => view.id === focusViewId) : undefined
  const trashActive = focused?.type === 'trash' ? readTrashActive() : null
  const channelActive = focused?.type === 'channels' ? readChannelActive() : null
  const showSelectSource = !focused || focused.type === 'object_table'
  const items: PaletteItem[] = [
    ...(suggestions > 0
      ? [{
          id: 'suggestions:review',
          group: 'views' as const,
          title: suggestedTitle(suggestions),
          subtitle: copy.reviewDraftsSubtitle,
          keywords: ['suggested', 'proposal', 'agent', 'import'],
        }]
      : []),
    ...workspaces.map((workspace, index) => ({
      id: `workspace:${workspace.id}`,
      group: 'views' as const,
      title: workspaceDisplayName(workspace.name, workspace.share_token),
      subtitle: copy.subtitleOpenWorkspace,
      kbd: index < 9 ? `Ctrl+${index + 1}` : undefined,
      shortcut: index < 9 ? `Ctrl+${index + 1}` : undefined,
    })),
    ...typeViewPaletteItems(types),
    ...views
      .filter((view) => view.type !== 'agent')
      .map((view) => ({
        id: `view:${view.id}`,
        group: 'views' as const,
        title: displayViewTitle(view, types, openTypeKey),
        subtitle: sharedViewOwnerLabel(view, viewerId) || copy.subtitleOpenView,
        keywords: [
          view.type,
          view.title,
          ...(view.type === 'structure_tree' ? ['tree', 'structure'] : []),
          ...(sharedViewOwnerLabel(view, viewerId) ? [sharedViewOwnerLabel(view, viewerId)] : []),
        ],
      })),
    newFromTemplateRootItem(),
    { id: 'import:file', group: 'views', title: copy.importFile, subtitle: copy.subtitleImportDrop },
    { id: 'import:mappings', group: 'views', title: copy.importMappings, subtitle: copy.subtitleImportMappings, keywords: ['import', 'mapping', 'saved', 'columns'] },
    ...(!views.some((view) => view.type === 'attribute_definitions')
      ? [{
          id: 'goto:attribute-definitions',
          group: 'views' as const,
          title: copy.attributeDefinitions,
          subtitle: copy.dataModel,
          keywords: ['attribute', 'definition', 'model'],
        }]
      : []),
    { id: 'model:rename-key', group: 'model', title: copy.renameKey, subtitle: copy.subtitleRenameKey, keywords: ['rename', 'key', 'attribute'] },
    { id: 'model:allowed-trees', group: 'model', title: copy.allowedTrees, subtitle: copy.subtitleAllowedTrees, keywords: ['tree', 'structure', 'type'] },
    ...registryPaletteRows({
      theme,
      target: {
        feedbackEnabled,
        ...(trashActive ? { trashKind: trashActive.kind, trashLabel: trashActive.name } : {}),
        ...(channelActive?.id ? { channelId: channelActive.id, channelName: channelActive.name } : {}),
        ...(focused ? viewShareTarget(focused, viewerId) : {}),
        ...(focused?.type === 'object_table'
          ? {
              viewId: focused.id,
              viewType: focused.type,
              sourceLocked: isSourceLocked(focused.state),
              ...(objectTableFocus()?.viewId === focused.id
                ? {
                    objectId: objectTableFocus()?.objectId,
                    column: objectTableFocus()?.column,
                    columnHeader: objectTableFocus()?.header,
                    columnEditable: objectTableFocus()?.editable,
                  }
                : {}),
            }
          : {}),
      },
    }),
    ...registryLayoutFocusPaletteRows(),
    { id: 'layout:reset_layout', group: 'views', title: copy.resetLayout, subtitle: copy.subtitleResetLayout },
    { id: 'workspace:delete', group: 'views', title: copy.deleteWorkspace, subtitle: copy.subtitleDeleteWorkspace, keywords: ['delete', 'remove', 'workspace'] },
    addViewRootItem(),
    openStructureRootItem(),
    ...(showSelectSource ? [selectSourceRootItem()] : []),
  ]
  if (feedbackEnabled) {
    items.push({
      id: 'feedback:send',
      group: 'views',
      title: copy.sendFeedback,
      subtitle: copy.reportBugSubtitle,
      kbd: chordForCommand('feedback:send'),
      shortcut: chordForCommand('feedback:send'),
    })
  }
  return items
}

// Field and column commands for the open table.
function columnEntries(columns: UiColumn[], activeColumn: string | null, columnPrefsOverride = false): PaletteItem[] {
  const items: PaletteItem[] = [
    { id: 'fields:select', group: 'views', title: `${copy.selectFields} ›`, subtitle: copy.subtitleSelectFields, keywords: ['field', 'column', 'select', 'show', 'hide', 'reorder'] },
    { id: 'filter:by', group: 'views', title: `${copy.filterBy} ›`, subtitle: copy.subtitleFilterBy, keywords: ['filter', 'path', 'unit'] },
    { id: 'export:columns', group: 'views', title: `${copy.exportColumns} ›`, subtitle: copy.subtitleExportColumns, keywords: ['export', 'path', 'column'] },
  ]
  if (columnPrefsOverride) {
    items.push({ id: 'columns:reset', group: 'views', title: copy.resetToDefault, subtitle: copy.subtitleResetColumns, keywords: ['column', 'reset', 'default', 'visibility', 'order'] })
  }
  if (columns.some((column) => !column.hidden)) {
    items.push({ id: 'columns:hide', group: 'views', title: `${copy.hideColumn} ›`, subtitle: copy.subtitleHideColumn, keywords: ['column'] })
  }
  const active = activeColumn && columns.some((column) => column.id === activeColumn && !column.hidden)
    ? activeColumn
    : null
  if (active) {
    const header = columns.find((column) => column.id === active)?.header ?? active
    items.push(...registryColumnMovePaletteRows({ column: active, columnHeader: header }))
  }
  return items
}

function columnRows(columns: UiColumn[], hide: boolean): PaletteItem[] {
  return columns
    .filter((column) => column.hidden !== hide)
    .map((column) => ({
      id: `column:${hide ? 'hide' : 'show'}:${column.id}`,
      group: 'views' as const,
      title: column.header,
      subtitle: hide ? copy.hideColumn : copy.showColumn,
    }))
}

function groupBlocks(rows: PaletteItem[], sublist: boolean) {
  if (sublist) {
    const recent = rows.filter((row) => row.group === 'recent')
    const rest = rows.filter((row) => row.group !== 'recent')
    return [
      ...(recent.length > 0 ? [{ name: 'recent' as const, rows: recent }] : []),
      ...(rest.length > 0 ? [{ name: 'views' as const, rows: rest }] : []),
    ]
  }
  return groupOrder
    .map((name) => ({ name, rows: rows.filter((row) => row.group === name) }))
    .filter((group) => group.rows.length > 0)
}

function highlight(text: string, query: string) {
  const needle = query.trim()
  if (!needle) return text
  const index = text.toLowerCase().indexOf(needle.toLowerCase())
  if (index < 0) return text
  return (
    <>
      {text.slice(0, index)}
      <mark className="mark">{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  )
}

function crumbAccessibleName(label: string): string | undefined {
  const name = label.replace(/\s*›\s*$/, '').trim()
  if (!name) return undefined
  return `${name}, press Backspace to go back`
}

function agentText(text: string) {
  if (/no model is connected|openai_api_key/i.test(text)) return copy.agentUnavailable
  return text
}
