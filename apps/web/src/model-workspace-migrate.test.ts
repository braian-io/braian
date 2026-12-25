import { describe, expect, it } from 'vitest'
import { planTypeWorkspaceAgentView, withPlannedAgentViews } from './agent-layout-migrate'
import { leaves, splitPair, tabGroup, views as layoutViews, type Node } from './layout'
import {
  MODEL_WORKSPACE_VIEW_SPECS,
  healCatalogsWorkspace,
  healDataModelWorkspace,
  healLayoutDocument,
  layoutHasMissingViews,
  duplicateAgentTabsOpenInLayout,
  layoutHealNeeded,
  hasFullModelTemplate,
  isKnownViewType,
  isLegacyPreviewView,
  looksLikeRawViewId,
  migrateLegacyModelViews,
  needsLegacyModelMigration,
  pruneMissingViewIds,
} from './model-workspace-migrate'
import { workspaceTemplates } from './templates'
import type { SavedView } from './type-labels'

const legacyViews = [
  { id: 'v-model', type: 'data_model', title: 'Model', state: { mode: 'tree' } },
  { id: 'v-attrs', type: 'data_model', title: 'Attributes', state: { mode: 'classes' } },
  { id: 'v-preview', type: 'data_model', title: 'Preview', state: { mode: 'card' } },
  { id: 'v-defs', type: 'attribute_definitions', title: 'Attribute definitions', state: {} },
]

describe('legacy data model workspace migration', () => {
  it('matches the model template view list', () => {
    const model = workspaceTemplates([]).find((item) => item.id === 'model')
    expect(model?.views.map((view) => ({ type: view.type, title: view.title, state: view.state }))).toEqual(
      MODEL_WORKSPACE_VIEW_SPECS.map((view) => ({ type: view.type, title: view.title, state: { ...view.state } })),
    )
  })

  it('detects pre-#99 Model + Preview workspaces and not already-migrated ones', () => {
    expect(needsLegacyModelMigration({ share_token: 'braian-model' }, legacyViews)).toBe(true)
    expect(isLegacyPreviewView(legacyViews[2]!)).toBe(true)
    const modern = [
      { id: 's', type: 'data_model', title: 'Structures', state: { mode: 'tree' } },
      { id: 'o', type: 'object_types', title: 'Object types', state: {} },
    ]
    expect(needsLegacyModelMigration({ share_token: 'braian-model' }, modern)).toBe(false)
  })

  it('remaps Model/Preview onto the standard template and creates missing tables', () => {
    let n = 0
    const patch = migrateLegacyModelViews({ share_token: 'braian-model' }, legacyViews, {
      newId: () => `new-${++n}`,
    })
    expect(patch.changed).toBe(true)
    expect(patch.views.find((view) => view.id === 'v-model')).toMatchObject({ title: 'Structures' })
    expect(patch.views.find((view) => view.id === 'v-attrs')).toMatchObject({ title: 'Type attributes' })
    expect(patch.views.find((view) => view.id === 'v-preview')).toMatchObject({
      type: 'object_types',
      title: 'Object types',
    })
    expect((patch.create ?? []).map((view) => view.type)).toEqual([
      'link_types',
      'value_lists',
      'value_list_values',
      'units',
      'graph',
    ])
    expect(JSON.stringify(patch.layout)).toContain('v-model')
  })

  it('is a no-op once object_types exists (persist must not run)', () => {
    const modern = [
      { id: 's', type: 'data_model', title: 'Structures', state: { mode: 'tree' } },
      { id: 'o', type: 'object_types', title: 'Object types', state: {} },
    ]
    const patch = migrateLegacyModelViews({ share_token: 'braian-model' }, modern)
    expect(patch.changed).toBe(false)
    expect(patch.create ?? []).toEqual([])
    expect(patch.layout).toBeUndefined()
  })

  it('marks unknown view types', () => {
    expect(isKnownViewType('object_types')).toBe(true)
    expect(isKnownViewType('activity')).toBe(true)
    expect(isKnownViewType('model_nav')).toBe(false)
  })
})

describe('dangling Data model layout heal', () => {
  it('detects raw UUID tab labels', () => {
    expect(looksLikeRawViewId('fc83990b-8fa8-4c11-9abc-1234567890ab')).toBe(true)
    expect(looksLikeRawViewId('Structures')).toBe(false)
  })

  it('prunes layout ids that are not in the view list', () => {
    const ghost = 'fc83990b-8fa8-4c11-9abc-1234567890ab'
    const layout = tabGroup(['v-model', ghost])
    const pruned = pruneMissingViewIds(layout, new Set(['v-model']))
    expect(pruned.removed).toEqual([ghost])
    expect(JSON.stringify(pruned.layout)).toContain('v-model')
    expect(JSON.stringify(pruned.layout)).not.toContain(ghost)
  })

  it('rebuilds when a Data model workspace has dangling panes and incomplete tables', () => {
    const ghostA = 'fc83990b-8fa8-4c11-9abc-1234567890ab'
    const ghostB = 'c7a89fa4-d2dd-4aaa-bbbb-cccccccccccc'
    const views = [
      { id: 'v-model', type: 'data_model', title: 'Structures', state: { mode: 'tree' } },
      { id: 'v-ot', type: 'object_types', title: 'Object types', state: {} },
    ]
    expect(hasFullModelTemplate(views)).toBe(false)
    const layout = {
      type: 'split' as const,
      dir: 'horizontal' as const,
      ratios: [0.5, 0.5],
      children: [tabGroup(['v-model', ghostA]), tabGroup([ghostB])],
    }
    let n = 0
    const patch = healDataModelWorkspace(
      { name: 'Data model 8', share_token: null },
      views,
      layout,
      { newId: () => `new-${++n}` },
    )
    expect(patch.changed).toBe(true)
    expect(patch.removed).toEqual(expect.arrayContaining([ghostA, ghostB]))
    expect((patch.create ?? []).map((view) => view.type)).toEqual(
      expect.arrayContaining(['link_types', 'value_lists', 'units', 'value_list_values']),
    )
    expect(JSON.stringify(patch.layout)).not.toContain(ghostA)
  })

  it('appends only the Model graph tab and keeps the existing layout', () => {
    const views = MODEL_WORKSPACE_VIEW_SPECS
      .filter((spec) => spec.type !== 'graph')
      .map((spec, index) => ({
        id: `v-${index}`,
        type: spec.type,
        title: spec.title,
        state: { ...spec.state },
      }))
    const layout = splitPair('horizontal', 0.3, tabGroup(['v-0', 'v-1'], 1), tabGroup(['v-6', 'v-7']))
    expect(hasFullModelTemplate(views)).toBe(false)

    let n = 0
    const patch = healDataModelWorkspace(
      { name: 'Data model', share_token: 'braian-model' },
      views,
      layout,
      { newId: () => `new-${++n}` },
    )

    expect(patch.changed).toBe(true)
    expect(patch.views).toEqual([])
    expect(patch.create).toEqual([{
      id: 'new-1',
      type: 'graph',
      title: 'Model graph',
      state: { source: 'data_model' },
      pane: 'main',
      position: views.length,
    }])
    expect(patch.removed).toEqual([])
    const next = leaves(patch.layout as Node)
    expect(next.map((leaf) => leaf.views)).toEqual([
      ['v-0', 'v-1'],
      ['v-6', 'v-7', 'new-1'],
    ])
    expect(next[0]?.active).toBe(1)
    expect(next[1]?.active).toBe(0)
  })

  it('does not duplicate the Model graph tab when heal runs again', () => {
    const base = MODEL_WORKSPACE_VIEW_SPECS
      .filter((spec) => spec.type !== 'graph')
      .map((spec, index) => ({
        id: `v-${index}`,
        type: spec.type,
        title: spec.title,
        state: { ...spec.state },
      }))
    const layout = tabGroup(base.map((view) => view.id))
    const first = healDataModelWorkspace(
      { name: 'Data model', share_token: 'braian-model' },
      base,
      layout,
      { newId: () => 'new-graph' },
    )
    const created = first.create?.[0]
    expect(created?.type).toBe('graph')

    const healed = [...base, created!]
    const second = healDataModelWorkspace(
      { name: 'Data model', share_token: 'braian-model' },
      healed,
      first.layout as Node,
      { newId: () => 'unused' },
    )

    expect(hasFullModelTemplate(healed)).toBe(true)
    expect(second.changed).toBe(false)
    expect(second.create ?? []).toEqual([])
    expect(second.layout).toBeUndefined()
    expect(leaves(first.layout as Node).flatMap((leaf) => leaf.views))
      .toEqual([...base.map((view) => view.id), 'new-graph'])
  })

  it('still rebuilds the template when more than the graph is missing', () => {
    const views = MODEL_WORKSPACE_VIEW_SPECS
      .filter((spec) => spec.type !== 'graph' && spec.type !== 'units')
      .map((spec, index) => ({
        id: `v-${index}`,
        type: spec.type,
        title: spec.title,
        state: { ...spec.state },
      }))
    let n = 0
    const patch = healDataModelWorkspace(
      { name: 'Data model', share_token: 'braian-model' },
      views,
      tabGroup(views.map((view) => view.id)),
      { newId: () => `new-${++n}` },
    )
    expect(patch.changed).toBe(true)
    expect((patch.create ?? []).map((view) => view.type)).toEqual(['units', 'graph'])
    expect(JSON.stringify(patch.layout)).toContain('new-1')
    expect(JSON.stringify(patch.layout)).toContain('new-2')
  })

  it('only prunes when the template is already complete', () => {
    const ghost = '03a1fbaf-aa57-43e7-aaaa-bbbbbbbbbbbb'
    const views = MODEL_WORKSPACE_VIEW_SPECS.map((spec, index) => ({
      id: `v-${index}`,
      type: spec.type,
      title: spec.title,
      state: { ...spec.state },
    }))
    expect(hasFullModelTemplate(views)).toBe(true)
    const layout = tabGroup([...views.map((view) => view.id), ghost])
    const patch = healDataModelWorkspace({ name: 'Data model', share_token: 'braian-model' }, views, layout)
    expect(patch.changed).toBe(true)
    expect(patch.create ?? []).toEqual([])
    expect(patch.removed).toEqual([ghost])
    expect(JSON.stringify(patch.layout)).not.toContain(ghost)
  })

  it('is a no-op for a healthy modern workspace', () => {
    const views = MODEL_WORKSPACE_VIEW_SPECS.map((spec, index) => ({
      id: `v-${index}`,
      type: spec.type,
      title: spec.title,
      state: { ...spec.state },
    }))
    const layout = tabGroup(views.map((view) => view.id))
    const patch = healDataModelWorkspace({ name: 'Data model', share_token: 'braian-model' }, views, layout)
    expect(patch.changed).toBe(false)
    expect(patch.layout).toBeUndefined()
    expect(patch.removed).toEqual([])
  })

  it('resets a catalogs workspace layout to the single catalogs view', () => {
    const catalogs = 'catalogs-view'
    const detail = 'product-detail'
    const views = [
      { id: catalogs, type: 'catalogs', title: 'Catalogs', state: {} },
      { id: detail, type: 'object_detail', title: 'Detail', state: {} },
    ]
    const layout = {
      type: 'split',
      dir: 'horizontal',
      ratios: [0.6, 0.4],
      children: [tabGroup([catalogs]), tabGroup([detail])],
    }
    const patch = healCatalogsWorkspace({ share_token: 'braian-catalogs' }, views, layout as never)
    expect(patch.changed).toBe(true)
    expect(JSON.stringify(patch.layout)).toContain(catalogs)
    expect(JSON.stringify(patch.layout)).not.toContain(detail)
  })

  it('layoutHasMissingViews detects dangling pane ids', () => {
    const ghost = '03a1fbaf-aa57-43e7-aaaa-bbbbbbbbbbbb'
    const views = [{ id: 'v-model', type: 'data_model', title: 'Structures', state: { mode: 'tree' } }]
    expect(layoutHasMissingViews(tabGroup(['v-model', ghost]), views)).toBe(true)
    expect(layoutHasMissingViews(tabGroup(['v-model']), views)).toBe(false)
  })

  it('healLayoutDocument dedupes agent tabs and prunes unknown view types', () => {
    const agentA = 'agent-a'
    const agentB = 'agent-b'
    const ghost = 'ghost-unknown'
    const views = [
      { id: agentA, type: 'agent', title: 'Agent', state: {} },
      { id: agentB, type: 'agent', title: 'Agent', state: {} },
      { id: ghost, type: 'not_a_real_view', title: 'Unavailable', state: {} },
    ]
    const layout = tabGroup([agentA, agentB, ghost])
    const healed = healLayoutDocument({ share_token: null }, views, { layout, focus: agentB })
    expect(healed.changed).toBe(true)
    expect(healed.removedViewIds).toEqual(expect.arrayContaining([agentA, ghost]))
    expect(layoutViews(healed.doc.layout)).toEqual([agentB])
  })

  it('layoutHealNeeded ignores extra agent rows when only one Agent tab is open', () => {
    const agents = ['a1', 'a2', 'a3', 'a4'].map((id) => ({
      id,
      type: 'agent' as const,
      title: 'Agent',
      state: { run_id: id },
    }))
    const table = { id: 'products', type: 'object_table' as const, title: 'Products', state: {} }
    const views = [...agents, table]
    const healed = healLayoutDocument({ share_token: null }, views, {
      layout: tabGroup(['products', ...agents.map((view) => view.id)]),
      focus: 'a2',
    })
    expect(duplicateAgentTabsOpenInLayout(views, healed.doc.layout)).toBe(false)
    expect(layoutHealNeeded({ share_token: null }, views, healed.doc.layout, healed.doc.focus)).toBe(false)
  })

  it('healLayoutDocument keeps the agent tab that is already in the layout when deduping', () => {
    const agents = ['a1', 'a2', 'a3', 'a4'].map((id) => ({
      id,
      type: 'agent' as const,
      title: 'Agent',
      state: { run_id: id },
    }))
    const orphan: SavedView = {
      id: 'orphan',
      type: 'agent',
      title: 'Agent',
      state: { run_id: 'orphan' },
    }
    const table = { id: 'products', type: 'object_table' as const, title: 'Products', state: {} }
    const views = [...agents, orphan, table]
    const healed = healLayoutDocument({ share_token: null }, views, {
      layout: tabGroup(['products', ...agents.map((view) => view.id)]),
      focus: 'a2',
    })
    expect(healed.views.filter((view) => view.type === 'agent').map((view) => view.id)).toEqual(['a2'])
    expect(layoutViews(healed.doc.layout).filter((id) => id === 'a2')).toEqual(['a2'])
    expect(layoutViews(healed.doc.layout).filter((id) => agents.some((row) => row.id === id))).toHaveLength(1)
  })

  it('layoutHealNeeded when a type workspace lost every agent view', () => {
    const table = { id: 'products', type: 'object_table' as const, title: 'Products', state: {} }
    const views = [table, { id: 'detail', type: 'object_detail' as const, title: 'Detail', state: {} }]
    expect(layoutHealNeeded({ share_token: 'braian-type-product' }, views, tabGroup(['products']))).toBe(true)
    expect(planTypeWorkspaceAgentView({ share_token: 'braian-model' }, views).create).toEqual([])
  })

  it('healLayoutDocument docks a restored agent on a type workspace missing every agent view', () => {
    const planned = planTypeWorkspaceAgentView({ share_token: 'braian-type-product' }, [
      { id: 'products', type: 'object_table', title: 'Products', state: {} },
      { id: 'detail', type: 'object_detail', title: 'Detail', state: {} },
    ], { newId: () => 'agent-restored' })
    const views = withPlannedAgentViews(
      [
        { id: 'products', type: 'object_table', title: 'Products', state: {} },
        { id: 'detail', type: 'object_detail', title: 'Detail', state: {} },
      ],
      planned.create,
    )
    const healed = healLayoutDocument(
      { share_token: 'braian-type-product' },
      views,
      {
        layout: splitPair('horizontal', 0.22, tabGroup(['tree']), tabGroup(['products', 'detail'])),
        focus: 'products',
      },
      {
        allowOrphanAgentDock: false,
        forceDockAgentViewIds: new Set(['agent-restored']),
      },
    )
    expect(healed.views.filter((view) => view.type === 'agent').map((view) => view.id)).toEqual(['agent-restored'])
    expect(layoutViews(healed.doc.layout).filter((id) => id === 'agent-restored')).toEqual(['agent-restored'])
  })

  it('healLayoutDocument docks a lone agent view when no Agent tab is open', () => {
    const agent = 'agent-only'
    const views = [
      { id: 'products', type: 'object_table' as const, title: 'Products', state: {} },
      { id: agent, type: 'agent' as const, title: 'Agent', state: {} },
    ]
    const healed = healLayoutDocument({ share_token: null }, views, {
      layout: tabGroup(['products']),
      focus: 'products',
    })
    expect(healed.views.some((view) => view.id === agent)).toBe(true)
    expect(layoutViews(healed.doc.layout).filter((id) => id === agent)).toEqual([agent])
  })

  it('healLayoutDocument keeps a closed second agent row when only one Agent tab is open', () => {
    const agentA = 'agent-a'
    const agentB = 'agent-b'
    const views = [
      { id: agentA, type: 'agent', title: 'Agent', state: { run_id: 'a' } },
      { id: agentB, type: 'agent', title: 'Agent', state: { run_id: 'b' } },
      { id: 'products', type: 'object_table', title: 'Products', state: {} },
    ]
    const layout = tabGroup(['products', agentA])
    const healed = healLayoutDocument({ share_token: null }, views, { layout, focus: agentA })
    expect(healed.removedViewIds).not.toContain(agentB)
    expect(healed.views.some((view) => view.id === agentB)).toBe(true)
  })
})
