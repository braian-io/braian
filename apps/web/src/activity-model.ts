export const ACTIVITY_KINDS = [
  'edit',
  'link',
  'proposal',
  'create',
  'delete',
  'restore',
  'model',
] as const

export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export type ActivityFilters = {
  kind: string
  catalog: string
  q: string
  from: string
  to: string
}

export type ActivityDelta = {
  field: string
  before: string
  after: string
}

export type ActivityItem = {
  id: string
  at: string
  kind: string
  op: string
  actor: string
  on_behalf_of: string | null
  catalog: { id: string; key: string; name: string }
  entity: {
    kind: string
    id: string | null
    key: string | null
    name: string | null
    deleted: boolean
    gone: boolean
  }
  delta: ActivityDelta[]
  proposal_id: string | null
  proposal_title: string | null
  proposal_status: string | null
}

export type ActivityPage = {
  items: ActivityItem[]
  next: string | null
}

const EMPTY_FILTERS: ActivityFilters = {
  kind: '',
  catalog: '',
  q: '',
  from: '',
  to: '',
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function isActivityKind(value: string): value is ActivityKind {
  return (ACTIVITY_KINDS as readonly string[]).includes(value)
}

/** Filters stored on the activity view. Unknown values are dropped. */
export function activityFiltersFromState(state: unknown): ActivityFilters {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return { ...EMPTY_FILTERS }
  const record = state as Record<string, unknown>
  const kind = text(record.kind)
  return {
    kind: isActivityKind(kind) ? kind : '',
    catalog: text(record.catalog),
    q: text(record.q),
    from: text(record.from),
    to: text(record.to),
  }
}

export function activityFiltersToState(filters: ActivityFilters): Record<string, string> {
  const state: Record<string, string> = {}
  if (filters.kind) state.kind = filters.kind
  if (filters.catalog) state.catalog = filters.catalog
  if (filters.q) state.q = filters.q
  if (filters.from) state.from = filters.from
  if (filters.to) state.to = filters.to
  return state
}

export function activityQuery(filters: ActivityFilters, before?: string | null, limit = 50) {
  const query: Record<string, string | number> = { limit }
  if (filters.kind) query.kind = filters.kind
  if (filters.catalog) query.catalog = filters.catalog
  if (filters.q) query.q = filters.q
  if (filters.from) query.from = dateBound(filters.from, false)
  if (filters.to) query.to = dateBound(filters.to, true)
  if (before) query.before = before
  return query
}

/** Date inputs are local calendar days. Convert to RFC 3339 bounds. */
export function dateBound(day: string, end: boolean): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day
  const [year, month, date] = day.split('-').map(Number)
  const local = end
    ? new Date(year, month - 1, date, 23, 59, 59, 999)
    : new Date(year, month - 1, date, 0, 0, 0, 0)
  return local.toISOString()
}

export function activityActionLabel(item: ActivityItem, labels: Record<string, string>): string {
  if (item.kind === 'proposal') {
    if (item.proposal_status === 'discarded' || item.op === 'discarded') return labels.discarded
    return labels.accepted
  }
  return labels[item.kind] ?? item.kind
}

export function activityEntityLabel(item: ActivityItem): string {
  return item.entity.name || item.entity.key || item.proposal_title || item.catalog.name
}

const RAW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const JSON_START = /^[\[{]/

/** Human-readable value for the activity Change column (unwraps localized maps and scalars). */
export function activityValueText(raw: string, language = 'en'): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (JSON_START.test(trimmed)) {
    try {
      return valueFromJson(JSON.parse(trimmed) as unknown, language)
    } catch {
      return trimmed
    }
  }
  if (RAW_ID.test(trimmed)) return ''
  return trimmed
}

function valueFromJson(value: unknown, language: string): string {
  if (value == null) return ''
  if (typeof value === 'string') {
    return RAW_ID.test(value) ? '' : value
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    return value.map((item) => valueFromJson(item, language)).filter(Boolean).join(', ')
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (language in record && typeof record[language] === 'string') return String(record[language])
    if ('en' in record && typeof record.en === 'string') return String(record.en)
    if ('sv' in record && typeof record.sv === 'string') return String(record.sv)
    if ('de' in record && typeof record.de === 'string') return String(record.de)
    if ('value' in record) {
      const core = valueFromJson(record.value, language)
      const unit = typeof record.unit === 'string' && record.unit ? ` ${record.unit}` : ''
      return `${core}${unit}`.trim()
    }
    if ('min' in record || 'max' in record) {
      const unit = typeof record.unit === 'string' && record.unit ? ` ${record.unit}` : ''
      const min = valueFromJson(record.min, language)
      const max = valueFromJson(record.max, language)
      return `${min}–${max}${unit}`.trim()
    }
    const first = Object.values(record).find((item) => valueFromJson(item, language))
    return first == null ? '' : valueFromJson(first, language)
  }
  return ''
}

function activityFieldText(field: string, updatedField: string, multipleFields: string, many: boolean): string {
  if (!RAW_ID.test(field)) return field
  return many ? multipleFields : updatedField
}

export function activityDeltaText(
  delta: ActivityDelta[],
  between = 'to',
  updatedField = 'Updated field',
  multipleFields = 'Multiple fields',
  language = 'en',
): string {
  const many = delta.length > 1
  const lines = delta
    .slice(0, 3)
    .map((line) => {
      const field = activityFieldText(line.field, updatedField, multipleFields, many)
      const before = activityValueText(line.before, language)
      const after = activityValueText(line.after, language)
      if (!before && after) return `${field} ${after}`
      if (before && !after) return `${field} ${before}`
      if (!before && !after) return field
      return `${field} ${before} ${between} ${after}`
    })
    .filter(Boolean)
  return lines.join(', ')
}

export function activityChangeText(
  item: ActivityItem,
  between: string,
  updatedField: string,
  multipleFields: string,
  none: string,
  language = 'en',
): string {
  const delta = activityDeltaText(item.delta, between, updatedField, multipleFields, language)
  if (delta) return delta
  if (item.kind === 'edit' || item.kind === 'link') return updatedField
  return none
}

export function activityRowOpensObject(item: ActivityItem): boolean {
  return Boolean(item.entity.id)
    && (item.entity.kind === 'object' || item.entity.kind === 'link')
    && !item.entity.gone
}
