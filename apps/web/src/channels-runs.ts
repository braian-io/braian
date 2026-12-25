export const openChannelsTableEvent = 'braian-open-channels-table'

export type OpenChannelsDetail = {
  channelId?: string
  create?: boolean
  evaluate?: boolean
  remove?: boolean
}

let pending: OpenChannelsDetail | null = null

export function requestOpenChannelsTable(detail: OpenChannelsDetail = {}) {
  if (typeof window === 'undefined') return
  pending = detail
  window.dispatchEvent(new CustomEvent(openChannelsTableEvent, { detail }))
}

export function takePendingChannelsOpen(): OpenChannelsDetail | null {
  const next = pending
  pending = null
  return next
}
