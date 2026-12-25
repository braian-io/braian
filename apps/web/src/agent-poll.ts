/** Poll helpers for agent run lists and the open agent pane. */

export function documentHidden(hidden = typeof document !== 'undefined' && document.hidden): boolean {
  return hidden
}

export function agentListPollMs(
  runs: Array<{ status?: string }> | undefined,
  hidden = documentHidden(),
): number | false {
  if (hidden) return false
  if (!runs) return 1000
  return runs.some((run) => run.status === 'working') ? 1000 : false
}

export function agentRunPollMs(
  status: string | undefined,
  hidden = documentHidden(),
): number | false {
  if (hidden) return false
  if (status === 'working') return 400
  if (status === 'waiting') return 1000
  return false
}

export function isTransientAgentStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504
}

export function agentRunRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 3) return false
  if (error && typeof error === 'object' && 'status' in error) {
    return isTransientAgentStatus(Number((error as { status: number }).status))
  }
  return false
}

export function agentRunRetryDelay(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 4000)
}
