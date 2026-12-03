/**
 * Column ids for the real Fields › picker.
 * Path text matches the API (`articles>net_weight`, `description@sv`, `allergens.code`).
 * Cardinality / Specific / display-unit live in qualifiers and are encoded after `#`.
 */
import {
  EMPTY_CELL,
  formatColumnTitle,
  summarizeList,
  type AppliedQualifier,
  type FieldDef,
} from './qualifiers'
import { fieldCatalogForType, type DefsJson } from './catalog'

export type ViewColumn = {
  /** Stable prefs/UI id: path + encoded qualifiers. */
  id: string
  /** Attribute path text accepted by parse_path_text (no cardinality/unit-display). */
  path: string
  fieldPath: string[]
  pathNames: string[]
  qualifiers: AppliedQualifier[]
  leaf: FieldDef
  viaManyLink: boolean
}

export function encodeQualifiers(qualifiers: AppliedQualifier[]): string {
  return qualifiers
    .map((item) => {
      let token = `${item.kind}:${item.optionId}`
      if (item.value) {
        token += `=${item.value}`
        // Persist Specific display label (key/name) so titles survive reload from prefs ids.
        if (
          item.label &&
          item.label !== item.optionId &&
          item.label !== item.value &&
          !item.value.includes('~')
        ) {
          token += `~${encodeURIComponent(item.label)}`
        }
      }
      return token
    })
    .join('|')
}

export function columnIdOf(path: string, qualifiers: AppliedQualifier[]): string {
  const q = encodeQualifiers(qualifiers)
  return q ? `${path}#${q}` : path
}

export function parseColumnId(id: string): { path: string; qualifiers: AppliedQualifier[] } {
  const hash = id.indexOf('#')
  if (hash < 0) return { path: id, qualifiers: [] }
  const path = id.slice(0, hash)
  const raw = id.slice(hash + 1)
  const qualifiers: AppliedQualifier[] = []
  if (!raw) return { path, qualifiers }
  for (const part of raw.split('|')) {
    if (!part) continue
    const [head, value] = part.split('=')
    const [kind, optionId] = (head ?? '').split(':')
    if (!kind || !optionId) continue
    let peerValue = value || undefined
    let label = optionId
    if (peerValue && peerValue.includes('~')) {
      const tilde = peerValue.indexOf('~')
      const rawLabel = peerValue.slice(tilde + 1)
      peerValue = peerValue.slice(0, tilde) || undefined
      try {
        label = decodeURIComponent(rawLabel) || optionId
      } catch {
        label = rawLabel || optionId
      }
    }
    qualifiers.push({
      kind: kind as AppliedQualifier['kind'],
      optionId,
      label,
      value: peerValue,
    })
  }
  return { path, qualifiers }
}

/** Build API path text from field path + leaf qualifiers (language/part). Cardinality stays out. */
export function pathTextFrom(fieldPath: string[], leaf: FieldDef, qualifiers: AppliedQualifier[]): string {
  const via = fieldPath.length > 1 ? fieldPath.slice(0, -1).join('>') : ''
  const leafId = fieldPath[fieldPath.length - 1] ?? leaf.id
  let body = leafId
  const lang = qualifiers.find((q) => q.kind === 'language')
  const valueList = qualifiers.find((q) => q.kind === 'value_list')
  const range = qualifiers.find((q) => q.kind === 'range')
  // Unit display conversion stays on Whole path + unit qualifier (not `.unit` part).
  if (valueList?.optionId === 'code') body = `${leafId}.code`
  else if (valueList?.optionId === 'label') body = `${leafId}.label`
  else if (range?.optionId === 'min') body = `${leafId}.min`
  else if (range?.optionId === 'max') body = `${leafId}.max`
  if (lang) body = `${body}@${lang.optionId}`
  return via ? `${via}>${body}` : body
}

/**
 * Field ids for a stored path text. Keeps a part leaf such as `fat_content.unit`
 * when the catalog has it, and otherwise strips the part the way qualifier paths
 * (`allergens.code`, `size.min`, `name@en`) are rebuilt.
 */
export function fieldPathForPath(path: string, fields: FieldDef[]): string[] {
  const parts = path.split('>')
  const rawLeaf = (parts[parts.length - 1] ?? path).split('@')[0] ?? path
  const via = parts.slice(0, -1)
  const withPart = [...via, rawLeaf]
  if (makeViewColumn(withPart, [], fields)) return withPart
  return [...via, rawLeaf.split('.')[0] ?? rawLeaf]
}

export function makeViewColumn(
  fieldPath: string[],
  qualifiers: AppliedQualifier[],
  fields: FieldDef[],
): ViewColumn | null {
  let current = fields
  let viaManyLink = false
  const pathNames: string[] = []
  let leaf: FieldDef | undefined
  for (let i = 0; i < fieldPath.length; i += 1) {
    const id = fieldPath[i]!
    const field = current.find((item) => item.id === id)
    if (!field) return null
    pathNames.push(field.name)
    leaf = field
    if (field.shape === 'link' && field.link) {
      if (field.link.many) viaManyLink = true
      current = field.link.peerFields
    } else if (i < fieldPath.length - 1) {
      return null
    }
  }
  if (!leaf || leaf.shape === 'link') return null
  const path = pathTextFrom(fieldPath, leaf, qualifiers)
  const displayQualifiers = qualifiers.filter((q) => {
    // Language / value_list / range are already in path text for API; keep them for titles.
    return true
  })
  const id = columnIdOf(path, displayQualifiers.filter((q) => q.kind === 'cardinality' || q.kind === 'unit' || Boolean(q.value)))
  // Prefer richer id that includes all qualifiers for stable UI matching
  const fullId = columnIdOf(path, displayQualifiers)
  return {
    id: fullId,
    path,
    fieldPath,
    pathNames,
    qualifiers: displayQualifiers,
    leaf,
    viaManyLink,
  }
}

export function columnTitle(col: ViewColumn): string {
  return formatColumnTitle(col.pathNames, col.qualifiers)
}

export function withReplacedQualifier(column: ViewColumn, next: AppliedQualifier, fields: FieldDef[]): ViewColumn {
  const others = column.qualifiers.filter((item) => item.kind !== next.kind)
  const qualifiers = [...others, next]
  qualifiers.sort((a, b) => {
    const order = (k: AppliedQualifier['kind']) =>
      k === 'cardinality' ? 0 : k === 'language' || k === 'unit' || k === 'value_list' || k === 'range' ? 1 : 2
    return order(a.kind) - order(b.kind)
  })
  return makeViewColumn(column.fieldPath, qualifiers, fields) ?? { ...column, qualifiers, id: columnIdOf(column.path, qualifiers) }
}

function showsByDefault(defs: DefsJson, key: string): boolean {
  const attributes = (defs.attributes as DefsJson[] | undefined) ?? []
  const attribute = attributes.find((item) => String(item.key) === key || String(item.id) === key)
  return attribute?.show_by_default !== false
}

/** Default visible columns per object type (identifier, name, a few key attributes). */
export function defaultColumnIdsForType(typeKey: string, defs?: DefsJson): string[] {
  const base = ['number', 'name']
  if (!defs) {
    if (typeKey === 'product') return [...base, 'status']
    if (typeKey === 'article') return [...base, 'gtin', 'status']
    if (typeKey === 'supplier') return [...base, 'status']
    return base
  }
  const catalog = fieldCatalogForType(defs, typeKey)
  const ids = [...base]
  const prefer =
    typeKey === 'product'
      ? ['status', 'brand']
      : typeKey === 'article'
        ? ['gtin', 'status', 'net_weight']
        : typeKey === 'supplier'
          ? ['status']
          : ['status']
  for (const key of prefer) {
    if (showsByDefault(defs, key) && catalog.some((f) => f.id === key) && !ids.includes(key)) ids.push(key)
  }
  return ids
}

/** True when two column ids are the same field with different display units. */
export function isUnitDisplaySibling(existingId: string, nextId: string): boolean {
  if (existingId === nextId) return true
  const a = parseColumnId(existingId)
  const b = parseColumnId(nextId)
  if (a.path !== b.path) return false
  const unitA = a.qualifiers.some((q) => q.kind === 'unit')
  const unitB = b.qualifiers.some((q) => q.kind === 'unit')
  if (!unitA || !unitB) return false
  const sans = (parsed: ReturnType<typeof parseColumnId>) =>
    encodeQualifiers(parsed.qualifiers.filter((q) => q.kind !== 'unit'))
  return sans(a) === sans(b)
}

/** Table width prefs ignore the display-unit choice (shared across unit switches). */
export function columnWidthStorageKey(columnId: string): string {
  const { path, qualifiers } = parseColumnId(columnId)
  const sansUnit = qualifiers.filter((q) => q.kind !== 'unit')
  return sansUnit.length > 0 ? columnIdOf(path, sansUnit) : path
}

export function normalizeColumnSizes(sizes: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, width] of Object.entries(sizes)) {
    if (typeof width !== 'number' || !Number.isFinite(width)) continue
    const key = columnWidthStorageKey(id)
    const existing = out[key]
    if (existing === undefined || width > existing) out[key] = width
  }
  return out
}

export { EMPTY_CELL, summarizeList }
