import type { Json } from './api'
import { viewDisplayTitle } from './demo-labels'
import { copy, getUiLocale } from './i18n'
import { uniqueNonEmpty } from './lib/unique'
import { localizedViewTitle } from './view-titles'
import type { PaletteItem } from './palette-model'

export type TypeName = {
  id: string
  key: string
  singular: string
  plural: string
  /** `link` types are not records and do not get a workspace. */
  kind?: string
  /** Missing means any tree. An empty list means the type has no tree. */
  structures?: string[]
  /** Label of the only allowed tree, when there is exactly one. */
  structureLabel?: string
  /** For `link` types, the source entity a table should list instead. */
  linkFrom?: { id: string; key: string }
}

export type SavedView = {
  id: string
  type: string
  title: string
  state?: Json
  workspace_id?: string
  owner_id?: string
  owner_name?: string
  visibility?: string
  shared?: boolean
  can_edit?: boolean
  share_token?: string | null
}

export type WorkspaceMigration = {
  changed: boolean
  name?: string
  /** Existing views to PATCH (title/state, and optionally type when converting a legacy pane). */
  views: Array<{ id: string; title: string; state: Json; type?: string }>
  /** New views to create (Data model standard tables). */
  create?: Array<{ id: string; type: string; title: string; state: Json; pane?: string; position?: number }>
  /** Replacement workspace layout when the view set changed. */
  layout?: unknown
}

const GENERIC_TITLES = new Set(['objects'])

/** Demo catalog keys: Swedish UI labels while seed definitions stay en-only. */
const DEMO_CATALOG_TYPE_SV: Record<string, { singular: keyof typeof copy; plural: keyof typeof copy }> = {
  product: { singular: 'demoCatalogProductSingular', plural: 'demoCatalogProductPlural' },
  article: { singular: 'demoCatalogArticleSingular', plural: 'demoCatalogArticlePlural' },
  supplier: { singular: 'demoCatalogSupplierSingular', plural: 'demoCatalogSupplierPlural' },
}

function demoCatalogTypeLabel(key: string, language: string) {
  if (language !== 'sv') return undefined
  const entry = DEMO_CATALOG_TYPE_SV[key]
  if (!entry) return undefined
  const singular = copy[entry.singular]
  const plural = copy[entry.plural]
  if (typeof singular !== 'string' || typeof plural !== 'string') return undefined
  return { singular, plural }
}

/** English-style plural used when a type has no plural label. */
export function defaultPlural(singular: string) {
  const word = singular.trim()
  if (!word) return copy.objects
  const lower = word.toLowerCase()
  if (lower.endsWith('ch') || lower.endsWith('sh') || lower.endsWith('s') || lower.endsWith('x') || lower.endsWith('z')) {
    return `${word}es`
  }
  if (word.length > 1 && /[yY]$/.test(word) && !/[aeiou]/i.test(word.charAt(word.length - 2))) {
    return `${word.slice(0, -1)}ies`
  }
  return `${word}s`
}

/** Vowel-letter rule, same as the data model's inline helper. */
export function indefiniteArticle(word: string): 'a' | 'an' {
  return /^[aeiou]/i.test(word.trim()) ? 'an' : 'a'
}

/** `an article` / `a product`; the word is lowercased. */
export function withIndefinite(word: string): string {
  const lower = word.trim().toLowerCase()
  return `${indefiniteArticle(lower)} ${lower}`
}

function labelMap(map: unknown) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return undefined
  return map as Record<string, unknown>
}

function exactLabel(map: unknown, language: string) {
  const value = labelMap(map)?.[language]
  return typeof value === 'string' && value.trim() ? value : ''
}

function stored(map: unknown, language: string) {
  const exact = exactLabel(map, language)
  if (exact) return exact
  if (language !== 'en') {
    const english = exactLabel(map, 'en')
    if (english) return english
  }
  for (const value of Object.values(labelMap(map) ?? {})) {
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

function pluralStored(map: unknown, language: string) {
  const exact = exactLabel(map, language)
  if (exact) return exact
  return language === 'en' ? '' : exactLabel(map, 'en')
}

function linkEndLabel(link: Json | undefined, side: 'from_label' | 'to_label', language: string) {
  if (!link || typeof link !== 'object') return ''
  const label = (link as { from_label?: Json; to_label?: Json })[side]
  if (!label || typeof label !== 'object') return ''
  const text = stored((label as { labels?: unknown }).labels, language)
  if (text) return text
  return String((label as { key?: unknown }).key ?? '')
}

/** Distinct display name for a link type: `from–to`, never the entity plural. */
function linkTypeLabel(item: Json, language: string) {
  const link = item.link as Json | undefined
  if (!link || typeof link !== 'object') return ''
  const from = linkEndLabel(link, 'from_label', language)
  const to = linkEndLabel(link, 'to_label', language)
  if (!from || !to) return ''
  return `${from}–${to}`
}

/** Source entity (`from_types[0]`) a table bound to a link type should list. */
function linkSource(item: Json, defs: Json | undefined) {
  const link = item.link as Json | undefined
  if (!link || typeof link !== 'object') return undefined
  const fromTypes = (link as { from_types?: unknown }).from_types
  const first = Array.isArray(fromTypes) ? String(fromTypes[0] ?? '') : ''
  if (!first) return undefined
  const source = ((defs?.types as Json[]) ?? []).find((row) => String(row.id ?? '') === first)
  return { id: first, key: String(source?.key ?? '') }
}

export function typeNames(defs: Json | undefined, language = 'en'): TypeName[] {
  return ((defs?.types as Json[]) ?? []).map((item) => {
    const key = String(item.key ?? '')
    let singular = stored(item.singular, language) || stored(item.labels, language) || key
    let plural = pluralStored(item.plural, language) || defaultPlural(singular)
    const structures = Array.isArray(item.structures)
      ? item.structures.map((id) => String(id))
      : undefined
    let structureLabel: string | undefined
    if (structures?.length === 1) {
      const token = structures[0]
      const structure = ((defs?.structures as Json[]) ?? []).find(
        (row) => String(row.id ?? '') === token || String(row.key ?? '') === token,
      )
      structureLabel = stored(structure?.labels, language) || String(structure?.key ?? '') || undefined
    }
    const kind = item.kind === 'link' ? 'link' : 'entity'
    let linkFrom: { id: string; key: string } | undefined
    if (kind === 'link') {
      const label = linkTypeLabel(item, language)
      if (label) {
        singular = label
        plural = label
      }
      linkFrom = linkSource(item, defs)
    }
    if (
      language === 'sv'
      && !exactLabel(item.singular, 'sv')
      && !exactLabel(item.plural, 'sv')
      && !exactLabel(item.labels, 'sv')
    ) {
      const demoLabel = demoCatalogTypeLabel(key, language)
      if (demoLabel) {
        singular = demoLabel.singular
        plural = demoLabel.plural
      }
    }
    return { id: String(item.id ?? ''), key, singular, plural, kind, structures, structureLabel, linkFrom }
  })
}

export function singularOf(defs: Json | undefined, key: string, language = 'en') {
  return typeNames(defs, language).find((item) => item.key === key || item.id === key)?.singular ?? ''
}

export function pluralOf(defs: Json | undefined, key: string, language = 'en') {
  return typeNames(defs, language).find((item) => item.key === key)?.plural ?? ''
}

/**
 * Type names from several catalogs.
 *
 * The workspace catalog is listed first and wins when an id is repeated.
 * A view can name a type that only exists in another catalog's definitions.
 */
export function typeNamesFromSets(sets: Array<Json | undefined>, language = 'en'): TypeName[] {
  const seen = new Set<string>()
  const names: TypeName[] = []
  for (const defs of sets) {
    for (const item of typeNames(defs, language)) {
      const id = item.id || item.key
      if (!id || seen.has(id)) continue
      seen.add(id)
      names.push(item)
    }
  }
  return names
}

export function typeOfView(view: { state?: Json }, types: TypeName[]) {
  const id = String(view.state?.object_type ?? '')
  const key = String(view.state?.type_key ?? '')
  if (!id && !key) return undefined
  return types.find((item) => (id && item.id === id) || (key && (item.key === key || item.id === key)))
}

export function isGenericObjectTitle(title: string) {
  return GENERIC_TITLES.has(title.trim().toLowerCase())
}

export function migrateSavedWorkspace(
  _workspace: { name: string; share_token?: string | null },
  views: SavedView[],
  types: TypeName[],
): WorkspaceMigration {
  const primary = types[0]
  const nextViews: WorkspaceMigration['views'] = []
  let changed = false
  for (const view of views) {
    if (view.type !== 'object_table') continue
    const bound = typeOfView(view, types)
    if (bound?.kind === 'link' && bound.linkFrom) {
      const state = { ...(view.state ?? {}), object_type: bound.linkFrom.id, type_key: bound.linkFrom.key }
      const already =
        String(view.state?.object_type ?? '') === bound.linkFrom.id
        && String(view.state?.type_key ?? '') === bound.linkFrom.key
      if (!already) {
        changed = true
        nextViews.push({ id: view.id, title: view.title, state })
      }
      continue
    }
    if (!primary || !isGenericObjectTitle(view.title)) continue
    const state = { ...(view.state ?? {}), object_type: primary.id, type_key: primary.key }
    const already =
      view.title === primary.plural
      && String(view.state?.object_type ?? '') === primary.id
      && String(view.state?.type_key ?? '') === primary.key
    if (already) continue
    changed = true
    nextViews.push({ id: view.id, title: primary.plural, state })
  }
  return { changed, name: undefined, views: nextViews }
}

export function displayViewTitle(
  view: { type: string; title: string; state?: Json },
  types: TypeName[],
  openTypeKey?: string | null,
) {
  return localizedViewTitle(view, types, openTypeKey)
}

export function typeViewPaletteItems(types: TypeName[]): PaletteItem[] {
  return types
    .filter((type) => type.id && type.kind !== 'link')
    .map((type) => ({
      id: `type-view:${type.id}`,
      group: 'views' as const,
      title: copy.typeViewTitle.replace('{name}', type.plural),
      subtitle: copy.subtitleOpenView,
      keywords: [type.key, type.singular, type.plural],
    }))
}

export function searchGroupTitle(typeKeys: string[], types: TypeName[]) {
  const unique = uniqueNonEmpty(typeKeys)
  if (unique.length === 1) {
    const type = types.find((item) => item.key === unique[0])
    if (type) return type.plural
  }
  if (types.length === 1 && types[0]) return types[0].plural
  return copy.objects
}

function typeNoun(singular: string) {
  const word = `${singular.charAt(0).toLowerCase()}${singular.slice(1)}`
  if (getUiLocale() === 'sv') return word
  return withIndefinite(singular)
}

export function commandPlaceholder(types: TypeName[]) {
  if (types.length === 1 && types[0]) return copy.searchOneType.replace('{name}', types[0].plural.toLowerCase())
  return copy.commandPlaceholder
}

function namedType(types: TypeName[], listTypeKey?: string | null) {
  if (listTypeKey) {
    const found = types.find((item) => item.key === listTypeKey)
    if (found) return found
  }
  if (types.length === 1) return types[0]
  return undefined
}

export function emptyDetail(types: TypeName[], listTypeKey?: string | null) {
  const type = namedType(types, listTypeKey)
  if (type) return copy.selectTypeDetails.replace('{name}', typeNoun(type.singular))
  return copy.detailEmpty
}

export function emptyGraph(types: TypeName[], listTypeKey?: string | null) {
  const type = namedType(types, listTypeKey)
  if (type) return copy.selectTypeGraph.replace('{name}', typeNoun(type.singular))
  return copy.graphEmpty
}

export function newObjectLabel(singular?: string) {
  return singular ? copy.newNamed.replace('{name}', singular) : copy.newObject
}

/** Dialog title in sentence case: "New product", not "New Product". */
export function newObjectTitle(singular?: string) {
  if (!singular) return copy.newObject
  return copy.newNamed.replace('{name}', `${singular.charAt(0).toLowerCase()}${singular.slice(1)}`)
}

export function openObjectLabel(singular?: string) {
  return singular ? copy.openNamed.replace('{name}', singular) : copy.openObject
}

export function affectedLabel(typeKeys: string[], types: TypeName[]) {
  const unique = uniqueNonEmpty(typeKeys)
  if (unique.length === 1) {
    const type = types.find((item) => item.key === unique[0])
    if (type) return copy.affectedNamed.replace('{name}', type.plural)
  }
  return copy.affected
}

export function historyVerb(op: string, singular?: string) {
  const name = singular?.trim() || copy.liveObject
  if (op === 'create') return copy.historyCreated.replace('{name}', name)
  if (op === 'update') return copy.historyUpdated.replace('{name}', name)
  if (op === 'delete' || op === 'remove') return copy.historyRemoved.replace('{name}', name)
  return op
}
