// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'
import { copy } from './i18n'
import { LinkCreateDialog, placeDialog, type LinkCreateRequest } from './link-create-dialog'
import { statusMessage } from './status-message'
import type { LinkSubmitResult } from './link-write'
import { resetWriteStatus, writeSettled, writeStatus } from './write-status'
import type { Json } from './api'

vi.mock('sonner', () => ({ toast: vi.fn() }))

const defs: Json = {
  attributes: [
    { id: 'sort-attr', key: 'sort_order', labels: { en: 'Sort order' }, kind: { type: 'number', integer: true } },
  ],
  types: [
    { id: 'type-article', key: 'article', kind: 'entity' },
    { id: 'type-product', key: 'product', kind: 'entity' },
    {
      id: 'link-articles',
      key: 'product_articles',
      kind: 'link',
      attributes: ['sort-attr'],
      link: {
        from_types: ['type-product'],
        to_types: ['type-article'],
        from_label: { labels: { en: 'Product' } },
        to_label: { labels: { en: 'Articles' } },
        from_cardinality: 'many',
        to_cardinality: 'one',
      },
    },
  ],
}

const source = { id: 'article-1', typeKey: 'article', key: 'ART-1', name: 'Mature cheddar' }
const target = { id: 'new-product', typeKey: 'product', key: 'PROD-NEW', name: 'New product' }

const get = vi.spyOn(api, 'get')
const patch = vi.spyOn(api, 'patch')

beforeEach(() => {
  vi.clearAllMocks()
  resetWriteStatus()
})

afterEach(() => {
  cleanup()
  resetWriteStatus()
})

function distanceFromCentre(
  point: { left: number; top: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  const centre = placeDialog(size, undefined, viewport)
  return Math.abs(point.left - centre.left) + Math.abs(point.top - centre.top)
}

describe('link create dialog ends and placement', () => {
  it('names both ends with the relation and never shows a UUID', () => {
    render(
      <LinkCreateDialog
        source={{ ...source, key: 'ART-CHOC-100', name: 'Dark chocolate 70% 100 g' }}
        target={{ id: 'supplier-1', typeKey: 'supplier', key: 'SUP-NORTH', name: 'Northmill Foods' }}
        defs={{
          ...defs,
          types: [
            ...(defs.types as Json[]),
            { id: 'type-supplier', key: 'supplier', kind: 'entity' },
            {
              id: 'link-supplier',
              key: 'supplier_articles',
              kind: 'link',
              link: {
                from_types: ['type-supplier'],
                to_types: ['type-article'],
                from_label: { labels: { en: 'Supplier' } },
                to_label: { labels: { en: 'Articles' } },
                from_cardinality: 'many',
                to_cardinality: 'one',
              },
            },
          ],
        }}
        onClose={() => undefined}
        onConfirm={async () => undefined}
      />,
    )
    const ends = screen.getByTestId('link-ends')
    expect(ends.textContent).toBe(
      'ART-CHOC-100 · Dark chocolate 70% 100 g — Supplier — SUP-NORTH · Northmill Foods',
    )
    expect(ends.textContent).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  })

  it('centres the graph dialog like Detail, without docking to a panel corner', () => {
    const viewport = { width: 1440, height: 900 }
    const size = { width: 640, height: 280 }
    const detail = placeDialog(size, undefined, viewport)
    expect(detail).toEqual({ left: 400, top: 310 })
    const graph = placeDialog(size, { left: 1284, top: 421, right: 1398, bottom: 487 }, viewport)
    expect(graph).toEqual(detail)
  })

  it('shifts a graph dialog minimally only when the clicked node would be covered', () => {
    const viewport = { width: 1440, height: 900 }
    const size = { width: 640, height: 280 }
    const avoid = { left: 500, top: 300, right: 700, bottom: 370 }
    const point = placeDialog(size, avoid, viewport)
    const box = { left: point.left, right: point.left + size.width, top: point.top, bottom: point.top + size.height }
    const overlaps = box.left < avoid.right && box.right > avoid.left && box.top < avoid.bottom && box.bottom > avoid.top
    expect(overlaps).toBe(false)
    expect(box.left).toBeGreaterThanOrEqual(24)
    expect(box.right).toBeLessThanOrEqual(1440 - 24)
    expect(box.top).toBeGreaterThanOrEqual(24)
    expect(box.bottom).toBeLessThanOrEqual(900 - 24)
    // The default left/right/below/above shifts are 312, 376, 72 and 286 pixels.
    expect(distanceFromCentre(point, size, viewport)).toBeLessThanOrEqual(72)
  })
})

describe('link create dialog validation', () => {
  it('keeps a non-numeric sort order in the dialog and does not write', async () => {
    const onConfirm = vi.fn(async () => undefined)
    render(
      <LinkCreateDialog source={source} target={target} defs={defs} onClose={() => undefined} onConfirm={onConfirm} />,
    )
    const field = screen.getByTestId('link-field-sort_order') as HTMLInputElement
    expect(field.inputMode).toBe('numeric')
    expect(field.getAttribute('data-kind')).toBe('number')
    fireEvent.change(field, { target: { value: 'test' } })
    fireEvent.click(screen.getByTestId('link-create-confirm'))
    await waitFor(() => expect(screen.getByTestId('link-field-error-sort_order').textContent).toBe(copy.linkFieldNumber))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByTestId('link-create-dialog')).toBeTruthy()
  })

  it('offers to retarget the existing link when the cardinality is full', async () => {
    const requests: LinkCreateRequest[] = []
    const result: LinkSubmitResult = {
      outcome: 'partial',
      created: [],
      failed: {
        body: { type: 'product_articles', from_id: 'new-product', to_id: 'article-1', values: {} },
        message: 'link type product_articles allows one link on that side',
        status: 409,
        code: 'link_cardinality',
      },
    }
    get.mockImplementation(async (path) => {
      if (path === '/v1/links') {
        return [{ link_type: 'product_articles', links: [{ id: 'old-link', peer_id: 'old-product' }] }] as never
      }
      return { version: 3 } as never
    })
    patch.mockResolvedValue({ version: 4 } as never)
    const onClose = vi.fn()
    const onReplaced = vi.fn()
    render(
      <LinkCreateDialog
        source={source}
        target={target}
        defs={defs}
        onClose={onClose}
        onConfirm={async () => undefined}
        onConfirmMany={async (next) => {
          requests.push(...next)
          return result
        }}
        onReplaced={onReplaced}
      />,
    )
    fireEvent.click(screen.getByTestId('link-create-confirm'))
    const conflict = await screen.findByTestId('link-cardinality')
    expect(conflict.textContent).toContain('This article already has a product link')
    expect(screen.queryByTestId('link-create-confirm')).toBeNull()
    fireEvent.click(screen.getByTestId('link-replace'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(requests[0]).toMatchObject({ type: 'product_articles', fromId: 'new-product', toId: 'article-1' })
    expect(patch).toHaveBeenCalledWith('/v1/links/{id}', {
      params: { path: { id: 'old-link' }, header: { 'If-Match': 3 } },
      body: { from_id: 'new-product', to_id: 'article-1', values: {} },
    })
    expect(onReplaced).toHaveBeenCalledTimes(1)
  })

  it('re-validates the current draft and replaces with the values on screen', async () => {
    const result: LinkSubmitResult = {
      outcome: 'partial',
      created: [],
      failed: {
        body: {
          type: 'product_articles',
          from_id: 'new-product',
          to_id: 'article-1',
          values: { sort_order: { value: '5' } },
        },
        message: 'link type product_articles allows one link on that side',
        status: 422,
        code: 'link_cardinality',
      },
    }
    get.mockImplementation(async (path) => {
      if (path === '/v1/links') {
        return [{ link_type: 'product_articles', links: [{ id: 'old-link', peer_id: 'old-product' }] }] as never
      }
      return { version: 3 } as never
    })
    patch.mockResolvedValue({ version: 4 } as never)
    const onClose = vi.fn()
    const onReplaced = vi.fn()
    render(
      <LinkCreateDialog
        source={source}
        target={target}
        defs={defs}
        onClose={onClose}
        onConfirm={async () => undefined}
        onConfirmMany={async () => result}
        onReplaced={onReplaced}
      />,
    )
    const field = screen.getByTestId('link-field-sort_order') as HTMLInputElement
    fireEvent.change(field, { target: { value: '5' } })
    fireEvent.click(screen.getByTestId('link-create-confirm'))
    await screen.findByTestId('link-cardinality')

    fireEvent.change(field, { target: { value: 'test' } })
    await waitFor(() => expect((screen.getByTestId('link-replace') as HTMLButtonElement).disabled).toBe(true))
    expect(screen.getByTestId('link-field-error-sort_order').textContent).toBe(copy.linkFieldNumber)
    fireEvent.click(screen.getByTestId('link-replace'))
    expect(patch).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: '7' } })
    await waitFor(() => expect((screen.getByTestId('link-replace') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByTestId('link-replace'))
    await waitFor(() => expect(onReplaced).toHaveBeenCalledTimes(1))
    expect(patch).toHaveBeenCalledWith('/v1/links/{id}', {
      params: { path: { id: 'old-link' }, header: { 'If-Match': 3 } },
      body: { from_id: 'new-product', to_id: 'article-1', values: { sort_order: { value: '7' } } },
    })
    expect(onReplaced.mock.calls[0]?.[0]).toMatchObject({
      fromId: 'new-product',
      toId: 'article-1',
      values: { sort_order: { value: '7' } },
    })
    expect(onClose).toHaveBeenCalled()
  })

  it('asks before linking several rows to one object', async () => {
    const targets = [
      target,
      { id: 'new-product-2', typeKey: 'product', key: 'PROD-2', name: 'Second product' },
    ]
    const onConfirmMany = vi.fn(async () => ({ outcome: 'created', created: [], filed: 0 } as LinkSubmitResult))
    render(
      <LinkCreateDialog
        source={source}
        target={target}
        targets={targets}
        defs={defs}
        onClose={() => undefined}
        onConfirm={async () => undefined}
        onConfirmMany={onConfirmMany}
      />,
    )
    fireEvent.click(screen.getByTestId('link-create-confirm'))
    expect(screen.getByTestId('bulk-write-impact').textContent).toContain('2 products')
    expect(onConfirmMany).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByTestId('bulk-write-confirm')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('bulk-write-confirm')).toBeNull()
    fireEvent.click(screen.getByTestId('link-create-confirm'))
    fireEvent.click(screen.getByTestId('bulk-write-confirm-button'))
    await waitFor(() => expect(onConfirmMany).toHaveBeenCalledTimes(1))
  })

  it('keeps a handled cardinality failure out of the status footer', async () => {
    const result: LinkSubmitResult = {
      outcome: 'partial',
      created: [],
      failed: {
        body: { type: 'product_articles', from_id: 'new-product', to_id: 'article-1', values: {} },
        message: 'link type product_articles allows one link on that side',
        status: 422,
        code: 'link_cardinality',
      },
    }
    get.mockImplementation(async (path) => {
      if (path === '/v1/links') {
        return [{ link_type: 'product_articles', links: [{ id: 'old-link', peer_id: 'old-product' }] }] as never
      }
      return { version: 3 } as never
    })
    render(
      <LinkCreateDialog
        source={source}
        target={target}
        defs={defs}
        onClose={() => undefined}
        onConfirm={async () => undefined}
        onConfirmMany={async () => result}
      />,
    )
    writeSettled('422 Unprocessable Entity')
    expect(writeStatus().error).toBe('422 Unprocessable Entity')
    fireEvent.click(screen.getByTestId('link-create-confirm'))
    await screen.findByTestId('link-cardinality')
    await waitFor(() => expect(writeStatus().error).toBeNull())
    expect(statusMessage(
      { saving: false, online: true, live: 'open', saveError: writeStatus().error, locked: false, update: null },
      { reconnecting: '', saving: '', saveFailed: copy.saveFailed, locked: '' },
    )).toBeNull()

    writeSettled('500 Internal Server Error')
    expect(statusMessage(
      { saving: false, online: true, live: 'open', saveError: writeStatus().error, locked: false, update: null },
      { reconnecting: '', saving: '', saveFailed: copy.saveFailed, locked: '' },
    )).toMatchObject({ kind: 'error', text: 'Save failed: 500 Internal Server Error' })
  })
})
