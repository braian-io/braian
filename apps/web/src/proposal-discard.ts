import { api } from './api'

const inflight = new Set<string>()
const autoHandled = new Set<string>()

/** Drop auto-discard bookkeeping when a proposal id is reused after a full reload. */
export function resetProposalAutoDiscardState(): void {
  autoHandled.clear()
  inflight.clear()
}

/**
 * POST discard at most once per id at a time. Auto-discard runs once per proposal
 * per page session so Strict Mode and remounts do not spam 409 "already being applied".
 */
export async function discardProposalOnce(
  id: string,
  options?: { auto?: boolean; status?: string | null },
): Promise<void> {
  const proposalId = id.trim()
  if (!proposalId) return
  if (options?.status != null && options.status !== 'open') return
  if (options?.auto) {
    if (autoHandled.has(proposalId) || inflight.has(proposalId)) return
    autoHandled.add(proposalId)
  } else if (inflight.has(proposalId)) {
    return
  }
  inflight.add(proposalId)
  try {
    await api.post('/v1/proposals/{id}/discard', { params: { path: { id: proposalId } } })
  } finally {
    inflight.delete(proposalId)
  }
}