import { ApiError } from './api/client'
import { writeSettled } from './write-status'
import { copy } from './i18n'

export type WriteFieldError = {
  attribute?: string
  code?: string
  message: string
}

export type QuietWrite = {
  /** Status codes the caller already handled, typically an expected 404. */
  ignoreStatus?: readonly number[]
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function paramsOf(record: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  const params = record.params
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      if (value != null && String(value).trim()) out[key] = String(value)
    }
  }
  for (const key of ['attribute', 'max', 'min', 'length', 'type', 'row', 'count'] as const) {
    if (record[key] != null && out[key] == null) out[key] = String(record[key])
  }
  return out
}

function interpolate(template: string, params: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (_, key: string) => params[key] ?? '').replace(/\s+/g, ' ').trim()
}

/** Localized text for a known server `code`. Empty when the code is unknown. */
export function translateServerError(code: string, params: Record<string, string> = {}): string {
  if (!code) return ''
  const table = copy.serverErrors as Record<string, string>
  const template = table[code]
  if (!template) return ''
  const missing = [...template.matchAll(/\{([a-z_]+)\}/g)].some((match) => !params[match[1]])
  if (missing) return ''
  return interpolate(template, params)
}

function translatedFromRecord(record: Record<string, unknown>): string {
  return translateServerError(textOf(record.code), paramsOf(record))
}

function validationLines(errors: unknown): string[] {
  if (!Array.isArray(errors)) return []
  const lines: string[] = []
  for (const item of errors) {
    if (typeof item === 'string' && item.trim()) {
      lines.push(item.trim())
      continue
    }
    if (item && typeof item === 'object') {
      const row = item as Record<string, unknown>
      const translated = translatedFromRecord(row)
      const line = translated || textOf(row.message) || textOf(row.detail)
      if (line) lines.push(line)
    }
  }
  return lines
}

export function errorCodeFromBody(body: unknown): string {
  if (!body || typeof body !== 'object') return ''
  const record = body as Record<string, unknown>
  const code = textOf(record.code)
  if (code) return code
  const nested = record.error
  if (nested && typeof nested === 'object') return errorCodeFromBody(nested)
  return ''
}

export function fieldErrorsFromErrorBody(body: unknown): WriteFieldError[] {
  if (!body || typeof body !== 'object') return []
  const record = body as Record<string, unknown>
  if (!Array.isArray(record.errors)) return []
  const lines: WriteFieldError[] = []
  for (const item of record.errors) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const translated = translatedFromRecord(row)
    const message = translated || textOf(row.message) || textOf(row.detail)
    if (!message) continue
    const attribute = textOf(row.attribute)
    const code = textOf(row.code)
    lines.push({ ...(attribute ? { attribute } : {}), ...(code ? { code } : {}), message })
  }
  return lines
}

/** Human text from a problem+json body. Empty when the body has none. */
export function messageFromErrorBody(body: unknown): string {
  if (!body || typeof body !== 'object') return ''
  const record = body as Record<string, unknown>
  const code = textOf(record.code)
  const detail = textOf(record.detail)
  const lines = validationLines(record.errors)
  const firstLine = lines[0] ?? ''
  const firstError = Array.isArray(record.errors) ? record.errors[0] : undefined
  const firstCode = firstError && typeof firstError === 'object' ? textOf((firstError as Record<string, unknown>).code) : ''
  // A field code is more specific than a generic invalid_object problem.
  if (firstCode && translateServerError(firstCode) && firstLine) return firstLine
  if (code === 'view_forbidden') return copy.viewForbidden
  if (code === 'type_required') return copy.catalogTypeRequired
  if (code === 'bad_key') return copy.catalogKeyInvalid
  if (code === 'link_cardinality') return copy.linkCardinalityFailed
  if (code === 'link_rejected' && /allows one link|only one link/i.test(detail)) {
    return copy.linkCardinalityFailed
  }
  const translated = translatedFromRecord(record)
  if (translated) return translated
  // A generic validation detail hides the actual field or cardinality reason.
  if (detail && !(detail === 'the write failed validation' && firstLine)) return detail
  const nested = record.error
  if (nested && typeof nested === 'object') {
    const inner = messageFromErrorBody(nested)
    if (inner) return inner
    const message = textOf((nested as Record<string, unknown>).message)
    if (message) return message
  }
  const message = textOf(record.message)
  if (message) return message
  if (firstLine) return firstLine
  const definitions = record.definition_errors
  if (Array.isArray(definitions)) {
    const line = definitions.find((item) => typeof item === 'string' && item.trim())
    if (typeof line === 'string') return line.trim()
  }
  if (detail) return detail
  return ''
}

/**
 * Server message, else the status text stored on `ApiError`.
 * Null for an aborted request or a status the caller already handled.
 */
export function writeErrorMessage(error: unknown, quiet?: QuietWrite): string | null {
  if (isAbortError(error)) return null
  if (error instanceof ApiError) {
    if (quiet?.ignoreStatus?.includes(error.status)) return null
    const fromBody = messageFromErrorBody(error.body)
    if (fromBody) return fromBody
    const statusText = error.message.trim()
    if (statusText) return statusText
    return error.status ? `HTTP ${error.status}` : copy.writeFailed
  }
  if (error instanceof Error) {
    const message = error.message.trim()
    return message || copy.writeFailed
  }
  return copy.writeFailed
}

/** Record a failed write for the status bar. Returns the text, or null when suppressed. */
export function reportWriteError(error: unknown, quiet?: QuietWrite): string | null {
  const message = writeErrorMessage(error, quiet)
  if (!message) return null
  writeSettled(message)
  return message
}
