import type { Json } from './api'
import { attributeKey } from './model-view'

export type ChannelMode = 'auto' | 'manual'
export type ChannelStatus = 'published' | 'incomplete' | 'removed'

export type ChannelRecord = {
  id: string
  key: string
  name: string
  assortmentId: string
  languages: string[]
  fields: string[]
  rules: ChannelRule[]
  mode: ChannelMode
}

export type ChannelRule =
  | { kind: 'attribute'; attribute: string }
  | { kind: 'links'; linkType: string; min: number }

export type ChannelMissing = {
  attribute?: string
  language?: string
  linkType?: string
  min?: number
  have?: number
}

export type ChannelStatusCounts = {
  published: number
  incomplete: number
  removed: number
  total: number
}

export type ChannelStatusRow = {
  objectId: string
  key: string
  status: ChannelStatus
  stale: boolean
  missing: ChannelMissing[]
  publishedSeq: number | null
}

export type ChannelStatusPage = ChannelStatusCounts & {
  objects: ChannelStatusRow[]
  nextCursor: string | null
}

export type ObjectChannelRow = {
  channelId: string
  key: string
  name: string
  status: ChannelStatus
  stale: boolean
  missing: ChannelMissing[]
  publishedSeq: number | null
}

export type ChannelFeedItem = {
  objectId: string
  key: string
  status: ChannelStatus
  stale: boolean
  missing: ChannelMissing[]
  publishedSeq: number
  payload: Json
}

export type ChannelFeedPage = {
  channel: string
  items: ChannelFeedItem[]
  nextCursor: string | null
}

export type ChannelDraft = {
  id: string
  key: string
  name: string
  assortmentId: string
  languages: string[]
  fields: string[]
  requiredAttributes: string[]
  minLinks: Array<{ linkType: string; min: number }>
  mode: ChannelMode
}

const STATUSES = new Set<ChannelStatus>(['published', 'incomplete', 'removed'])

export function asRecord(value: unknown): Json | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Json
  return null
}

export function channelKeyFromName(name: string): string {
  return attributeKey(name)
}

/** Feed and status exist only after POST /v1/channels returns an id. */
export function channelIsPersisted(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.trim().length > 0
}

export function channelStatusIsEmpty(page: ChannelStatusPage | undefined): boolean {
  return Boolean(page) && (page?.objects.length ?? 0) === 0
}

export function parseChannelStatus(value: unknown): ChannelStatus | null {
  return typeof value === 'string' && STATUSES.has(value as ChannelStatus) ? (value as ChannelStatus) : null
}

export function parseMissing(value: unknown): ChannelMissing[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const missing: ChannelMissing = {}
    if (typeof row.attribute === 'string' && row.attribute) missing.attribute = row.attribute
    if (typeof row.language === 'string' && row.language) missing.language = row.language
    if (typeof row.link_type === 'string' && row.link_type) missing.linkType = row.link_type
    if (typeof row.min === 'number') missing.min = row.min
    if (typeof row.have === 'number') missing.have = row.have
    return missing.attribute || missing.linkType ? [missing] : []
  })
}

export function parseChannel(value: unknown): ChannelRecord | null {
  const row = asRecord(value)
  if (!row) return null
  const id = String(row.id ?? '')
  const key = String(row.key ?? '')
  const name = String(row.name ?? '')
  const assortmentId = String(row.assortment_id ?? '')
  if (!id || !key || !assortmentId) return null
  const mode = row.mode === 'manual' ? 'manual' : 'auto'
  return {
    id,
    key,
    name: name || key,
    assortmentId,
    languages: stringList(row.languages),
    fields: stringList(row.fields),
    rules: parseRules(row.rules),
    mode,
  }
}

export function parseChannelList(value: unknown): ChannelRecord[] {
  const body = asRecord(value)
  const rows = Array.isArray(body?.channels) ? body.channels : Array.isArray(value) ? value : []
  return rows.flatMap((item) => {
    const channel = parseChannel(item)
    return channel ? [channel] : []
  })
}

export function parseRules(value: unknown): ChannelRule[] {
  if (!Array.isArray(value)) return []
  const rules: ChannelRule[] = []
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      rules.push({ kind: 'attribute', attribute: item.trim() })
      continue
    }
    const row = asRecord(item)
    if (!row) continue
    if (typeof row.link_type === 'string' && row.link_type) {
      const min = typeof row.min === 'number' ? row.min : Number(row.min)
      if (Number.isFinite(min) && min > 0) rules.push({ kind: 'links', linkType: row.link_type, min })
      continue
    }
    const attribute = typeof row.attribute === 'string' ? row.attribute.trim() : ''
    if (attribute) rules.push({ kind: 'attribute', attribute })
  }
  return rules
}

export function rulesFromDraft(draft: ChannelDraft): unknown[] {
  const rules: unknown[] = draft.requiredAttributes
    .map((attribute) => attribute.trim())
    .filter(Boolean)
    .map((attribute) => ({ attribute }))
  for (const link of draft.minLinks) {
    const linkType = link.linkType.trim()
    if (!linkType || !(link.min > 0)) continue
    rules.push({ link_type: linkType, min: link.min })
  }
  return rules
}

export function draftFromChannel(channel: ChannelRecord): ChannelDraft {
  return {
    id: channel.id,
    key: channel.key,
    name: channel.name,
    assortmentId: channel.assortmentId,
    languages: [...channel.languages],
    fields: [...channel.fields],
    requiredAttributes: channel.rules.flatMap((rule) => (rule.kind === 'attribute' ? [rule.attribute] : [])),
    minLinks: channel.rules.flatMap((rule) => (rule.kind === 'links' ? [{ linkType: rule.linkType, min: rule.min }] : [])),
    mode: channel.mode,
  }
}

export function emptyDraft(): ChannelDraft {
  return {
    id: '',
    key: '',
    name: '',
    assortmentId: '',
    languages: ['en'],
    fields: [],
    requiredAttributes: [],
    minLinks: [],
    mode: 'auto',
  }
}

export function draftEquals(left: ChannelDraft, right: ChannelDraft): boolean {
  return JSON.stringify(serializeDraft(left)) === JSON.stringify(serializeDraft(right))
}

export function serializeDraft(draft: ChannelDraft) {
  return {
    key: draft.key.trim(),
    name: draft.name.trim(),
    assortment_id: draft.assortmentId,
    languages: draft.languages,
    fields: draft.fields,
    rules: rulesFromDraft(draft),
    mode: draft.mode,
  }
}

export function parseStatusPage(value: unknown): ChannelStatusPage {
  const body = asRecord(value) ?? {}
  const objects = Array.isArray(body.objects) ? body.objects.flatMap((item) => {
    const row = parseStatusRow(item)
    return row ? [row] : []
  }) : []
  return {
    published: countOf(body.published),
    incomplete: countOf(body.incomplete),
    removed: countOf(body.removed),
    total: countOf(body.total),
    objects,
    nextCursor: typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null,
  }
}

export function parseObjectChannels(value: unknown): ObjectChannelRow[] {
  const body = asRecord(value)
  const rows = Array.isArray(body?.channels) ? body.channels : []
  return rows.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const channelId = String(row.channel_id ?? '')
    const status = parseChannelStatus(row.status)
    if (!channelId || !status) return []
    const publishedSeq = seqOf(row.published_seq)
    return [{
      channelId,
      key: String(row.key ?? ''),
      name: String(row.name ?? row.key ?? ''),
      status,
      stale: isStalePublication(status, publishedSeq, row.stale === true),
      missing: parseMissing(row.missing),
      publishedSeq,
    }]
  })
}

/** Hide catalog channels that have never applied to this object. */
export function objectChannelApplies(row: ObjectChannelRow): boolean {
  if (row.status === 'published' || row.status === 'removed') return true
  if (row.missing.length > 0) return true
  return row.publishedSeq != null
}

export function parseFeedPage(value: unknown): ChannelFeedPage {
  const body = asRecord(value) ?? {}
  const items = Array.isArray(body.items) ? body.items.flatMap((item) => {
    const row = asRecord(item)
    if (!row) return []
    const objectId = String(row.object_id ?? '')
    const status = parseChannelStatus(row.status) ?? 'published'
    if (!objectId) return []
    const publishedSeq = seqOf(row.published_seq) ?? 0
    return [{
      objectId,
      key: String(row.key ?? ''),
      status,
      stale: isStalePublication(status, publishedSeq, row.stale === true),
      missing: parseMissing(row.missing),
      publishedSeq,
      payload: asRecord(row.payload) ?? {},
    }]
  }) : []
  return {
    channel: String(body.channel ?? ''),
    items,
    nextCursor: typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null,
  }
}

export function isStalePublication(status: ChannelStatus, publishedSeq: number | null, apiStale: boolean): boolean {
  return status === 'incomplete' && publishedSeq != null && apiStale
}

export function exceptionStatus(status: ChannelStatus, stale: boolean): 'incomplete' | 'stale' | 'removed' | null {
  if (status === 'removed') return 'removed'
  if (stale) return 'stale'
  if (status === 'incomplete') return 'incomplete'
  return null
}

export function formatMissing(item: ChannelMissing): string {
  if (item.attribute && item.language) return `${item.attribute} ${item.language}`
  if (item.attribute) return item.attribute
  if (item.linkType) {
    const have = item.have ?? 0
    const min = item.min ?? 0
    return `${item.linkType} ${have}/${min}`
  }
  return ''
}

export function languageOptions(defs: Json | undefined): string[] {
  const listed = Array.isArray(defs?.languages) ? defs.languages.map(String).filter(Boolean) : []
  return listed.length > 0 ? listed : ['en']
}

export function attributeOptions(defs: Json | undefined): Array<{ key: string; label: string }> {
  const rows = Array.isArray(defs?.attributes) ? defs.attributes : []
  return rows.flatMap((item) => {
    const row = asRecord(item)
    const key = String(row?.key ?? '')
    if (!key) return []
    const labels = asRecord(row?.labels) ?? asRecord(row?.label)
    const label = String(labels?.en ?? row?.label ?? key)
    return [{ key, label: label || key }]
  })
}

export function linkTypeOptions(defs: Json | undefined): Array<{ key: string; label: string }> {
  const types = Array.isArray(defs?.types) ? defs.types : []
  return types.flatMap((item) => {
    const row = asRecord(item)
    if (!row || row.kind !== 'link') return []
    const key = String(row.key ?? '')
    if (!key) return []
    return [{ key, label: String(row.name ?? key) }]
  })
}

function parseStatusRow(value: unknown): ChannelStatusRow | null {
  const row = asRecord(value)
  if (!row) return null
  const objectId = String(row.object_id ?? '')
  const status = parseChannelStatus(row.status)
  if (!objectId || !status) return null
  const publishedSeq = seqOf(row.published_seq)
  return {
    objectId,
    key: String(row.key ?? ''),
    status,
    stale: isStalePublication(status, publishedSeq, row.stale === true),
    missing: parseMissing(row.missing),
    publishedSeq,
  }
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map(String).map((item) => item.trim()).filter(Boolean)
}

function countOf(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function seqOf(value: unknown): number | null {
  if (value == null || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
