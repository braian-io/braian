import type { QueryClient } from '@tanstack/react-query'
import { api, textValue, type Json } from './api'
import { noteObjectDraftSaved, type ObjectDraftCell } from './object-draft'
import { applyObjectWrite } from './object-write'

/**
 * After a version conflict, paint the stored value over the stale search row
 * and refresh Detail. The rejected edit is not kept.
 */
export async function reloadConflictedCell(
  queryClient: QueryClient,
  cell: Pick<ObjectDraftCell, 'objectId' | 'attribute' | 'columnId' | 'language'>,
): Promise<void> {
  const fresh = await api.get('/v1/objects/{id}', { params: { path: { id: cell.objectId } } }) as Json
  const version = Number(fresh.version ?? 0)
  const values = (fresh.values && typeof fresh.values === 'object' ? fresh.values : {}) as Json
  const raw = values[cell.attribute]
  const value = cell.language && raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Json)[cell.language]
    : raw
  const text = textValue(value)
  const held: ObjectDraftCell = {
    objectId: cell.objectId,
    attribute: cell.attribute,
    columnId: cell.columnId,
    language: cell.language,
    baseVersion: version,
    originalText: text,
    proposedText: text,
    value,
    surface: 'table',
  }
  noteObjectDraftSaved(cell.objectId, Number.isFinite(version) ? version : 0, [held])
  await applyObjectWrite(queryClient, { ...fresh, id: String(fresh.id ?? cell.objectId) })
}
