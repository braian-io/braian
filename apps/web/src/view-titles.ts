import type { Json } from './api'
import { copy, getUiLocale } from './i18n'
import { viewDisplayTitle } from './demo-labels'
import { isGenericObjectTitle, type TypeName } from './type-labels'

function copyLabel(key: keyof typeof copy): string {
  const value = copy[key]
  return typeof value === 'string' ? value : String(value)
}

function boundType(view: { state?: Json }, types: TypeName[]) {
  const id = String(view.state?.object_type ?? '')
  const key = String(view.state?.type_key ?? '')
  if (!id && !key) return undefined
  return types.find((item) => (id && item.id === id) || (key && (item.key === key || item.id === key)))
}

/** Canonical English seeded view titles → i18n keys. */
const SEEDED_TITLE: Record<string, keyof typeof copy> = {
  Catalogs: 'catalogs',
  'Batch log': 'batches',
  Detail: 'detail',
  Graph: 'graph',
  History: 'history',
  Jobs: 'jobs',
  Proposal: 'proposals',
  Proposals: 'proposals',
  Selections: 'assortments',
  'Group attributes': 'classAttributes',
  'Import mappings': 'importMappings',
  Trash: 'trash',
  Channels: 'channels',
  Activity: 'myActivity',
  'Data model': 'dataModel',
  Agent: 'agent',
  Structure: 'structure',
  Structures: 'structures',
  'Type attributes': 'typeAttributes',
  Review: 'reviewWorkspace',
  'Object types': 'objectTypes',
  'Link types': 'linkTypes',
  'Value lists': 'valueLists',
  'List values': 'valueListValues',
  'Attribute definitions': 'attributeDefinitions',
  'Model graph': 'modelGraph',
  Units: 'units',
  Products: 'demoCatalogProductPlural',
  Articles: 'demoCatalogArticlePlural',
  Suppliers: 'demoCatalogSupplierPlural',
}

const VIEW_TYPE_TITLE: Record<string, keyof typeof copy> = {
  agent: 'agent',
  agents: 'agents',
  assortment_list: 'assortments',
  attribute_definitions: 'attributeDefinitions',
  batch_log: 'batches',
  catalogs: 'catalogs',
  class_attributes: 'classAttributes',
  data_model: 'dataModel',
  graph: 'graph',
  history: 'history',
  import_mappings: 'importMappings',
  job_history: 'jobs',
  link_types: 'linkTypes',
  object_detail: 'detail',
  object_types: 'objectTypes',
  units: 'unitFamilies',
  proposal: 'proposals',
  proposal_list: 'proposals',
  structure_tree: 'structure',
  trash: 'trash',
  channels: 'channels',
  activity: 'myActivity',
  value_lists: 'valueLists',
  value_list_values: 'valueListValues',
}

/** Pane tab and palette label for a view, in the active UI locale. */
export function localizedViewTitle(
  view: { type: string; title: string; state?: Json },
  types: TypeName[],
  openTypeKey?: string | null,
) {
  if (view.type === 'object_table') {
    const seededTable = SEEDED_TITLE[view.title.trim()]
    if (seededTable) return copyLabel(seededTable)
    const bound = boundType(view, types)
    if (bound) return bound.plural
    if (view.title.trim() && !isGenericObjectTitle(view.title)) return viewDisplayTitle(view.title)
    if (types[0]) return types[0].plural
  }
  if (view.type === 'object_detail') {
    const open = openTypeKey ? types.find((item) => item.key === openTypeKey) : undefined
    if (open) return open.singular
    if (types.length === 1 && types[0]) return types[0].singular
    return copyLabel('detail')
  }
  if (view.type === 'structure_tree') {
    const seededTree = SEEDED_TITLE[view.title.trim()]
    if (seededTree) return copyLabel(seededTree)
    if (view.title.trim()) return viewDisplayTitle(view.title)
    return copyLabel('structure')
  }
  const seeded = SEEDED_TITLE[view.title.trim()]
  if (seeded) return copyLabel(seeded)
  const byType = VIEW_TYPE_TITLE[view.type]
  if (byType) return copyLabel(byType)
  return viewDisplayTitle(view.title)
}

/** Same as {@link localizedViewTitle} but only has the stored English title string. */
export function localizedStoredViewTitle(title: string, viewType?: string) {
  const seeded = SEEDED_TITLE[title.trim()]
  if (seeded) return copyLabel(seeded)
  if (viewType) {
    const byType = VIEW_TYPE_TITLE[viewType]
    if (byType) return copyLabel(byType)
  }
  return viewDisplayTitle(title)
}

export function uiTypeLanguage() {
  return getUiLocale() === 'sv' ? 'sv' : 'en'
}