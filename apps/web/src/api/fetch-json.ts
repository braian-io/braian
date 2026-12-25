import { ApiError } from './client'
import { messageFromErrorBody } from '../write-error'

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/**
 * Same-origin JSON for routes that are not in the generated OpenAPI client
 * (`/v1/catalogs`, `/v1/workspace-templates`). Throws `ApiError` on failure.
 */
export async function fetchJson(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, { credentials: 'include', ...init })
  const body = await readBody(response)
  if (!response.ok) {
    const detail = messageFromErrorBody(body) || response.statusText || (typeof body === 'string' ? body : '')
    throw new ApiError(response.status, detail, body)
  }
  return body
}
