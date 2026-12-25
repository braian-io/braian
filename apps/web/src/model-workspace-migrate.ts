import type { Json } from './api'
import { dedupeAgentViews, healAgentDockLayout, planTypeWorkspaceAgentView, type AgentDockHealOptions } from './agent-layout-migrate'
import { normalize, remove, splitPair, tabGroup, views as layoutViews, type Node } from './layout'
import type { SavedView, WorkspaceMigration } from './type-labels'

/** View specs for the Data model workspace, matching `templates.ts` id `model`. */
export const MODEL_WORKSPACE_VIEW_SPECS = [
  { type: 'data_model', title: 'Structures', state: { mode: 'tree' } }, // i18n-allow seeded view title
  { type: 'object_types', title: 'Object types', state: {} }, // i18n-allow seeded view title
  { type: 'link_types', title: 'Link types', state: {} }, // i18n-allow seeded view title
  { type: 'value_lists', title: 'Value lists', state: {} }, // i18n-allow seeded view title
  { type: 'value_list_values', title: 'List values', state: {} }, // i18n-allow seeded view title
  { type: 'units', title: 'Units', state: {} }, // i18n-allow seeded view title
  { type: 'data_model', title: 'Type attributes', state: { mode: 'classes' } }, // i18n-allow seeded view title
  { type: 'attribute_definitions', title: 'Attribute definitions', state: {} }, // i18n-allow seeded view title
  { type: 'graph', title: 'Model graph', state: { source: 'data_model' } }, // i18n-allow seeded view title
] as const

/** Built-in view types the shell can render. Anything else is an unknown placeholder. */
export const KNOWN_VIEW_TYPES = new Set([
  'structure_tree',
  'assortment_list',
  'object_table',
  'object_detail',
  'graph',
  'history',
  'class_attributes',
  'object_types',
  'link_types',
  'value_lists',
  'value_list_values',
  'units',
  'import_mappings',
  'data_model',
  'attribute_definitions',
  'proposal',
  'proposal_list',
  'agent',
  'agents',
  'batch_log',
  'job_history',
  'embed',
  'catalogs',
  'trash',
  'channels',
  'activity',
])

export function isKnownViewType(type: string) {
  return KNOWN_VIEW_TYPES.has(type)
}

export type LayoutDocument = { layout: Node; focus?: string | null }

/** Drop views the shell cannot render (stale types from older builds). */
export function dropUnknownViewTypes(views: SavedView[]): { views: SavedView[]; removed: string[] } {
  const removed: string[] = []
  const kept = views.filter((view) => {
    if (isKnownViewType(view.type)) return true
    removed.push(view.id)
    return false
  })
  return { views: kept, removed }
}

/** True when the dock still has more than one Agent tab open (stale duplicates on load). */
export function duplicateAgentTabsOpenInLayout(views: SavedView[], layout: Node | undefined): boolean {
  if (!layout) return false
  const agentIds = new Set(views.filter((view) => view.type === 'agent').map((view) => view.id))
  if (agentIds.size < 2) return false
  return viewsFromLayout(layout).filter((id) => agentIds.has(id)).length > 1
}

export function layoutHealNeeded(
  workspace: { share_token?: string | null; name?: string },
  views: SavedView[],
  layout: Node | undefined,
  focus?: string | null,
  agentHeal?: AgentDockHealOptions,
): boolean {
  const unknown = dropUnknownViewTypes(views)
  if (layoutHasMissingViews(layout, unknown.views)) return true
  if (unknown.removed.length > 0) return true
  if (planTypeWorkspaceAgentView(workspace, unknown.views).create.length > 0) return true
  if (duplicateAgentTabsOpenInLayout(unknown.views, layout)) return true
  if (healAgentDockLayout(layout, unknown.views, focus ?? undefined, agentHeal).changed) return true
  if (healCatalogsWorkspace(workspace, unknown.views, layout).changed) return true
  if (healDataModelWorkspace(workspace, unknown.views, layout).changed) return true
  return false
}

/**
 * Repair a personal or shared layout document: dedupe agent tabs, drop unknown
 * views, reset catalogs/data-model templates, and prune dangling pane ids.
 */
export function healLayoutDocument(
  workspace: { share_token?: string | null; name?: string },
  views: SavedView[],
  doc: LayoutDocument,
  options?: AgentDockHealOptions,
): { changed: boolean; doc: LayoutDocument; views: SavedView[]; removedViewIds: string[] } {
  const unknown = dropUnknownViewTypes(views)
  let nextViews = unknown.views
  const removed = new Set(unknown.removed)
  let layout = doc.layout
  if (duplicateAgentTabsOpenInLayout(nextViews, layout)) {
    const agentDedupe = dedupeAgentViews(nextViews, doc.focus ?? undefined, layout)
    if (agentDedupe.removed.length > 0) {
      nextViews = agentDedupe.views
      for (const id of agentDedupe.removed) removed.add(id)
    }
  }
  const agentHeal = healAgentDockLayout(layout, nextViews, doc.focus ?? undefined, options)
  if (agentHeal.changed && agentHeal.layout) layout = agentHeal.layout
  const catalogsHeal = healCatalogsWorkspace(workspace, nextViews, layout)
  if (catalogsHeal.changed && catalogsHeal.layout) layout = catalogsHeal.layout
  for (const id of catalogsHeal.removed) removed.add(id)
  const modelHeal = healDataModelWorkspace(workspace, nextViews, layout)
  if (modelHeal.changed && modelHeal.layout) layout = modelHeal.layout
  for (const id of modelHeal.removed) removed.add(id)
  const allowed = new Set(nextViews.map((view) => view.id))
  const pruned = pruneMissingViewIds(layout ?? tabGroup([]), allowed)
  layout = pruned.layout
  for (const id of pruned.removed) removed.add(id)
  const nextDoc = { ...doc, layout }
  const changed = JSON.stringify(normalize(layout)) !== JSON.stringify(normalize(doc.layout)) || removed.size > 0
  return { changed, doc: nextDoc, views: nextViews, removedViewIds: [...removed] }
}

export function modelWorkspaceLayout(ids: string[]): Node {
  return splitPair(
    'horizontal',
    0.28,
    tabGroup([ids[0] ?? '', ids[1] ?? '', ids[2] ?? '', ids[3] ?? '', ids[5] ?? ''].filter(Boolean)),
    splitPair(
      'horizontal',
      0.6,
      // Type attributes first so it stays the active center tab after a legacy reset
      // (same order as the seed: Attributes @0, Attribute definitions @1).
      tabGroup([ids[6] ?? '', ids[7] ?? ''].filter(Boolean)),
      tabGroup([ids[4] ?? '', ids[8] ?? ''].filter(Boolean)),
    ),
  )
}

function modeOf(view: SavedView) {
  return String(view.state?.mode ?? '').trim().toLowerCase()
}

function titleOf(view: SavedView) {
  return view.title.trim().toLowerCase()
}

/** Old Preview / card editor pane removed in #99. */
export function isLegacyPreviewView(view: SavedView) {
  if (view.type !== 'data_model') return false
  const mode = modeOf(view)
  return mode === 'card' || mode === 'editor' || titleOf(view) === 'preview'
}

function isTypeAttributesView(view: SavedView) {
  if (view.type !== 'data_model') return false
  const mode = modeOf(view)
  if (mode === 'classes' || mode === 'attributes') return true
  return titleOf(view) === 'attributes' || titleOf(view) === 'type attributes'
}

function isModelGraphView(view: SavedView) {
  return view.type === 'graph' && String(view.state?.source ?? '') === 'data_model'
}

export function needsLegacyModelMigration(
  workspace: { share_token?: string | null; name?: string },
  views: SavedView[],
): boolean {
  if (!views.some((view) => view.type === 'data_model')) return false
  if (views.some((view) => view.type === 'object_types')) return false
  if (workspace.share_token === 'braian-model') return true
  if (views.some(isLegacyPreviewView)) return true
  if (views.some((view) => view.type === 'data_model' && titleOf(view) === 'model')) return true
  return false
}

/** Data model workspaces: seeded share token, name, or model table / tree panes. */
export function isDataModelWorkspace(
  workspace: { share_token?: string | null; name?: string },
  views: SavedView[],
): boolean {
  if (workspace.share_token === 'braian-model') return true
  if (/^data model\b/i.test(String(workspace.name ?? '').trim())) return true
  if (views.some((view) => view.type === 'data_model')) return true
  return views.some((view) =>
    view.type === 'object_types'
    || view.type === 'link_types'
    || view.type === 'value_lists'
    || view.type === 'units'
    || view.type === 'attribute_definitions',
  )
}

export function hasFullModelTemplate(views: SavedView[]): boolean {
  for (const spec of MODEL_WORKSPACE_VIEW_SPECS) {
    if (spec.type === 'data_model' && spec.state.mode === 'tree') {
      const ok = views.some(
        (view) =>
          view.type === 'data_model'
          && !isLegacyPreviewView(view)
          && !isTypeAttributesView(view)
          && (modeOf(view) === 'tree' || titleOf(view) === 'structures' || titleOf(view) === 'model' || modeOf(view) === ''),
      )
      if (!ok) return false
      continue
    }
    if (spec.type === 'data_model' && spec.state.mode === 'classes') {
      if (!views.some(isTypeAttributesView)) return false
      continue
    }
    if (spec.type === 'graph') {
      if (!views.some(isModelGraphView)) return false
      continue
    }
    if (!views.some((view) => view.type === spec.type)) return false
  }
  return true
}

/** True when every standard model view exists except the Model graph. */
function onlyModelGraphMissing(views: SavedView[]) {
  if (views.some(isModelGraphView)) return false
  const probe: SavedView = {
    id: '__data_model_graph_probe__',
    type: 'graph',
    title: 'Model graph', // i18n-allow seeded view title
    state: { source: 'data_model' },
  }
  return hasFullModelTemplate([...views, probe])
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True when a tab label would paint as a raw id. */
export function looksLikeRawViewId(title: string) {
  return UUID_RE.test(title.trim())
}

export function pruneMissingViewIds(layout: Node, existingIds: Set<string>): { layout: Node; removed: string[] } {
  const open = viewsFromLayout(layout)
  const removed = open.filter((id) => !existingIds.has(id))
  let next = layout
  for (const id of removed) next = remove(next, id)
  return { layout: next, removed }
}

/** True when the dock would paint Unavailable / empty panes for missing view ids. */
export function layoutHasMissingViews(layout: Node | undefined, views: SavedView[]): boolean {
  if (!layout) return false
  const existingIds = new Set(views.map((view) => view.id))
  return viewsFromLayout(layout).some((id) => Boolean(id) && !existingIds.has(id))
}

function viewsFromLayout(layout: Node): string[] {
  return layoutViews(layout)
}

/** Add a tab to the last pane without touching the rest of the user's layout. */
function appendTab(layout: Node, view: string): Node {
  if (layout.type === 'tabs') return { ...layout, views: [...layout.views, view] }
  if (layout.children.length === 0) return tabGroup([view])
  const last = layout.children.length - 1
  return {
    ...layout,
    children: layout.children.map((child, index) => (index === last ? appendTab(child, view) : child)),
  }
}

type ModelMigration = Pick<WorkspaceMigration, 'changed' | 'views' | 'create'> & { layout?: Node }

/**
 * Reset / rebuild onto the current standard Data model template.
 * Remaps existing panes onto template slots and creates any missing tables.
 */
export function buildModelTemplateMigration(
  views: SavedView[],
  options?: { newId?: () => string },
): ModelMigration {
  const newId = options?.newId ?? (() => crypto.randomUUID())
  const updates: WorkspaceMigration['views'] = []
  const create: NonNullable<WorkspaceMigration['create']> = []
  const used = new Set<string>()
  const orderedIds: string[] = []

  const take = (predicate: (view: SavedView) => boolean) => {
    const found = views.find((view) => !used.has(view.id) && predicate(view))
    if (found) used.add(found.id)
    return found
  }

  const structures =
    take((view) => view.type === 'data_model' && titleOf(view) === 'structures')
    ?? take((view) => view.type === 'data_model' && titleOf(view) === 'model')
    ?? take((view) => view.type === 'data_model' && modeOf(view) === 'tree')
    ?? take((view) => view.type === 'data_model' && !isLegacyPreviewView(view) && !isTypeAttributesView(view))
  const classes = take(isTypeAttributesView)
  const attributeDefinitions = take((view) => view.type === 'attribute_definitions')
  let convertible = take(isLegacyPreviewView)

  const assign = (spec: (typeof MODEL_WORKSPACE_VIEW_SPECS)[number], previous: SavedView | undefined) => {
    if (!previous) {
      const id = newId()
      orderedIds.push(id)
      create.push({
        id,
        type: spec.type,
        title: spec.title,
        state: { ...spec.state },
        pane: 'main',
        position: orderedIds.length - 1,
      })
      return
    }
    orderedIds.push(previous.id)
    const state: Json = { ...(spec.type === previous.type ? previous.state ?? {} : {}), ...spec.state }
    const typeChanged = previous.type !== spec.type
    const titleChanged = previous.title !== spec.title
    const stateChanged = JSON.stringify(previous.state ?? {}) !== JSON.stringify(state)
    if (typeChanged || titleChanged || stateChanged) {
      updates.push({
        id: previous.id,
        title: spec.title,
        state,
        ...(typeChanged ? { type: spec.type } : {}),
      })
    }
  }

  for (const spec of MODEL_WORKSPACE_VIEW_SPECS) {
    if (spec.type === 'data_model' && spec.state.mode === 'tree') {
      assign(spec, structures)
      continue
    }
    if (spec.type === 'data_model' && spec.state.mode === 'classes') {
      assign(spec, classes)
      continue
    }
    if (spec.type === 'attribute_definitions') {
      assign(spec, attributeDefinitions)
      continue
    }
    const existing = take((view) => view.type === spec.type)
    if (existing) {
      assign(spec, existing)
      continue
    }
    if (convertible) {
      const previous = convertible
      convertible = undefined
      assign(spec, previous)
      continue
    }
    assign(spec, undefined)
  }

  return {
    changed: true,
    views: updates,
    create,
    layout: modelWorkspaceLayout(orderedIds),
  }
}

/**
 * Reset a pre-#99 Data model workspace onto the current standard template.
 * Idempotent once `object_types` exists (unless healDataModelWorkspace takes over).
 */
export function migrateLegacyModelViews(
  workspace: { share_token?: string | null; name?: string },
  views: SavedView[],
  options?: { newId?: () => string },
): ModelMigration {
  if (!needsLegacyModelMigration(workspace, views)) {
    return { changed: false, views: [], create: [], layout: undefined }
  }
  return buildModelTemplateMigration(views, options)
}

export type HealResult = ModelMigration & { removed: string[] }

/**
 * Drop layout entries that point at missing views. If this is a Data model
 * workspace that still lacks the standard tables, rebuild the template.
 * Idempotent when the layout is already clean and the template is complete.
 */
export function healDataModelWorkspace(
  workspace: { share_token?: string | null; name?: string },
  views: SavedView[],
  layout: Node | undefined,
  options?: { newId?: () => string },
): HealResult {
  const existingIds = new Set(views.map((view) => view.id))
  const baseLayout = layout ?? tabGroup([])
  const pruned = pruneMissingViewIds(baseLayout, existingIds)
  const incomplete = isDataModelWorkspace(workspace, views) && !hasFullModelTemplate(views)
  const onlyGraphMissing = incomplete && onlyModelGraphMissing(views)

  if (needsLegacyModelMigration(workspace, views) || (incomplete && !onlyGraphMissing)) {
    const rebuilt = buildModelTemplateMigration(views, options)
    return { ...rebuilt, removed: pruned.removed }
  }

  if (onlyGraphMissing) {
    const newId = options?.newId ?? (() => crypto.randomUUID())
    const id = newId()
    return {
      changed: true,
      views: [],
      create: [{
        id,
        type: 'graph',
        title: 'Model graph', // i18n-allow seeded view title
        state: { source: 'data_model' },
        pane: 'main',
        position: views.length,
      }],
      layout: appendTab(pruned.layout, id),
      removed: pruned.removed,
    }
  }

  if (pruned.removed.length === 0) {
    return { changed: false, views: [], create: [], layout: undefined, removed: [] }
  }

  return {
    changed: true,
    views: [],
    create: [],
    layout: pruned.layout,
    removed: pruned.removed,
  }
}

export function isCatalogsWorkspace(workspace: { share_token?: string | null }) {
  return workspace.share_token === 'braian-catalogs'
}

/** Catalogs is a single catalogs view; drop product detail/table panes from saved layouts. */
export function healCatalogsWorkspace(
  workspace: { share_token?: string | null },
  views: SavedView[],
  layout: Node | undefined,
): HealResult {
  if (!isCatalogsWorkspace(workspace)) {
    return { changed: false, views: [], create: [], layout: undefined, removed: [] }
  }
  const catalogsIds = views.filter((view) => view.type === 'catalogs').map((view) => view.id)
  if (catalogsIds.length === 0) {
    return { changed: false, views: [], create: [], layout: undefined, removed: [] }
  }
  const allowed = new Set(catalogsIds)
  const baseLayout = layout ?? tabGroup([])
  const pruned = pruneMissingViewIds(baseLayout, allowed)
  const canonical = tabGroup([catalogsIds[0]])
  const resetLayout = pruned.removed.length > 0
    || JSON.stringify(normalize(pruned.layout)) !== JSON.stringify(normalize(canonical))
  if (!resetLayout) {
    return { changed: false, views: [], create: [], layout: undefined, removed: [] }
  }
  return {
    changed: true,
    views: [],
    create: [],
    layout: canonical,
    removed: pruned.removed,
  }
}
