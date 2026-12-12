/** Newest `updated_at` per view id from workspace GETs and successful `POST /v1/views`. */
const latestViewUpdatedAt = new Map<string, string | null>()

export function readViewClock(viewId: string): string | null | undefined {
  if (!latestViewUpdatedAt.has(viewId)) return undefined
  return latestViewUpdatedAt.get(viewId) ?? null
}

export function recordViewClock(viewId: string, updatedAt: string | null | undefined) {
  if (updatedAt === undefined) return
  latestViewUpdatedAt.set(viewId, updatedAt ?? null)
}

export function syncViewClocksFromViews(views: Array<{ id: string; updated_at?: string | null }>) {
  for (const view of views) {
    if (view.updated_at !== undefined) recordViewClock(view.id, view.updated_at)
  }
}

export function resolveViewExpectedAt(
  viewId: string,
  fallback: string | null | undefined,
): string | null | undefined {
  const clock = readViewClock(viewId)
  return clock !== undefined ? clock : fallback
}

/** Test-only */
export function resetViewClocksForTests() {
  latestViewUpdatedAt.clear()
}