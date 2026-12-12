import type { Json } from './api'
import { formatTimestamp } from './format'
import { copy } from './i18n'
import { batchOpLabel } from './wire-labels'

/** Local HH:mm from an API timestamp, reusing the UI's timestamp formatting. */
function clock(value: unknown): string {
  const match = / (\d{2}:\d{2})$/.exec(formatTimestamp(value))
  return match ? match[1] : ''
}

function countOf(diff: unknown): number {
  return diff !== null && typeof diff === 'object' && !Array.isArray(diff) ? Object.keys(diff).length : 0
}

function substitute(template: string, count: number): string {
  return template.replace('{count}', String(count))
}

/** Natural language for the verb phrase after the actor name. */
export function batchLogActionPhrase(op: string, count: number): string {
  const key = op.trim().toLowerCase()
  if (key === 'create') {
    if (count <= 0) return copy.batchLogCreateBare
    if (count === 1) return copy.batchLogCreateOne
    return substitute(copy.batchLogCreateMany, count)
  }
  if (key === 'delete') {
    if (count <= 0) return copy.batchLogDeleteBare
    if (count === 1) return copy.batchLogDeleteOne
    return substitute(copy.batchLogDeleteMany, count)
  }
  if (key === 'definitions') {
    if (count <= 0) return copy.batchLogDefinitionsBare
    if (count === 1) return copy.batchLogDefinitionsOne
    return substitute(copy.batchLogDefinitionsMany, count)
  }
  if (key === 'update') {
    if (count <= 0) return copy.batchLogUpdateBare
    if (count === 1) return copy.batchLogUpdateOne
    return substitute(copy.batchLogUpdateMany, count)
  }
  const label = batchOpLabel(op) || op
  if (count > 0) return substitute(copy.batchLogGenericMany, count).replace('{op}', label)
  if (label) return `${copy.batchUpdatedVerb} ${label}`
  return copy.batchUpdatedVerb
}

/** One human sentence for the Review workspace batch log. */
export function formatBatchLogLine(row: Json): string {
  const actor = typeof row.actor === 'string' && row.actor.trim() !== '' ? row.actor.trim() : copy.batchSomeone
  const op = typeof row.op === 'string' ? row.op.trim() : ''
  const count = countOf(row.diff)
  const phrase = batchLogActionPhrase(op, count)

  const time = clock(row.at)
  const line = time ? `${actor} ${phrase} · ${time}` : `${actor} ${phrase}`
  const via = row.on_behalf_of && typeof row.via === 'string' && row.via.trim() !== ''
    ? copy.batchVia.replace('{via}', row.via.trim())
    : ''
  return `${line}${via}`
}