import type { Json } from './api'
import type { ChipTone } from './chips'
import { copy } from './i18n'
import { messageFromErrorBody } from './write-error'
import type { PaletteItem } from './palette-model'
import type { UiContextSnapshot } from './ui-context'

export type AgentRunSummary = {
  id: string
  title: string
  status: string
  mode: string
  session_kind: string
  hidden: boolean
  session?: { views?: string[]; focus?: string | null } | null
  tab_open: boolean
  view_id?: string | null
  workspace_id?: string | null
  error?: string | null
  created_at: string
  updated_at: string
  finished_at?: string | null
  proposal_count?: number
  question?: string | null
  first_message?: string | null
}

export type AgentMessage = {
  id: string
  kind: string
  body: { text?: string; proposal_id?: string; available?: boolean }
  created_at: string
}

export type AgentProposal = {
  id: string
  title: string
  status: string
  stale: boolean
  stale_reason?: string | null
  object_id?: string | null
  object_key?: string | null
  patch?: Json
  resolved_at?: string | null
  reverted_at?: string | null
}

export type AgentRunDetail = AgentRunSummary & {
  messages: AgentMessage[]
  proposals: AgentProposal[]
}

export class AgentRunError extends Error {
  status: number

  constructor(status: number, detail: string) {
    super(detail)
    this.status = status
  }
}

export async function parseAgentResponse(response: Response, fallback: string): Promise<Json> {
  const body = (await response.json().catch(() => ({}))) as Json
  if (!response.ok) {
    const detail = messageFromErrorBody(body) || response.statusText
    throw new AgentRunError(response.status, detail || fallback)
  }
  return body
}

async function parse(response: Response, fallback: string): Promise<Json> {
  return parseAgentResponse(response, fallback)
}

export async function composeAgentRun(input: {
  context: UiContextSnapshot
  workspace_id?: string | null
}): Promise<AgentRunDetail> {
  return createAgentRun({ messages: [], context: input.context, workspace_id: input.workspace_id })
}

export async function createAgentRun(input: {
  messages: Array<{ role: string; content: string }>
  context: UiContextSnapshot
  workspace_id?: string | null
}): Promise<AgentRunDetail> {
  const response = await fetch('/v1/agent/runs', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: input.messages,
      context: input.context,
      workspace_id: input.workspace_id ?? undefined,
    }),
  })
  return (await parse(response, copy.agentRunSaveFailed)) as AgentRunDetail
}

export async function listAgentRuns(): Promise<AgentRunSummary[]> {
  const response = await fetch('/v1/agent/runs', { credentials: 'include' })
  const body = await parse(response, copy.agentRunLoadFailed)
  return ((body.runs as AgentRunSummary[] | undefined) ?? [])
}

export async function fetchAgentRun(id: string): Promise<AgentRunDetail> {
  const response = await fetch(`/v1/agent/runs/${id}`, { credentials: 'include' })
  return (await parse(response, copy.agentRunLoadFailed)) as AgentRunDetail
}

export async function patchAgentRun(
  id: string,
  patch: { tab_open?: boolean; view_id?: string; mode?: 'foreground' | 'background'; hidden?: boolean },
): Promise<AgentRunDetail> {
  const response = await fetch(`/v1/agent/runs/${id}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  })
  return (await parse(response, copy.agentRunSaveFailed)) as AgentRunDetail
}

export async function takeOverAgentRun(id: string): Promise<AgentRunDetail> {
  const response = await fetch(`/v1/agent/runs/${id}/take-over`, { method: 'POST', credentials: 'include' })
  return (await parse(response, copy.agentRunSaveFailed)) as AgentRunDetail
}

export async function proposeInAgentSession(
  id: string,
  input: { objectId: string; objectKey?: string; typeKey: string; baseVersion: number; values: Json },
): Promise<AgentRunDetail> {
  const response = await fetch(`/v1/agent/runs/${id}/proposals`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      object_id: input.objectId,
      object_key: input.objectKey,
      type_key: input.typeKey,
      base_version: input.baseVersion,
      values: input.values,
    }),
  })
  return (await parse(response, copy.agentRunSaveFailed)) as AgentRunDetail
}

export async function followAgentRun(id: string, content: string): Promise<AgentRunDetail> {
  const response = await fetch(`/v1/agent/runs/${id}/messages`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content }),
  })
  return (await parse(response, copy.agentRunSaveFailed)) as AgentRunDetail
}

/** The same fallback the palette used when no model is connected. */
export function agentDisplayText(text: string): string {
  if (/no model is connected|openai_api_key/i.test(text)) return copy.agentUnavailable
  return text
}

/** Drop transport noise so a failed run shows one readable line. */
export function cleanAgentError(text: string): string {
  if (/no model is connected|openai_api_key/i.test(text)) return copy.agentUnavailable
  const cleaned = text
    .replace(/^openai error:\s*/i, '')
    .replace(/\s*\(status \d+\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (/model request failed/i.test(cleaned)) return copy.agentModelFailed
  return cleaned || copy.agentFailed
}

const SESSION_DISPLAY_TITLE_WORDS = 6

/** Pane tab label. Session text lives in the header and tab tooltip. */
export function agentTabTitle(_prompt?: string): string {
  return copy.agent
}

export function agentRunPrompt(run: { title: string; first_message?: string | null; messages?: AgentMessage[] }): string {
  const text = run.messages?.find((message) => message.kind === 'user')?.body.text
  if (typeof text === 'string' && text.trim()) return text.trim()
  const stored = run.first_message?.trim()
  if (stored) return stored
  return run.title
}

/** Truncated first-message fallback while the short session title is pending. */
export function agentDisplayTitleFallback(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return copy.agent
  const words = trimmed.split(/\s+/)
  if (words.length <= SESSION_DISPLAY_TITLE_WORDS) return trimmed
  return `${words.slice(0, SESSION_DISPLAY_TITLE_WORDS).join(' ')}…`
}

/** Palette and Agents table search: title, first message, status, and waiting question. */
export function agentRunSearchHaystack(run: AgentRunSummary): string {
  return [
    run.title,
    run.first_message,
    run.question,
    run.status,
    run.mode,
    agentStatusLabel(run.status),
  ]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' ')
}

/** Short title for the session header and dock tooltip. */
export function agentSessionHeaderTitle(run: { title: string; messages?: AgentMessage[] }): string {
  const short = run.title.trim()
  if (short && short !== copy.agent) return short
  const snippet = agentDisplayTitleFallback(agentRunPrompt(run))
  if (snippet && snippet !== copy.agent) return snippet
  return copy.agentNewChat
}

/** Full first message for the header tooltip and accessible description. */
export function agentSessionAccessibleDescription(run: { title: string; messages?: AgentMessage[] }): string {
  return agentRunPrompt(run)
}

/** Dock tab tooltip suffix. Legacy agent views without a run title show only "Agent". */
export function agentDockTabSessionLabel(
  view: { type: string; state?: { prompt?: unknown; run_id?: unknown } },
  runs?: AgentRunSummary[],
): string | undefined {
  if (view.type !== 'agent') return undefined
  const runId = String(view.state?.run_id ?? '')
  const fromRun = runs?.find((run) => run.id === runId)?.title?.trim()
  if (fromRun && fromRun !== copy.agent) return fromRun
  const stored = typeof view.state?.prompt === 'string' ? view.state.prompt.trim() : ''
  if (stored) return agentDisplayTitleFallback(stored)
  return undefined
}

/** @deprecated use agentDockTabSessionLabel */
export function agentViewTabPrompt(view: { type: string; state?: { prompt?: unknown } }): string | undefined {
  return agentDockTabSessionLabel(view)
}

export const openAgentEvent = 'braian-open-agent'
export const openAgentsTableEvent = 'braian-open-agents-table'
export const showAgentSessionEvent = 'braian-show-agent-session'
export const backToMySessionEvent = 'braian-back-to-my-session'

export function requestShowAgentSession(run: AgentRunSummary) {
  window.dispatchEvent(new CustomEvent(showAgentSessionEvent, { detail: run }))
}

export function requestBackToMySession() {
  window.dispatchEvent(new CustomEvent(backToMySessionEvent))
}

export function requestOpenAgent(run: AgentRunSummary) {
  window.dispatchEvent(new CustomEvent(openAgentEvent, { detail: run }))
}

/** `?run=` or `?agent_run=` names one agent run to open. */
export function parseAgentRunParam(search: unknown): string | undefined {
  const input = search && typeof search === 'object' && !Array.isArray(search)
    ? (search as Record<string, unknown>)
    : {}
  const value = input.run ?? input.agent_run
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

export async function openAgentRunById(id: string): Promise<void> {
  const detail = await fetchAgentRun(id)
  requestOpenAgent(detail)
}

export function requestOpenAgentsTable() {
  window.dispatchEvent(new CustomEvent(openAgentsTableEvent))
}

/** Working, Waiting, Done, or Failed. The tab says "Waiting for you". */
export function agentStatusLabel(status: string, surface: 'tab' | 'table' = 'table'): string {
  if (status === 'working') return copy.agentWorking
  if (status === 'waiting') return surface === 'tab' ? copy.agentWaitingForYou : copy.agentWaiting
  if (status === 'failed') return copy.agentFailed
  if (status === 'paused') return copy.agentPaused
  if (status === 'done') return copy.agentDone
  return status.slice(0, 1).toUpperCase() + status.slice(1)
}

export function agentStatusTone(status: string): ChipTone {
  if (status === 'done') return 'ok'
  if (status === 'failed') return 'danger'
  if (status === 'waiting') return 'accent'
  if (status === 'working') return 'info'
  return 'neutral'
}

const statusRank: Record<string, number> = { waiting: 0, working: 1, paused: 2, done: 3, failed: 4 }

/** Waiting rows first, then working, then the rest by latest update. */
export function sortAgentRuns(runs: AgentRunSummary[]): AgentRunSummary[] {
  return [...runs].sort((left, right) => {
    const rank = (statusRank[left.status] ?? 9) - (statusRank[right.status] ?? 9)
    if (rank !== 0) return rank
    return right.updated_at.localeCompare(left.updated_at)
  })
}

export function backgroundWorkingCount(runs: AgentRunSummary[]): number {
  return runs.filter((run) => run.mode === 'background' && run.status === 'working').length
}

export function backgroundWorkingLabel(count: number): string {
  if (count === 1) return copy.agentWorkingOne
  return copy.agentsWorking.replace('{count}', String(count))
}

/** Keep one list row aligned with a run the open view just observed. */
export function mergeRunSummary(
  list: AgentRunSummary[] | undefined,
  detail: AgentRunSummary,
): AgentRunSummary[] | undefined {
  if (!list) return list
  const index = list.findIndex((run) => run.id === detail.id)
  if (index < 0) return list
  const current = list[index]
  if (!current) return list
  if (current.mode === detail.mode && current.status === detail.status && current.updated_at === detail.updated_at) {
    return list
  }
  const next = list.slice()
  next[index] = {
    ...current,
    title: detail.title,
    status: detail.status,
    mode: detail.mode,
    updated_at: detail.updated_at,
    error: detail.error,
    proposal_count: detail.proposal_count,
    question: detail.question,
  }
  return next
}

export const agentNoticeEvent = 'braian-agent-notice'

/** Tell the shell a background run needs a toast, without waiting for the next list poll. */
export function requestAgentNotice(run: AgentRunSummary) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<AgentRunSummary>(agentNoticeEvent, { detail: run }))
}

/** A background run that just finished or started waiting for a decision. */
export function backgroundNotices(previous: AgentRunSummary[], next: AgentRunSummary[]): AgentRunSummary[] {
  const before = new Map(previous.map((run) => [run.id, run]))
  const notices: AgentRunSummary[] = []
  for (const run of next) {
    if (run.mode !== 'background') continue
    if (run.status !== 'done' && run.status !== 'failed' && run.status !== 'waiting') continue
    const prior = before.get(run.id)
    // Missed the working state: the first time we see this background run it already finished or is waiting.
    if (!prior) {
      notices.push(run)
      continue
    }
    const statusChanged = prior.status !== run.status
    const movedToBackgroundWhileWaiting = prior.mode !== 'background' && run.status === 'waiting'
    if (statusChanged || movedToBackgroundWhileWaiting) notices.push(run)
  }
  return notices
}

export function proposalCountLabel(count: number): string {
  if (count === 1) return copy.agentProposalCountOne
  return copy.agentProposalCount.replace('{count}', String(count))
}

export function agentNoticeText(run: { title: string; status: string; proposal_count?: number }): string {
  if (run.status === 'waiting') return copy.agentWaitingNotice.replace('{title}', run.title)
  if (run.status === 'failed') return copy.agentFailedNotice.replace('{title}', run.title)
  return copy.agentFinishedNotice
    .replace('{title}', run.title)
    .replace('{proposals}', proposalCountLabel(run.proposal_count ?? 0))
}

export type AgentNotice = {
  id: string
  text: string
  failed: boolean
  /** Opens this run. The first finished run when several finishes share one toast. */
  run: AgentRunSummary | null
  /** Finished runs review results. A run that is waiting opens so the person can answer. */
  actionLabel: string
}

function noticeActionLabel(status: string): string {
  return status === 'waiting' ? copy.agentAnswer : copy.agentReviewResults
}

/** One toast per run, or a single line when several background runs finish together. */
export function agentNotices(runs: AgentRunSummary[]): AgentNotice[] {
  if (runs.length === 0) return []
  const finished = runs.filter((run) => run.status === 'done')
  if (runs.length > 1 && finished.length === runs.length) {
    const ids = finished.map((run) => run.id).sort().join('-')
    return [{
      id: `agent-notice-finished-${ids}`,
      text: copy.agentsFinished.replace('{count}', String(finished.length)),
      failed: false,
      run: finished[0] ?? null,
      actionLabel: copy.agentReviewResults,
    }]
  }
  return runs.map((run) => ({
    id: `agent-notice-${run.id}-${run.status}-${run.updated_at}`,
    text: agentNoticeText(run),
    failed: run.status === 'failed',
    run,
    actionLabel: noticeActionLabel(run.status),
  }))
}

export function agentsPaletteRoot(): PaletteItem {
  return {
    id: 'agents:open',
    group: 'views',
    title: `${copy.agents} ›`,
    subtitle: copy.agentsOpen,
    keywords: ['agent', 'agents', 'background', 'run'],
    argument: { name: 'id', type: 'agent' },
  }
}

export function agentsTablePaletteItem(): PaletteItem {
  return {
    id: 'agents:table',
    group: 'views',
    title: copy.agentsTable,
    subtitle: copy.agents,
    keywords: ['agent', 'agents', 'table', 'list', 'status'],
  }
}

export function agentPaletteRows(runs: AgentRunSummary[]): PaletteItem[] {
  return runs.map((run) => {
    const question = run.question?.trim() ?? ''
    const firstMessage = run.first_message?.trim() ?? ''
    return {
      id: `agent-run:${run.id}`,
      group: 'views' as const,
      title: run.title,
      subtitle: run.status === 'waiting' && question ? question : '',
      keywords: [agentRunSearchHaystack(run), question, firstMessage, 'agent'],
      chips: run.status === 'waiting' || run.status === 'failed'
        ? [{ text: agentStatusLabel(run.status), tone: agentStatusTone(run.status) }]
        : undefined,
    }
  })
}

/** Foreground runs with tab_open whose agent view is actually open in the layout. */
export function agentRunsToRestoreInLayout(
  runs: AgentRunSummary[],
  workspaceId: string,
  openViewIds: readonly string[],
): { restore: AgentRunSummary[]; stale: AgentRunSummary[] } {
  const open = new Set(openViewIds)
  const { here } = agentRunsForWorkspace(runs, workspaceId)
  const restore: AgentRunSummary[] = []
  const stale: AgentRunSummary[] = []
  for (const item of here) {
    const viewId = item.view_id?.trim() ?? ''
    if (viewId && open.has(viewId)) restore.push(item)
    else stale.push(item)
  }
  return { restore, stale }
}

/** Open tabs for this workspace, and open tabs that belong somewhere else. */
export function agentRunsForWorkspace(runs: AgentRunSummary[], workspaceId: string) {
  const here: AgentRunSummary[] = []
  const elsewhere: AgentRunSummary[] = []
  for (const run of runs) {
    if (!run.tab_open) continue
    if (!run.workspace_id || run.workspace_id === workspaceId) here.push(run)
    else elsewhere.push(run)
  }
  return { here, elsewhere }
}
