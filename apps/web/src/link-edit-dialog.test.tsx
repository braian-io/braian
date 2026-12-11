// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, type Json } from './api'
import { copy } from './i18n'
import { LinkEditDialog } from './link-edit-dialog'
import { resetWriteStatus } from './write-status'

vi.mock('sonner', () => ({ toast: vi.fn() }))

const defs: Json = {
  attributes: [
    { id: 'sort-attr', key: 'sort_order', labels: { en: 'Sort order' }, kind: { type: 'number', integer: true } },
  ],
  types: [
    {
      id: 'link-articles',
      key: 'product_articles',
      kind: 'link',
      attributes: ['sort-attr'],
      link: {
        from_types: ['product'],
        to_types: ['article'],
        from_cardinality: 'many',
        to_cardinality: 'one',
      },
    },
  ],
}

const patch = vi.spyOn(api, 'patch')

beforeEach(() => {
  vi.clearAllMocks()
  resetWriteStatus()
})

afterEach(() => {
  cleanup()
  resetWriteStatus()
})

describe('LinkEditDialog version conflicts', () => {
  it('shows the conflict note and adopts the stored values after a reload', async () => {
    const onSaved = vi.fn()
    const onClose = vi.fn()
    const conflict = new ApiError(412, 'version mismatch', { detail: 'version mismatch' })
    patch.mockRejectedValueOnce(conflict)
    const initial = {
      id: 'link-1',
      peer_key: 'ART-1',
      version: 2,
      sort_order: 3,
    }
    const { rerender } = render(
      <LinkEditDialog
        link={initial}
        linkType="product_articles"
        defs={defs}
        onClose={onClose}
        onSaved={onSaved}
      />,
    )
    const field = screen.getByTestId('link-field-sort_order') as HTMLInputElement
    fireEvent.change(field, { target: { value: '7' } })
    fireEvent.submit(document.querySelector('form.create-form')!)

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(onClose).not.toHaveBeenCalled()
    const error = await screen.findByTestId('link-edit-error')
    expect(error.textContent).toBe(copy.cellVersionConflict)
    expect(field.value).toBe('7')

    rerender(
      <LinkEditDialog
        link={{ ...initial, version: 3, sort_order: 9 }}
        linkType="product_articles"
        defs={defs}
        onClose={onClose}
        onSaved={onSaved}
      />,
    )
    await waitFor(() => expect(field.value).toBe('9'))
  })

  it('closes from the overlay after a version conflict without saving again', async () => {
    const onClose = vi.fn()
    const conflict = new ApiError(412, 'version mismatch', { detail: 'the edit overlaps a newer change' })
    patch.mockRejectedValueOnce(conflict)
    render(
      <LinkEditDialog
        link={{ id: 'link-1', peer_key: 'ART-1', version: 2, sort_order: 3 }}
        linkType="product_articles"
        defs={defs}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
    )
    const field = screen.getByTestId('link-field-sort_order') as HTMLInputElement
    fireEvent.change(field, { target: { value: '7' } })
    fireEvent.submit(document.querySelector('form.create-form')!)
    await screen.findByTestId('link-edit-error')
    fireEvent.click(screen.getByRole('button', { name: copy.cancel }))
    expect(onClose).toHaveBeenCalled()
    expect(patch).toHaveBeenCalledTimes(1)
  })
})