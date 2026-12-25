import { describe, expect, it } from 'vitest'
import { commandsForContext, paletteCommandsFromRegistry } from './command-registry'
import { registryPaletteRows } from './palette-registry-rows'

describe('channel commands', () => {
  it('lists channel commands in Ctrl+K', () => {
    const ids = paletteCommandsFromRegistry({}).map((command) => command.id)
    expect(ids).toContain('channel:list')
    expect(ids).toContain('channel:new')
    const rows = registryPaletteRows({})
    expect(rows.map((row) => row.id)).toContain('channel:list')
    expect(rows.map((row) => row.id)).toContain('channel:new')
  })

  it('shows open, evaluate, and delete in the channel context menu', () => {
    const menu = commandsForContext('channel', { channelId: 'c1', channelName: 'Webshop' })
    expect(menu.map((command) => command.id)).toEqual(['channel:open', 'channel:evaluate', 'channel:delete'])
  })

  it('hides row actions until a channel is targeted', () => {
    expect(commandsForContext('channel', {}).map((command) => command.id)).not.toContain('channel:delete')
    expect(paletteCommandsFromRegistry({}).map((command) => command.id)).not.toContain('channel:evaluate')
  })
})
