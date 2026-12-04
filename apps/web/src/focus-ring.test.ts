import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

function rule(selector: string) {
  const start = css.indexOf(selector)
  const open = start < 0 ? -1 : css.indexOf('{', start)
  const close = open < 0 ? -1 : css.indexOf('}', open)
  if (start < 0 || open < 0 || close < 0) throw new Error(`missing rule for ${selector}`)
  return css.slice(open + 1, close)
}

const insetSelectors = [
  '.row:focus-visible',
  '.row .cell:focus-visible',
  '.tree:focus-visible',
  '.tree button:focus-visible',
  '.tree-row:focus-visible',
  '.standard-grid-row:focus-visible',
  '.standard-grid-cell:focus-visible',
]

describe('focus ring', () => {
  it('keeps a shared keyboard-only ring', () => {
    expect(rule(':focus')).toContain('outline: none')
    expect(rule(':focus-visible')).toContain('outline: 2px solid var(--accent)')
  })

  it('draws the ring inside rows, cells and trees', () => {
    for (const selector of insetSelectors) {
      const body = rule(selector)
      expect(body, selector).toContain('outline: 2px solid var(--accent)')
      expect(body, selector).toContain('outline-offset: -2px')
    }
  })

  it('does not hide keyboard focus on rows or arrow-navigated menu items', () => {
    expect(css).not.toMatch(/(?<!\.grid:focus-visible:has\(\.active-cell\) )\.row:focus(?:-visible)?[^{]*\{[^}]*outline:\s*none/)
    expect(css).not.toMatch(/\.standard-grid-row[^{]*:focus[^{]*\{[^}]*outline:\s*none/)
    expect(css).toMatch(
      /\.menu button:focus-visible,\s*\.menu \.menu-item:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent\)[^}]*outline-offset:\s*-2px/,
    )
    const highlighted = rule('.menu button[data-highlighted], .menu-item[data-highlighted]')
    expect(highlighted).toContain('background: var(--accent-dim)')
    expect(highlighted).not.toContain('outline')
  })

  it('does not stack a row ring on the active cell when the grid has keyboard focus', () => {
    expect(rule('.grid:focus-visible:has(.active-cell) .row:focus-visible')).toContain('outline: none')
    expect(rule('.grid:focus-visible:has(.active-cell) .row.selected:focus-visible')).toContain('outline: none')
  })

  it('puts the grid keyboard mark on the active cell', () => {
    expect(rule('.grid:focus-visible')).toContain('outline: none')
    const cell = rule('.grid:focus-visible .row.selected .cell.active-cell')
    expect(cell).toContain('box-shadow: inset 0 0 0 2px var(--accent)')
    expect(cell).not.toContain('var(--accent-hover)')
    // Focus alone (no selection yet) uses the same one-cell mark, not a row fill.
    const focusedCell = rule('.grid:focus-visible .row.active .cell.active-cell')
    expect(focusedCell).toContain('box-shadow: inset 0 0 0 2px var(--accent)')
    expect(focusedCell).not.toContain('var(--accent-hover)')

    const pointerHeader = rule('.grid:focus-within .head .cell.column-active .column-header-btn')
    expect(pointerHeader).toContain('color: var(--accent)')
    expect(pointerHeader).not.toContain('box-shadow')
    expect(pointerHeader).not.toContain('outline')

    const keyboardHeader = rule('.grid:focus-visible .head .cell.column-active')
    expect(keyboardHeader).toContain('box-shadow: inset 0 -2px 0 var(--accent)')
    expect(css).not.toMatch(/\.grid:focus-within\s*\{[^}]*outline/)
  })

  it('keeps the selected row on its fill and the ring on focus', () => {
    const selected = rule('.row.selected {')
    expect(selected).toContain('background: var(--accent-dim)')
    expect(selected).toContain('box-shadow: inset 3px 0 0 var(--accent)')
    expect(selected).not.toContain('outline')

    const focused = rule('.standard-grid-row:focus-visible')
    expect(focused).toContain('outline: 2px solid var(--accent)')
    expect(focused).not.toContain('background')
  })
})

describe('follow-up focus ring', () => {
  it('lets the active pane tab keep the shared keyboard ring', () => {
    expect(css).not.toMatch(/\.pane-tab\.active \.pane-tab-open:focus-visible[^{]*\{[^}]*outline:\s*none/)
    expect(css).not.toMatch(/\.pane-tab-open:focus-visible[^{]*\{[^}]*outline:\s*none/)
  })

  it('draws a high-contrast ring on graph nodes', () => {
    const ring = rule('.graph-focus-ring')
    expect(ring).toContain('border: 2px solid var(--text)')
    expect(ring).toContain('0 0 0 3px var(--bg)')
    expect(ring).toContain('0 0 0 6px var(--accent)')
  })

  it('keeps the strong accent ring on search focus, not on hover', () => {
    const hover = rule('.search-field:hover:not(:focus-within)')
    expect(hover).toContain('background: var(--hover)')
    expect(hover).not.toContain('0 0 0 2px var(--accent)')
    expect(hover).not.toContain('outline: none')

    const focus = rule('.search-field:focus-within')
    expect(focus).toContain('box-shadow: var(--inset), 0 0 0 2px var(--accent)')
  })
})
