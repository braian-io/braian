import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { commandsForContext, paletteCommandsFromRegistry } from './command-registry'
import { defaultHiddenLegendIds } from './graph-scene'
import { copy } from './i18n'
import { en } from './messages/en'
import { sv } from './messages/sv'
import { detailProposalBarLabel, tableProposalBarLabel } from './object-draft-bar'

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'styles.css'), 'utf8')

function rule(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`))
  return match?.[1] ?? ''
}

describe('Track D review empty state and proposal copy', () => {
  it('asks to select a proposal when the list is not empty', () => {
    expect(en.proposalSelect).toBe('Select a proposal to review.')
    expect(sv.proposalSelect.length).toBeGreaterThan(0)
    expect(sv.proposalSelect).not.toBe(en.proposalSelect)
    expect(en.noProposalsYet).toBe('No proposals yet.')
    expect(sv.noProposalsYet.length).toBeGreaterThan(0)
    expect(sv.noProposalsYet).not.toBe(en.noProposalsYet)
  })
})

describe('Track D context menu column actions', () => {
  const columnTarget = {
    objectId: 'object-1',
    column: 'name',
    columnHeader: 'Name',
    viewId: 'view-1',
    columnPrefsOverride: true,
  }

  it('keeps column and field commands off row and cell menus', () => {
    for (const context of ['row', 'cell'] as const) {
      const ids = commandsForContext(context, columnTarget).map((command) => command.id)
      expect(ids).not.toContain('columns:hide')
      expect(ids).not.toContain('columns:reset')
      expect(ids).not.toContain('column:move-left')
      expect(ids).not.toContain('column:move-right')
      expect(ids).not.toContain('fields:edit')
    }
  })

  it('keeps those commands on the column header menu and in Ctrl+K', () => {
    const header = commandsForContext('table-header', columnTarget).map((command) => command.id)
    expect(header).toEqual(expect.arrayContaining([
      'columns:hide',
      'columns:reset',
      'column:move-left',
      'column:move-right',
      'fields:edit',
    ]))
    const palette = paletteCommandsFromRegistry(columnTarget).map((command) => command.id)
    expect(palette).toEqual(expect.arrayContaining([
      'columns:hide',
      'columns:reset',
      'column:move-left',
      'column:move-right',
      'fields:edit',
    ]))
  })

  it('makes Move to group and Add to group immediately distinct', () => {
    expect(en.moveToGroup).toBe('Move to a different group…')
    expect(en.addObjectToGroup).toBe('Also add to a group…')
    expect(sv.moveToGroup.length).toBeGreaterThan(0)
    expect(sv.moveToGroup).not.toBe(en.moveToGroup)
    expect(sv.addObjectToGroup.length).toBeGreaterThan(0)
    expect(sv.addObjectToGroup).not.toBe(en.addObjectToGroup)
    expect(en.addToGroup).toBe('Add to group…')
  })
})

describe('Track D draft bar units', () => {
  it('names table rows and cell changes separately', () => {
    expect(tableProposalBarLabel(1, 3)).toBe('1 row · 3 changes')
    expect(tableProposalBarLabel(2, 1)).toBe('2 rows · 1 change')
    expect(detailProposalBarLabel(3, 'product')).toBe('3 changes in this product')
    expect(detailProposalBarLabel(1, 'product')).toBe('1 change in this product')
  })
})

describe('Track D graph value nodes', () => {
  it('hides Value nodes until the legend chip turns them on', () => {
    expect([...defaultHiddenLegendIds()]).toEqual(['value'])
  })
})

describe('Track D WCAG contrast and targets in styles.css', () => {
  it('puts --text on accent-dim chips instead of --accent', () => {
    for (const selector of ['.crumb', '.pending-chip', '.ai-badge', '.meta-chip.accent', '.state-mark']) {
      expect(rule(selector), selector).toMatch(/color:\s*var\(--text\)/)
      expect(rule(selector), selector).not.toMatch(/color:\s*var\(--accent\)/)
    }
    expect(css).not.toContain('Light --accent-dim is strong enough for accent text at >=4.5:1')
  })

  it('uses --text-2 for muted labels on selected, picked, and hovered rows', () => {
    expect(css).toMatch(/\.row\.selected[\s\S]{0,400}\.muted[\s\S]{0,80}var\(--text-2\)/)
  })

  it('uses --accent-hover for dark-theme accent text', () => {
    expect(rule('.dock-preview span')).toMatch(/color:\s*var\(--accent-hover\)/)
    expect(rule('.status-bar-action')).toMatch(/color:\s*var\(--accent-hover\)/)
    expect(rule('.table-select-all button')).toMatch(/color:\s*var\(--accent-hover\)/)
    expect(rule('.suggestion-count')).toMatch(/color:\s*var\(--accent-hover\)/)
  })

  it('darkens light-theme warn and info one step', () => {
    expect(css).toMatch(/:root\[data-theme='light'\][\s\S]*--info:\s*#026a9e/)
    expect(css).toMatch(/:root\[data-theme='light'\][\s\S]*--warn:\s*#945e00/)
  })

  it('gives Detail fields a 2px focus underline distinct from hover', () => {
    expect(css).toMatch(/\.field-card input:focus-visible[\s\S]{0,220}border-bottom-width:\s*2px/)
  })

  it('raises compact controls to at least 24px', () => {
    expect(rule('.choice-chip')).toMatch(/height:\s*24px/)
    expect(rule('.tab-x')).toMatch(/width:\s*24px/)
    expect(rule('.tab-x')).toMatch(/height:\s*24px/)
    expect(rule('button.agent-bg-indicator')).toMatch(/height:\s*24px/)
  })

  it('draws a single focus ring on allowed-trees checkboxes', () => {
    const block = rule("[data-testid='allowed-trees'] input[type='checkbox']:focus-visible")
    expect(block).toMatch(/outline:/)
    expect(block).not.toMatch(/box-shadow:/)
  })

  it('shows cell Saved at --text-sm', () => {
    expect(rule('.cell-save-note')).toMatch(/font-size:\s*var\(--text-sm/)
  })
})

describe('Track D copy used by the running UI', () => {
  it('exposes the new strings through copy', () => {
    expect(copy.proposalSelect).toBe(en.proposalSelect)
    expect(copy.moveToGroup).toBe(en.moveToGroup)
  })
})
