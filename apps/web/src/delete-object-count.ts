import { api } from './api'
import { dryRunFrom, linkedObjectIds, mergeDeleteCounts, type DeleteCounts } from './delete-objects'
import { copy } from './i18n'
import { ObjectReadTimeoutError, OBJECT_READ_TIMEOUT_MS, isAbortedRequest } from './object-gone'
import { uniqueNonEmpty } from './lib/unique'
import { writeErrorMessage } from './write-error'

/** Parallel delete dry-runs on a huge selection must not open hundreds of requests at once. */
export const DELETE_COUNT_CONCURRENCY = 8

/** One dry-run or object read that never finishes should not leave the dialog spinning. */
export const DELETE_COUNT_TOTAL_TIMEOUT_MS = 30_000

export class DeleteCountTimeoutError extends Error {
  constructor() {
    super('The delete impact count timed out')
    this.name = 'DeleteCountTimeoutError'
  }
}

export type DeleteCountLoadResult =
  | { ok: true; counts: DeleteCounts; warning?: string }
  | { ok: false; message: string }

function withTimeout<T>(promise: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new ObjectReadTimeoutError())
    }, ms)
    const onAbort = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (reason: unknown) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        reject(reason)
      },
    )
  })
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  signal: AbortSignal,
): Promise<R[]> {
  if (items.length === 0) return []
  const results: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      if (signal.aborted) {
        throw signal.reason ?? new DeleteCountTimeoutError()
      }
      const index = next
      next += 1
      if (index >= items.length) break
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

async function loadOneId(id: string, signal: AbortSignal) {
  const linked = withTimeout(
    api.get('/v1/objects/{id}', { params: { path: { id } }, signal }),
    OBJECT_READ_TIMEOUT_MS,
    signal,
  )
  const dry = withTimeout(
    api.delete('/v1/objects/{id}', {
      params: { path: { id }, query: { dry_run: true } },
      signal,
    }),
    OBJECT_READ_TIMEOUT_MS,
    signal,
  )
  const [object, dryRun] = await Promise.allSettled([linked, dry])
  if (dryRun.status === 'rejected') {
    return { id, failed: dryRun.reason as unknown }
  }
  return {
    id,
    dry: dryRunFrom(dryRun.value),
    links: object.status === 'fulfilled' ? linkedObjectIds(object.value) : [],
  }
}

export function deleteCountErrorMessage(reason: unknown): string {
  if (reason instanceof DeleteCountTimeoutError) return reason.message
  if (reason instanceof ObjectReadTimeoutError) return reason.message
  if (isAbortedRequest(reason)) return new DeleteCountTimeoutError().message
  return writeErrorMessage(reason) ?? copy.deleteObjectCountFailed
}

export async function loadDeleteCounts(ids: string[], signal: AbortSignal): Promise<DeleteCountLoadResult> {
  const unique = uniqueNonEmpty(ids)
  if (unique.length === 0) {
    return { ok: false, message: copy.deleteObjectCountFailed }
  }
  try {
    const rows = await mapWithConcurrency(
      unique,
      DELETE_COUNT_CONCURRENCY,
      (id) => loadOneId(id, signal),
      signal,
    )
    const loaded = rows.filter((row): row is { id: string; dry: ReturnType<typeof dryRunFrom>; links: string[] } => !('failed' in row))
    const failed = rows.filter((row) => 'failed' in row)
    if (loaded.length === 0) {
      const reason = failed[0] && 'failed' in failed[0] ? failed[0].failed : copy.deleteObjectCountFailed
      return { ok: false, message: deleteCountErrorMessage(reason) }
    }
    const dryRuns = new Map(loaded.map((row) => [row.id, row.dry]))
    const links = new Map(loaded.map((row) => [row.id, row.links]))
    for (const row of failed) {
      dryRuns.set(row.id, { objects: 1, links: 0, sentence: '', detail: [] })
      links.set(row.id, [])
    }
    return {
      ok: true,
      counts: mergeDeleteCounts(unique, dryRuns, links),
      ...(failed.length > 0
        ? { warning: copy.deleteObjectCountPartial.replaceAll('{count}', String(failed.length)) }
        : {}),
    }
  } catch (reason: unknown) {
    return { ok: false, message: deleteCountErrorMessage(reason) }
  }
}