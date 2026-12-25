import { describe, expect, it } from 'vitest'
import { paletteCommandsFromRegistry } from './command-registry'
import { copy } from './i18n'
import { registryPaletteRows } from './palette-registry-rows'

describe('activity commands', () => {
  it('lists Open my activity in Ctrl+K', () => {
    const ids = paletteCommandsFromRegistry({}).map((command) => command.id)
    expect(ids).toContain('activity:open')
    const rows = registryPaletteRows({})
    expect(rows.map((row) => row.id)).toContain('activity:open')
    expect(rows.find((row) => row.id === 'activity:open')?.title).toBe(copy.openMyActivity)
  })
})
