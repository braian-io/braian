/** Poll helpers for agent run lists and the open agent pane. */

/** Slow pane/list refresh while a waiting run is open and the live stream is down. */
export const AGENT_WAITING_FALLBACK_MS = 5000

let liveConnected = true
const liveListeners = new Set<() => void>()

export function setAgentLiveConnected(value: boolean) {
  if (liveConnected === value) return
  liveConnected = value
  for (const listener of liveListeners) listener()
}

export function agentLiveConnected(): boolean {
  return liveConnected
}

export function subscribeAgentLiveConnected(listener: () => void) {
  liveListeners.add(listener)
  return () => {
    liveListeners.delete(listener)
  }
}

export function documentHidden(hidden = typeof document !== 'undefined' && document.hidden): boolean {
  return hidden
}

export function agentListPollMs(
  runs: Array<{ status?: string }> | undefined,
  hidden = documentHidden(),
  live = agentLiveConnected(),
): number | false {
  if (hidden) return false
  if (!runs) return 1000
  if (runs.some((run) => run.status === 'working')) return 1000
  if (!live && runs.some((run) => run.status === 'waiting')) return AGENT_WAITING_FALLBACK_MS
  return false
}

export function agentRunPollMs(
  status: string | undefined,
  hidden = documentHidden(),
  live = agentLiveConnected(),
): number | false {
  if (hidden) return false
  if (status === 'working') return 400
  // Waiting is idle until the person replies. SSE `agent_run` covers that
  // transition; poll only as a slow fallback when the stream is down.
  if (status === 'waiting') return live ? false : AGENT_WAITING_FALLBACK_MS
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
