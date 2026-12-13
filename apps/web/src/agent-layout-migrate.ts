import type { Json } from './api'
import type { AgentRunSummary } from './agent-runs'
import { activate, agentDockShare, dockEdge, insert, leaves, migrateLayout, normalize, remove, views, type Node, type TabsNode } from './layout'
import type { SavedView } from './type-labels'
import { isTypeWorkspace } from './type-workspaces'

const AGENT_DOCK_SHARE = 0.3
const RIGHT_EDGE_EPS = 1e-3
export function agentRunKey(view: SavedView | undefined): string {
  return String(view?.state?.run_id ?? '').trim()
}

function agentPreferId(
  group: SavedView[],
  layout: Node | undefined,
  preferId?: string,
): string | undefined {
  const agentIds = new Set(group.map((view) => view.id))
  if (layout) {
    const open = views(layout).filter((id) => agentIds.has(id))
    if (preferId && open.includes(preferId)) return preferId
    if (open.length > 0) return open[0]
  }
  if (preferId && agentIds.has(preferId)) return preferId
  return undefined
}

function pickAgentView(group: SavedView[], preferId?: string, layout?: Node): SavedView {
  const layoutPick = agentPreferId(group, layout, preferId)
  if (layoutPick) {
    const hit = group.find((view) => view.id === layoutPick)
    if (hit) return hit
  }
  if (preferId) {
    const hit = group.find((view) => view.id === preferId)
    if (hit) return hit
  }
  return group[0]!
}

/** How many distinct agent sessions exist in the saved view list. */
export function distinctAgentRunCount(viewsList: SavedView[], agentIds: Set<string>): number {
  const keys = new Set<string>()
  let hasEmpty = false
  for (const view of viewsList) {
    if (!agentIds.has(view.id)) continue
    const key = agentRunKey(view)
    if (key) keys.add(key)
    else hasEmpty = true
  }
  return keys.size + (hasEmpty ? 1 : 0)
}

export function agentViewIds(views: SavedView[]): Set<string> {
  return new Set(views.filter((view) => view.type === 'agent').map((view) => view.id))
}

export function agentsNeedDockMigration(layout: Node, agentIds: Set<string>): boolean {
  if (agentIds.size === 0) return false
  const openAgents = views(layout).filter((id) => agentIds.has(id))
  if (openAgents.length === 0) return false
  const agentLeaves = leaves(layout).filter((leaf) => leaf.views.some((id) => agentIds.has(id)))
  if (agentLeaves.length === 0) return true
  for (const leaf of agentLeaves) {
    if (leaf.views.some((id) => !agentIds.has(id))) return true
  }
  if (agentLeaves.length > 1) return true
  const rightmost = Math.max(...leaves(layout).map((leaf) => leaf.rect.x + leaf.rect.w))
  const dock = agentLeaves[0]
  if (dock.rect.x + dock.rect.w < rightmost - RIGHT_EDGE_EPS) return true
  const docked = new Set(dock.views)
  return openAgents.some((id) => !docked.has(id))
}

/** Legacy center/tab agent views move into one right-edge dock tab group. */
export function migrateAgentsToRightDock(layout: Node, agentIds: readonly string[], focus?: string): Node {
  const order = views(layout).filter((id) => agentIds.includes(id))
  const ids = order.length > 0 ? order : [...agentIds]
  if (ids.length === 0) return layout
  let next = layout
  for (const id of ids) next = remove(next, id)
  const primary = ids[0]
  if (views(next).length === 0) {
    next = { type: 'tabs', views: [primary], active: 0 }
  } else {
    next = dockEdge(next, primary, 'right', agentDockShare(next, AGENT_DOCK_SHARE))
  }
  for (let index = 1; index < ids.length; index += 1) {
    next = insert(next, primary, ids[index], 'center')
  }
  const focusId =
    focus && ids.includes(focus) ? focus : ids.includes(focus ?? '') ? focus! : ids[ids.length - 1]
  if (focusId) next = activate(next, focusId)
  return normalize(next)
}

/** One agent pane in the whole layout; extra agent view ids are removed from the tree. */
export function keepSingleAgentInLayout(layout: Node, agentIds: Set<string>, preferId?: string): { layout: Node; removed: string[] } {
  if (agentIds.size <= 1) return { layout, removed: [] }
  const openAgents = views(layout).filter((id) => agentIds.has(id))
  if (openAgents.length <= 1) return { layout, removed: [] }
  const keep = (preferId && openAgents.includes(preferId) ? preferId : openAgents[0])!
  const removed = openAgents.filter((id) => id !== keep)
  let next = layout
  for (const id of removed) next = remove(next, id)
  return { layout: normalize(next), removed }
}

/** Drop extra agent tabs in one tab group so at most one Agent tab shows per group. */
export function dedupeAgentTabsInLayout(
  layout: Node,
  viewsList: SavedView[],
  agentIds: Set<string>,
  preferId?: string,
): { layout: Node; removed: string[] } {
  if (agentIds.size < 2) return { layout, removed: [] }
  const viewById = new Map(viewsList.map((view) => [view.id, view]))
  const removed = new Set<string>()
  const visit = (node: Node): Node => {
    if (node.type !== 'tabs') {
      return { ...node, children: node.children.map(visit) }
    }
    const agents = node.views.filter((id) => agentIds.has(id))
    if (agents.length <= 1) return node
    const viewsInGroup = agents.map((id) => viewById.get(id)).filter((view): view is SavedView => Boolean(view))
    const winner = preferId && agents.includes(preferId)
      ? preferId
      : pickAgentView(viewsInGroup, preferId, layout).id
    for (const id of agents) if (id !== winner) removed.add(id)
    const nextViews = node.views.filter((id) => !agentIds.has(id) || id === winner)
    const previousActive = node.views[node.active] ?? winner
    const activeId = nextViews.includes(previousActive) ? previousActive : winner
    const active = Math.max(0, nextViews.indexOf(activeId ?? ''))
    return { type: 'tabs', views: nextViews, active } satisfies TabsNode
  }
  return { layout: normalize(visit(layout)), removed: [...removed] }
}

/** Keep a single agent view per workspace (layout / focus wins), regardless of run_id. */
export function dedupeAgentViews(
  viewsList: SavedView[],
  preferId?: string,
  layout?: Node,
): { views: SavedView[]; removed: string[] } {
  const agents = viewsList.filter((view) => view.type === 'agent')
  if (agents.length <= 1) return { views: viewsList, removed: [] }
  const keep = pickAgentView(agents, preferId, layout)
  const removed = new Set(agents.filter((view) => view.id !== keep.id).map((view) => view.id))
  return {
    views: viewsList.filter((view) => !removed.has(view.id)),
    removed: [...removed],
  }
}

export type AgentViewCreate = {
  id: string
  type: 'agent'
  title: string
  state: Json
  pane?: string
  position?: number
}

/** Canonical type workspaces (Products, Items, …) keep one Agent pane when views were lost. */
export function planTypeWorkspaceAgentView(
  workspace: { share_token?: string | null },
  viewsList: SavedView[],
  options?: { newId?: () => string },
): { create: AgentViewCreate[] } {
  if (!isTypeWorkspace(workspace.share_token)) return { create: [] }
  if (viewsList.some((view) => view.type === 'agent')) return { create: [] }
  const newId = options?.newId ?? (() => crypto.randomUUID())
  const id = newId()
  return {
    create: [{
      id,
      type: 'agent',
      title: 'Agent', // i18n-allow seeded view title
      state: {},
      pane: 'main',
      position: viewsList.length,
    }],
  }
}

export function withPlannedAgentViews(viewsList: SavedView[], create: readonly AgentViewCreate[]): SavedView[] {
  if (create.length === 0) return viewsList
  const planned = create.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    state: row.state,
  }))
  return [...viewsList, ...planned]
}

export type AgentDockHealOptions = {
  /** False when healing a saved personal layout that may intentionally omit Agent. */
  allowOrphanAgentDock?: boolean
  /** Agent view ids the user closed (tab_open false); do not re-dock these. */
  suppressedAgentViewIds?: ReadonlySet<string>
  /** Newly planned agent views must dock even when allowOrphanAgentDock is false. */
  forceDockAgentViewIds?: ReadonlySet<string>
}

/** Personal layout heal: respect tab_open false, force-dock tab_open true when no Agent tab is open. */
export function personalAgentDockHealOptions(
  workspace: { share_token?: string | null },
  viewsList: SavedView[],
  layout: Node | undefined,
  agentRuns: readonly AgentRunSummary[] | undefined,
  treatAsPersonal: boolean,
): AgentDockHealOptions {
  const planned = planTypeWorkspaceAgentView(workspace, viewsList)
  const workspaceAgentIds = new Set(viewsList.filter((view) => view.type === 'agent').map((view) => view.id))
  const openAgentInLayout = layout
    ? views(migrateLayout(layout)).filter((id) => workspaceAgentIds.has(id))
    : []
  const tabOpenForceDock =
    treatAsPersonal && openAgentInLayout.length === 0
      ? (agentRuns ?? [])
          .filter((run) => run.tab_open === true && run.view_id)
          .map((run) => String(run.view_id))
          .filter((id) => workspaceAgentIds.has(id))
      : []
  const forceDockIds = [...planned.create.map((row) => row.id), ...tabOpenForceDock]
  const suppressed = agentRuns
    ? new Set(
        agentRuns
          .filter((run) => run.tab_open === false && run.view_id)
          .map((run) => String(run.view_id)),
      )
    : undefined
  return {
    allowOrphanAgentDock: false,
    suppressedAgentViewIds: suppressed,
    forceDockAgentViewIds: forceDockIds.length > 0 ? new Set(forceDockIds) : undefined,
  }
}

export function healAgentDockLayout(
  layout: Node | undefined,
  viewsList: SavedView[],
  focus?: string,
  options?: AgentDockHealOptions,
): { changed: boolean; layout: Node | undefined } {
  const base = layout ? migrateLayout(layout) : { type: 'tabs' as const, views: [] as string[], active: 0 }
  const agentIds = agentViewIds(viewsList)
  let next = base
  let changed = false
  const suppressed = options?.suppressedAgentViewIds
  if (suppressed && suppressed.size > 0) {
    for (const id of suppressed) {
      if (!views(next).includes(id)) continue
      next = remove(next, id)
      changed = true
    }
    next = normalize(next)
  }
  if (agentIds.size > 1) {
    const single = keepSingleAgentInLayout(next, agentIds, focus)
    if (single.removed.length > 0) {
      next = single.layout
      changed = true
    }
  }
  if (agentIds.size > 1) {
    const deduped = dedupeAgentTabsInLayout(next, viewsList, agentIds, focus)
    if (deduped.removed.length > 0) {
      next = deduped.layout
      changed = true
    }
  }
  const openInLayout = views(next).filter((id) => agentIds.has(id))
  const mayOrphanDock = options?.allowOrphanAgentDock !== false
  const forcedDock = options?.forceDockAgentViewIds
  if ((mayOrphanDock || (forcedDock && forcedDock.size > 0)) && agentIds.size > 0 && openInLayout.length === 0) {
    const dockIds = [...agentIds].filter((id) => {
      if (forcedDock?.has(id)) return true
      if (!mayOrphanDock) return false
      return !options?.suppressedAgentViewIds?.has(id)
    })
    if (dockIds.length > 0) {
      return {
        changed: true,
        layout: migrateAgentsToRightDock(next, dockIds, focus),
      }
    }
  }
  if (agentIds.size === 0 || !agentsNeedDockMigration(next, agentIds)) {
    return changed ? { changed: true, layout: next } : { changed: false, layout: undefined }
  }
  return {
    changed: true,
    layout: migrateAgentsToRightDock(next, [...agentIds], focus),
  }
}