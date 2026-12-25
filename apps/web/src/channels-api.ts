import { ApiError } from './api'
import { scopePath } from './catalog-scope'
import {
  parseChannel,
  parseChannelList,
  parseFeedPage,
  parseObjectChannels,
  parseStatusPage,
  serializeDraft,
  type ChannelDraft,
  type ChannelFeedPage,
  type ChannelRecord,
  type ChannelStatusPage,
  type ObjectChannelRow,
} from './channels-model'

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return null
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

function problemDetail(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string') {
    return body.detail
  }
  return fallback
}

async function channelFetch(catalog: string, path: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
  const response = await fetch(scopePath(path, catalog), {
    ...init,
    headers,
    credentials: 'include',
  })
  const body = await readJson(response)
  if (!response.ok) {
    throw new ApiError(response.status, problemDetail(body, response.statusText), body)
  }
  return body
}

export async function listChannels(catalog: string): Promise<ChannelRecord[]> {
  return parseChannelList(await channelFetch(catalog, '/v1/channels'))
}

export async function getChannel(catalog: string, id: string): Promise<ChannelRecord> {
  const channel = parseChannel(await channelFetch(catalog, `/v1/channels/${id}`))
  if (!channel) throw new ApiError(500, 'channel', null)
  return channel
}

export async function saveChannel(catalog: string, draft: ChannelDraft): Promise<ChannelRecord> {
  const body = serializeDraft(draft)
  const path = draft.id ? `/v1/channels/${draft.id}` : '/v1/channels'
  const saved = parseChannel(await channelFetch(catalog, path, {
    method: draft.id ? 'PUT' : 'POST',
    body: JSON.stringify(draft.id ? { ...body, id: draft.id } : body),
  }))
  if (!saved) throw new ApiError(500, 'channel', null)
  return saved
}

export async function deleteChannel(catalog: string, id: string): Promise<void> {
  await channelFetch(catalog, `/v1/channels/${id}`, { method: 'DELETE' })
}

export async function evaluateChannel(catalog: string, id: string): Promise<ChannelStatusPage> {
  return parseStatusPage(await channelFetch(catalog, `/v1/channels/${id}/evaluate`, { method: 'POST' }))
}

export async function channelStatus(
  catalog: string,
  id: string,
  cursor?: string | null,
  signal?: AbortSignal,
): Promise<ChannelStatusPage> {
  const params = new URLSearchParams({ limit: '200' })
  if (cursor) params.set('cursor', cursor)
  return parseStatusPage(await channelFetch(catalog, `/v1/channels/${id}/status?${params}`, { signal }))
}

export async function channelFeed(catalog: string, key: string, signal?: AbortSignal): Promise<ChannelFeedPage> {
  const params = new URLSearchParams({ limit: '20' })
  return parseFeedPage(await channelFetch(catalog, `/v1/channels/${encodeURIComponent(key)}/feed?${params}`, { signal }))
}

export async function objectChannels(objectId: string): Promise<ObjectChannelRow[]> {
  return parseObjectChannels(await channelFetch('', `/v1/objects/${objectId}/channels`))
}
