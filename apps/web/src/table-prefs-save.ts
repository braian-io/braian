import type { Json } from './api'
import { reportWriteError } from './write-error'
import { afterPreviousViewSave } from './view-state-save'

export type TablePrefsView = {
  id: string
  type: string
  title: string
  pane?: string
  position?: number
  state: Json
}

export type TablePrefsTable = {
  sort: string
  groupBy: string
  sizes: Record<string, number>
}

export type TablePrefsSnapshot = {
  view: TablePrefsView
  workspaceId: string
  table: TablePrefsTable
  /** Undefined when this client has not seen the view clock yet. */
  updatedAt?: string | null
}

export type TablePrefsBody = {
  id: string
  workspace_id: string
  type: string
  title: string
  pane: string
  position: number
  state: Json
  expected_updated_at?: string | null
}

export type TablePrefsPost = (
  body: TablePrefsBody,
  signal: AbortSignal,
) => Promise<{ updated_at?: string } | unknown>

export type TablePrefsSaverOptions = {
  delayMs?: number
  onError?: (reason: unknown) => void
  onSaved?: (snapshot: TablePrefsSnapshot, result: unknown) => void
}

export function tablePrefsBody(snapshot: TablePrefsSnapshot): TablePrefsBody {
  const { view, workspaceId, table } = snapshot
  // Only the table key. A sort change must not replace catalog, source, or
  // any other key a concurrent save already stored.
  const body: TablePrefsBody = {
    id: view.id,
    workspace_id: workspaceId,
    type: view.type,
    title: view.title,
    pane: view.pane ?? 'center',
    position: view.position ?? 0,
    state: {
      table: {
        // Never persist the live free-text search. Writing an empty filter also
        // clears a query already saved on a shared view (row 242).
        filter: '',
        sort: table.sort,
        groupBy: table.groupBy,
        sizes: table.sizes,
      },
    },
  }
  if (snapshot.updatedAt !== undefined) body.expected_updated_at = snapshot.updatedAt
  return body
}

export function createTablePrefsSaver(post: TablePrefsPost, options: TablePrefsSaverOptions = {}) {
  const delayMs = options.delayMs ?? 400
  const onError = options.onError ?? reportWriteError
  let source: (() => TablePrefsSnapshot) | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight = false
  let pendingAgain = false

  const clearTimer = () => {
    if (timer == null) return
    clearTimeout(timer)
    timer = null
  }

  const send = () => {
    if (!source || inflight) {
      if (source) pendingAgain = true
      return
    }
    clearTimer()
    const snapshot = source()
    const viewId = snapshot.view.id
    const fingerprint = JSON.stringify(tablePrefsBody(snapshot).state)
    inflight = true
    void afterPreviousViewSave(viewId, () => post(tablePrefsBody(snapshot), new AbortController().signal))
      .then((result) => {
        options.onSaved?.(snapshot, result)
        const current = source?.()
        if (!current) return
        if (JSON.stringify(tablePrefsBody(current).state) !== fingerprint) send()
      })
      .catch((reason: unknown) => onError(reason))
      .finally(() => {
        inflight = false
        if (pendingAgain) {
          pendingAgain = false
          send()
        }
      })
  }

  const schedule = (getSnapshot: () => TablePrefsSnapshot) => {
    source = getSnapshot
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      send()
    }, delayMs)
  }

  const cancel = () => {
    clearTimer()
    pendingAgain = false
  }

  const flush = () => {
    clearTimer()
    send()
  }

  return { schedule, cancel, flush }
}
