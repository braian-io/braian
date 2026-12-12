import { activate, agentDockShare, dockEdge, insert, leaves, migrateLayout, normalize, remove, views, type Node, type TabsNode } from './layout'
import type { SavedView } from './type-labels'

const AGENT_DOCK_SHARE = 0.3
const RIGHT_EDGE_EPS = 1e-3
const EMPTY_RUN_KEY = '__no_run__'

export function agentRunKey(view: SavedView | undefined): string {
  return String(view?.state?.run_id ?? '').trim()
}

function pickAgentView(group: SavedView[], preferId?: string): SavedView {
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

/** Drop duplicate agent tabs in one tab group (same run_id or duplicate empty runs). */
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
    const buckets = new Map<string, string[]>()
    for (const id of agents) {
      const key = agentRunKey(viewById.get(id)) || EMPTY_RUN_KEY
      const group = buckets.get(key) ?? []
      group.push(id)
      buckets.set(key, group)
    }
    const keep = new Set<string>()
    for (const [, ids] of buckets) {
      if (ids.length === 1) {
        keep.add(ids[0]!)
        continue
      }
      const viewsInGroup = ids.map((id) => viewById.get(id)).filter((view): view is SavedView => Boolean(view))
      const winner = preferId && ids.includes(preferId) ? preferId : pickAgentView(viewsInGroup, preferId).id
      keep.add(winner)
      for (const id of ids) if (id !== winner) removed.add(id)
    }
    const nextViews = node.views.filter((id) => !agentIds.has(id) || keep.has(id))
    const previousActive = node.views[node.active] ?? [...keep][0]
    const activeId = nextViews.includes(previousActive) ? previousActive : [...keep][0]
    const active = Math.max(0, nextViews.indexOf(activeId ?? ''))
    return { type: 'tabs', views: nextViews, active } satisfies TabsNode
  }
  return { layout: normalize(visit(layout)), removed: [...removed] }
}

/** Drop duplicate agent view records (same run_id, or multiple empty runs). Distinct sessions stay. */
export function dedupeAgentViews(viewsList: SavedView[], preferId?: string): { views: SavedView[]; removed: string[] } {
  const agents = viewsList.filter((view) => view.type === 'agent')
  if (agents.length <= 1) return { views: viewsList, removed: [] }
  const removed = new Set<string>()
  const byRun = new Map<string, SavedView[]>()
  const empties: SavedView[] = []
  for (const agent of agents) {
    const key = agentRunKey(agent)
    if (!key) empties.push(agent)
    else {
      const group = byRun.get(key) ?? []
      group.push(agent)
      byRun.set(key, group)
    }
  }
  for (const [, group] of byRun) {
    if (group.length <= 1) continue
    const keep = pickAgentView(group, preferId)
    for (const view of group) if (view.id !== keep.id) removed.add(view.id)
  }
  if (empties.length > 1) {
    const keep = pickAgentView(empties, preferId)
    for (const view of empties) if (view.id !== keep.id) removed.add(view.id)
  }
  if (removed.size === 0) return { views: viewsList, removed: [] }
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
  if (agentIds.size > 1 && distinctAgentRunCount(viewsList, agentIds) <= 1) {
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
  if (agentIds.size === 0 || !agentsNeedDockMigration(next, agentIds)) {
    return changed ? { changed: true, layout: next } : { changed: false, layout: undefined }
  }
  return {
    changed: true,
    layout: migrateAgentsToRightDock(next, [...agentIds].filter((id) => views(next).includes(id)), focus),
  }
}