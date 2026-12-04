import { copy } from './i18n'

export function humanizeLive(raw: string, typeName?: string): string {
  const text = raw.trim()
  if (!text.startsWith('{') && !text.startsWith('[')) {
    return text.includes('live') ? text : copy.liveLine.replace('{text}', text)
  }
  try {
    const event = JSON.parse(text) as Record<string, unknown>
    const op = typeof event.op === 'string' ? event.op : 'change'
    const key = typeof event.key === 'string' ? event.key : ''
    const kind = typeof event.type === 'string' ? event.type : ''
    const name = typeName?.trim()
    const withKey = (base: string) => `${base}${key ? ` ${key}` : ''}`
    if (op === 'create') return copy.liveCreated.replace('{subject}', withKey(name || kind || copy.liveObject))
    if (op === 'update') {
      const subject = name ? withKey(name) : key || kind || copy.liveAnObject
      return copy.liveUpdated.replace('{subject}', subject)
    }
    if (op === 'delete') {
      const subject = name ? withKey(name) : key || copy.liveAnObject
      return copy.liveRemoved.replace('{subject}', subject)
    }
    if (op === 'bulk_summary') {
      const count = typeof event.count === 'number' ? event.count : 0
      return copy.liveBulk.replace('{count}', String(count))
    }
    if (op === 'lagged') {
      const skipped = typeof event.skipped === 'number' ? event.skipped : 0
      return copy.liveSkipped.replace('{count}', String(skipped))
    }
    if (op === 'job') {
      const status = typeof event.status === 'string' ? event.status : 'running'
      const done = typeof event.done === 'number' ? event.done : 0
      const total = typeof event.total === 'number' ? event.total : 0
      return copy.liveJob.replace('{status}', status).replace('{done}', String(done)).replace('{total}', String(total))
    }
    if (op === 'import') return ''
    return copy.liveLine.replace('{text}', `${op}${key ? ` ${key}` : ''}`)
  } catch {
    return copy.liveLine.replace('{text}', text)
  }
}

export function liveOperation(raw: string): string {
  try {
    const event = JSON.parse(raw) as Record<string, unknown>
    return typeof event.op === 'string' ? event.op : ''
  } catch {
    return ''
  }
}

export function objectIdFromLive(raw: string): string | null {
  try {
    const event = JSON.parse(raw) as Record<string, unknown>
    if (event.op === 'import') return null
    const id = event.object_id ?? event.id
    return typeof id === 'string' ? id : null
  } catch {
    return null
  }
}
