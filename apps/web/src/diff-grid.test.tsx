// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { copy } from './i18n'
import { DiffGridCell, StruckValue } from './diff-grid'

afterEach(() => cleanup())

describe('DiffGridCell', () => {
  it('shows the previous value in the cell when a value changed', () => {
    render(<DiffGridCell cell={{ value: 'Cable 5m', before: 'Cable 3m', state: 'changed' }} />)
    expect(screen.getByText('Cable 3m').className).toContain('diff-old')
    expect(screen.getByText('Cable 5m').className).toContain('diff-new')
    expect(document.querySelector('[data-cell-state="changed"]')).toBeTruthy()
  })

  it('marks a new cell and an error without hiding the error text', () => {
    const { rerender } = render(<DiffGridCell cell={{ value: 'Lamp', state: 'new' }} />)
    expect(document.querySelector('.import-cell.new')?.textContent).toBe('Lamp')
    rerender(<DiffGridCell cell={{ value: '??', state: 'error', error: { code: 'invalid_decimal', message: 'Not a number' } }} />)
    const cell = document.querySelector('.import-cell.error')
    expect(cell?.textContent).toBe('??')
    expect(cell?.getAttribute('title')).toBe(copy.importErrorInvalidNumber)
  })

  it('keeps an editor in place of the diff while the cell is being edited', () => {
    render(
      <DiffGridCell cell={{ value: 'Cable 5m', before: 'Cable 3m', state: 'changed' }}>
        <input aria-label="Name" defaultValue="Cable 5m" />
      </DiffGridCell>,
    )
    expect(screen.getByLabelText('Name')).toBeTruthy()
    expect(document.querySelector('.diff-old')).toBeNull()
  })
})

describe('StruckValue', () => {
  it('uses the caller arrow between the two values', () => {
    render(<StruckValue before="Old" after="New" arrow=" -> " />)
    expect(document.body.textContent).toContain('Old')
    expect(document.body.textContent).toContain(' -> ')
    expect(document.body.textContent).toContain('New')
  })
})
