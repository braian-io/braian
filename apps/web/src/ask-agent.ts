import { registerCommandRunner, type CommandTarget } from './command-registry'
import {
  agentContextForTable,
  type SelectedObject,
  type UiContextSnapshot,
} from './ui-context'

export const REQUEST_ASK_AGENT = 'braian:request-ask-agent'

export type AskAgentRequest = { context: UiContextSnapshot }

function commandObjects(target: CommandTarget): SelectedObject[] {
  const rows = Array.isArray(target.objects) ? target.objects : []
  const mapped = rows
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const record = row as Record<string, unknown>
      const id = String(record.id ?? '')
      if (!id) return null
      return {
        id,
        key: String(record.key ?? ''),
        name: String(record.name ?? ''),
        type: String(record.typeKey ?? record.type ?? ''),
        ...(record.version ? { version: String(record.version) } : {}),
      } satisfies SelectedObject
    })
    .filter((row): row is SelectedObject => row !== null)
  if (mapped.length > 0) return mapped
  if (target.objectId) {
    return [{ id: String(target.objectId), key: '', name: '', type: String(target.typeKey ?? '') }]
  }
  return []
}

/** Open compose with a pinned table snapshot (shell listens and must not auto-send). */
export function requestAskAgent(viewId: string, selection: SelectedObject[]) {
  const target = globalThis.window
  if (!viewId || selection.length === 0 || !target) return
  const context = agentContextForTable(viewId, selection)
  target.dispatchEvent(new CustomEvent<AskAgentRequest>(REQUEST_ASK_AGENT, { detail: { context } }))
}

let askAgentCommandRegistered = false

export function ensureAskAgentCommandRunner(): void {
  if (askAgentCommandRegistered || !globalThis.window) return
  askAgentCommandRegistered = true
  registerCommandRunner('table:ask-agent', (target) => {
    const viewId = String(target.viewId ?? '').trim()
    const selection = commandObjects(target)
    if (!viewId || selection.length === 0) return
    requestAskAgent(viewId, selection)
  })
}