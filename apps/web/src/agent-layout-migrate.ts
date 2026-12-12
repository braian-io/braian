import { activate, agentDockShare, dockEdge, insert, leaves, migrateLayout, normalize, remove, views, type Node, type TabsNode } from './layout'
import type { SavedView } from './type-labels'

const AGENT_DOCK_SHARE = 0.3
const RIGHT_EDGE_EPS = 1e-3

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

/** Keep one agent tab per tab group; extra agent view ids are returned in `removed`. */
export function dedupeAgentTabsInLayout(layout: Node, agentIds: Set<string>, preferId?: string): { layout: Node; removed: string[] } {
  if (agentIds.size < 2) return { layout, removed: [] }
  const removed = new Set<string>()
  const visit = (node: Node): Node => {
    if (node.type !== 'tabs') {
      return { ...node, children: node.children.map(visit) }
    }
    const agents = node.views.filter((id) => agentIds.has(id))
    if (agents.length <= 1) return node
    const keep = (preferId && agents.includes(preferId) ? preferId : agents[0])!
    for (const id of agents) {
      if (id !== keep) removed.add(id)
    }
    const nextViews = node.views.filter((id) => !removed.has(id))
    const previousActive = node.views[node.active] ?? keep
    const activeId = nextViews.includes(previousActive) ? previousActive : keep
    const active = Math.max(0, nextViews.indexOf(activeId))
    return { type: 'tabs', views: nextViews, active } satisfies TabsNode
  }
  return { layout: normalize(visit(layout)), removed: [...removed] }
}

export function dedupeAgentViews(viewsList: SavedView[], preferId?: string): { views: SavedView[]; removed: string[] } {
  const agents = viewsList.filter((view) => view.type === 'agent')
  if (agents.length <= 1) return { views: viewsList, removed: [] }
  const keep = (preferId && agents.some((view) => view.id === preferId)
    ? agents.find((view) => view.id === preferId)
    : agents[0]) ?? agents[0]
  const removed = new Set(agents.filter((view) => view.id !== keep.id).map((view) => view.id))
  return {
    views: viewsList.filter((view) => !removed.has(view.id)),
    removed: [...removed],
  }
}

export function healAgentDockLayout(
  layout: Node | undefined,
  viewsList: SavedView[],
  focus?: string,
): { changed: boolean; layout: Node | undefined } {
  const base = layout ? migrateLayout(layout) : { type: 'tabs' as const, views: [] as string[], active: 0 }
  const agentIds = agentViewIds(viewsList)
  let next = base
  let changed = false
  if (agentIds.size > 1) {
    const single = keepSingleAgentInLayout(next, agentIds, focus)
    if (single.removed.length > 0) {
      next = single.layout
      changed = true
    }
    const deduped = dedupeAgentTabsInLayout(next, agentIds, focus)
    if (deduped.removed.length > 0) {
      next = deduped.layout
      changed = true
    }
  }
  if (agentIds.size === 0 || !agentsNeedDockMigration(next, agentIds)) {
    return changed ? { changed: true, layout: next } : { changed: false, layout: undefined }
  }
  return {
    changed: true,
    layout: migrateAgentsToRightDock(next, [...agentIds].filter((id) => views(next).includes(id)), focus),
  }
}