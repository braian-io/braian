import { describe, expect, it } from 'vitest'
import { dockEdge, leaves, splitPair, tabGroup, views } from './layout'
import { agentViewIds, agentsNeedDockMigration, dedupeAgentViews, healAgentDockLayout, migrateAgentsToRightDock } from './agent-layout-migrate'
import type { SavedView } from './type-labels'

const table = 'table'
const detail = 'detail'
const agentA = 'agent-a'
const agentB = 'agent-b'

const catalog: SavedView[] = [
  { id: table, type: 'object_table', title: 'Products', state: {} },
  { id: detail, type: 'object_detail', title: 'Detail', state: {} },
  { id: agentA, type: 'agent', title: 'Ask', state: {} },
  { id: agentB, type: 'agent', title: 'Ask again', state: {} },
]

describe('dedupeAgentViews', () => {
  it('keeps one agent view record when several are saved', () => {
    const extra: SavedView = { id: 'agent-c', type: 'agent', title: 'Third', state: {} }
    const all = [...catalog, extra]
    const deduped = dedupeAgentViews(all, agentB)
    expect(deduped.views.filter((view) => view.type === 'agent').map((view) => view.id)).toEqual([agentB])
    expect(deduped.removed).toEqual(expect.arrayContaining([agentA, 'agent-c']))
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

  it('keeps at most one agent tab in a tab group', () => {
    const legacy = tabGroup([table, agentA, agentB], 2)
    const healed = healAgentDockLayout(legacy, catalog, agentB)
    const agentPane = leaves(healed.layout!).find((leaf) => leaf.views.includes(agentB))
    expect(agentPane?.views.filter((id) => id === agentA || id === agentB)).toEqual([agentB])
  })

  it('collapses multiple agent panes into one tab', () => {
    const sideBySide = splitPair('horizontal', 0.5, tabGroup([agentA]), tabGroup([agentB]))
    const healed = healAgentDockLayout(sideBySide, catalog, agentB)
    expect(views(healed.layout!).filter((id) => id === agentA || id === agentB)).toEqual([agentB])
  })

  it('keeps the products pane origin when docking on the right', () => {
    const base = splitPair('horizontal', 0.55, tabGroup([table]), tabGroup([detail]))
    const tableBefore = leaves(base).find((leaf) => leaf.views.includes(table))
    expect(tableBefore?.rect.x).toBe(0)
    const docked = dockEdge(base, agentA, 'right', 0.3)
    const tableAfter = leaves(docked).find((leaf) => leaf.views.includes(table))
    expect(tableAfter?.rect.x).toBeCloseTo(tableBefore?.rect.x ?? 0, 4)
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