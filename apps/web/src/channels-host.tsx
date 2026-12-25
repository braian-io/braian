import { useEffect } from 'react'
import { registerCommandRunner } from './command-registry'
import { requestOpenChannelsTable } from './channels-runs'
import { readChannelActive } from './ui-context'

export function ChannelsHost() {
  useEffect(() => {
    const stops = [
      registerCommandRunner('channel:list', () => requestOpenChannelsTable()),
      registerCommandRunner('channel:new', () => requestOpenChannelsTable({ create: true })),
      registerCommandRunner('channel:open', (target) => {
        const id = String(target.channelId ?? readChannelActive()?.id ?? '')
        requestOpenChannelsTable(id ? { channelId: id } : {})
      }),
      registerCommandRunner('channel:evaluate', (target) => {
        const id = String(target.channelId ?? readChannelActive()?.id ?? '')
        if (!id) {
          requestOpenChannelsTable()
          return
        }
        requestOpenChannelsTable({ channelId: id, evaluate: true })
      }),
      registerCommandRunner('channel:delete', (target) => {
        const id = String(target.channelId ?? readChannelActive()?.id ?? '')
        requestOpenChannelsTable(id ? { channelId: id, remove: true } : {})
      }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])
  return null
}
