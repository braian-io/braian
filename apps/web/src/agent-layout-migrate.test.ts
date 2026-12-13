import { describe, expect, it } from 'vitest'
import { dockEdge, leaves, splitPair, tabGroup, views } from './layout'
import {
  agentViewIds,
  agentsNeedDockMigration,
  dedupeAgentViews,
  healAgentDockLayout,
  migrateAgentsToRightDock,
  personalAgentDockHealOptions,
  planTypeWorkspaceAgentView,
  withPlannedAgentViews,
} from './agent-layout-migrate'
import type { AgentRunSummary } from './agent-runs'
import type { SavedView } from './type-labels'

function agentRun(patch: Partial<AgentRunSummary>): AgentRunSummary {
  return {
    id: 'run',
    title: 'prompt',
    status: 'done',
    mode: 'foreground',
    session_kind: 'own',
    hidden: false,
    tab_open: true,
    workspace_id: 'ws-1',
    created_at: '2026-11-04T18:00:00Z',
    updated_at: '2026-11-04T18:00:00Z',
    ...patch,
  }
}

const table = 'table'
const detail = 'detail'
const agentA = 'agent-a'
const agentB = 'agent-b'

const catalog: SavedView[] = [
  { id: table, type: 'object_table', title: 'Products', state: {} },
  { id: detail, type: 'object_detail', title: 'Detail', state: {} },
  { id: agentA, type: 'agent', title: 'Ask', state: { run_id: 'run-a' } },
  { id: agentB, type: 'agent', title: 'Ask again', state: { run_id: 'run-b' } },
]

describe('dedupeAgentViews', () => {
  it('collapses distinct run_id agent sessions to one view', () => {
    const deduped = dedupeAgentViews(catalog, agentB)
    expect(deduped.views.filter((view) => view.type === 'agent').map((view) => view.id)).toEqual([agentB])
    expect(deduped.removed).toEqual([agentA])
  })

  it('drops duplicate agent records that share the same run_id', () => {
    const clone: SavedView = {
      id: 'agent-c',
      type: 'agent',
      title: 'Third',
      state: { run_id: 'run-a' },
    }
    const deduped = dedupeAgentViews([...catalog, clone], agentA)
    expect(deduped.views.filter((view) => view.type === 'agent').map((view) => view.id)).toEqual([agentA])
    expect(deduped.removed.sort()).toEqual(['agent-b', 'agent-c'].sort())
  })

  it('collapses multiple agent views with no run_id to one', () => {
    const emptyA: SavedView = { id: 'empty-a', type: 'agent', title: 'Agent', state: {} }
    const emptyB: SavedView = { id: 'empty-b', type: 'agent', title: 'Agent', state: {} }
    const withRuns = [...catalog, emptyA, emptyB]
    const deduped = dedupeAgentViews(withRuns, 'empty-b')
    expect(deduped.views.filter((view) => view.type === 'agent').map((view) => view.id)).toEqual(['empty-b'])
    expect(deduped.removed.sort()).toEqual([agentA, agentB, 'empty-a'].sort())
  })
})

describe('healAgentDockLayout', () => {
  it('moves a legacy agent tab out of the products tab group', () => {
    const legacy = tabGroup([table, agentA], 1)
    expect(agentsNeedDockMigration(legacy, agentViewIds(catalog))).toBe(true)
    const healed = healAgentDockLayout(legacy, catalog, agentA)
    expect(healed.changed).toBe(true)
    const next = healed.layout!
    expect(views(next)).toEqual([table, agentA])
    const tablePane = leaves(next).find((leaf) => leaf.views.includes(table))
    const agentPane = leaves(next).find((leaf) => leaf.views.includes(agentA))
    expect(tablePane?.views).toEqual([table])
    expect(agentPane?.views).toEqual([agentA])
    expect((agentPane?.rect.x ?? 0) + (agentPane?.rect.w ?? 0)).toBeGreaterThan((tablePane?.rect.x ?? 0) + (tablePane?.rect.w ?? 0))
  })

  it('is idempotent once agents sit in the right dock', () => {
    const legacy = tabGroup([table, agentA], 1)
    const first = healAgentDockLayout(legacy, catalog, agentA)
    const second = healAgentDockLayout(first.layout, catalog, agentA)
    expect(second.changed).toBe(false)
  })

  it('keeps one agent tab in a tab group when several agent views exist', () => {
    const dup: SavedView = { id: 'agent-dup', type: 'agent', title: 'Agent', state: { run_id: 'run-a' } }
    const viewsList = [...catalog, dup]
    const legacy = tabGroup([table, agentA, agentB, 'agent-dup'], 3)
    const healed = healAgentDockLayout(legacy, viewsList, agentA)
    const agentPane = leaves(healed.layout!).find((leaf) => leaf.views.includes(agentA))
    expect(agentPane?.views.filter((id) => id === agentA || id === agentB || id === 'agent-dup')).toEqual([agentA])
  })

  it('collapses multiple agent panes when every agent is a duplicate empty session', () => {
    const emptyOnly: SavedView[] = [
      { id: table, type: 'object_table', title: 'Products', state: {} },
      { id: 'e1', type: 'agent', title: 'Agent', state: {} },
      { id: 'e2', type: 'agent', title: 'Agent', state: {} },
    ]
    const sideBySide = splitPair('horizontal', 0.5, tabGroup(['e1']), tabGroup(['e2']))
    const healed = healAgentDockLayout(sideBySide, emptyOnly, 'e2')
    expect(views(healed.layout!).filter((id) => id === 'e1' || id === 'e2')).toEqual(['e2'])
  })

  it('keeps the products pane origin when docking on the right', () => {
    const base = splitPair('horizontal', 0.55, tabGroup([table]), tabGroup([detail]))
    const tableBefore = leaves(base).find((leaf) => leaf.views.includes(table))
    expect(tableBefore?.rect.x).toBe(0)
    const docked = dockEdge(base, agentA, 'right', 0.3)
    const tableAfter = leaves(docked).find((leaf) => leaf.views.includes(table))
    expect(tableAfter?.rect.x).toBeCloseTo(tableBefore?.rect.x ?? 0, 4)
  })

  it('docks an orphaned agent view when the layout has zero Agent tabs', () => {
    const orphan = 'agent-orphan'
    const viewsList: SavedView[] = [
      { id: table, type: 'object_table', title: 'Products', state: {} },
      { id: orphan, type: 'agent', title: 'Agent', state: {} },
    ]
    const healed = healAgentDockLayout(tabGroup([table]), viewsList, table)
    expect(healed.changed).toBe(true)
    expect(views(healed.layout!).filter((id) => id === orphan)).toEqual([orphan])
  })

  it('docks a planned agent when personal heal omits orphan re-dock', () => {
    const planned = planTypeWorkspaceAgentView({ share_token: 'braian-type-product' }, [
      { id: table, type: 'object_table', title: 'Products', state: {} },
    ], { newId: () => 'agent-new' })
    const viewsList = withPlannedAgentViews(
      [{ id: table, type: 'object_table', title: 'Products', state: {} }],
      planned.create,
    )
    const healed = healAgentDockLayout(tabGroup([table]), viewsList, table, {
      allowOrphanAgentDock: false,
      forceDockAgentViewIds: new Set(planned.create.map((row) => row.id)),
    })
    expect(healed.changed).toBe(true)
    expect(views(healed.layout!).filter((id) => id === 'agent-new')).toEqual(['agent-new'])
  })

  it('personalAgentDockHealOptions force-docks tab_open views with no Agent tab open', () => {
    const seeded = 'agent-seeded'
    const runs = [agentRun({ id: 'run-1', tab_open: true, view_id: seeded })]
    const viewsList: SavedView[] = [
      { id: table, type: 'object_table', title: 'Products', state: {} },
      { id: seeded, type: 'agent', title: 'Agent', state: { run_id: 'run-1' } },
    ]
    const opts = personalAgentDockHealOptions(
      { share_token: 'braian-type-product' },
      viewsList,
      tabGroup([table]),
      runs,
      true,
    )
    expect(opts.forceDockAgentViewIds?.has(seeded)).toBe(true)
    const healed = healAgentDockLayout(tabGroup([table]), viewsList, table, opts)
    expect(views(healed.layout!).filter((id) => id === seeded)).toEqual([seeded])
  })

  it('docks an existing agent when tab_open forces dock on a personal layout', () => {
    const seeded = 'agent-seeded'
    const viewsList: SavedView[] = [
      { id: table, type: 'object_table', title: 'Products', state: {} },
      { id: seeded, type: 'agent', title: 'Agent', state: { run_id: 'run-seed' } },
    ]
    const healed = healAgentDockLayout(tabGroup([table]), viewsList, table, {
      allowOrphanAgentDock: false,
      forceDockAgentViewIds: new Set([seeded]),
    })
    expect(healed.changed).toBe(true)
    expect(views(healed.layout!).filter((id) => id === seeded)).toEqual([seeded])
  })

  it('removes user-closed agent tabs from a saved layout', () => {
    const closed = 'agent-closed'
    const viewsList: SavedView[] = [
      { id: table, type: 'object_table', title: 'Products', state: {} },
      { id: closed, type: 'agent', title: 'Agent', state: { run_id: 'run-1' } },
    ]
    const withAgent = dockEdge(tabGroup([table]), closed, 'right', 0.3)
    const healed = healAgentDockLayout(withAgent, viewsList, table, {
      allowOrphanAgentDock: true,
      suppressedAgentViewIds: new Set([closed]),
    })
    expect(healed.changed).toBe(true)
    expect(views(healed.layout!).filter((id) => id === closed)).toEqual([])
  })

  it('does not re-dock a user-closed agent when personal heal blocks orphan dock', () => {
    const closed = 'agent-closed'
    const viewsList: SavedView[] = [
      { id: table, type: 'object_table', title: 'Products', state: {} },
      { id: closed, type: 'agent', title: 'Agent', state: { run_id: 'run-1' } },
    ]
    const healed = healAgentDockLayout(tabGroup([table]), viewsList, table, {
      allowOrphanAgentDock: false,
      suppressedAgentViewIds: new Set([closed]),
    })
    expect(healed.changed).toBe(false)
    expect(views(healed.layout ?? tabGroup([table])).filter((id) => id === closed)).toEqual([])
  })

  it('repairs a horizontal split when the agent is not on the right', () => {
    const wrong = splitPair('horizontal', 0.3, tabGroup([agentA]), tabGroup([table, detail]))
    expect(agentsNeedDockMigration(wrong, agentViewIds(catalog))).toBe(true)
    const next = migrateAgentsToRightDock(wrong, [agentA], agentA)
    const tablePane = leaves(next).find((leaf) => leaf.views.includes(table))
    const agentPane = leaves(next).find((leaf) => leaf.views.includes(agentA))
    expect((agentPane?.rect.x ?? 0)).toBeGreaterThan((tablePane?.rect.x ?? 0))
  })
})