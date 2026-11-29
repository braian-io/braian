// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Json } from './api'
import { AddToGroupFlow } from './add-to-group-flow'

const mock = vi.hoisted(() => ({
  patch: vi.fn(),
  get: vi.fn(),
  invalidate: vi.fn(),
}))

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api')
  return {
    ...actual,
    api: {
      get: mock.get,
      patch: mock.patch,
      post: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
    },
  }
})

vi.mock('./object-write', () => ({
  applyObjectWrite: vi.fn(),
}))

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: mock.invalidate }),
  }
})

const defs: Json = {
  structures: [{
    id: 'structure-food',
    key: 'food',
    groups: [{ key: 'cheese' }, { key: 'bread' }],
  }],
  types: [{ key: 'product', kind: 'entity', plural: { en: 'Products' }, structures: ['structure-food'] }],
}

beforeEach(() => {
  mock.patch.mockReset()
  mock.get.mockReset()
  mock.invalidate.mockReset()
  mock.get.mockResolvedValue({ version: 3 })
  mock.patch.mockImplementation(async (_path: string, init: { params: { path: { id: string } } }) => ({
    id: init.params.path.id,
    version: 4,
    groups: { food: 'cheese' },
  }))
})

afterEach(() => cleanup())

describe('add to group flow', () => {
  it('writes one row without a bulk confirm', async () => {
    const onClose = vi.fn()
    render(
      <AddToGroupFlow
        open
        ids={['a']}
        typeKeys={['product']}
        defs={defs}
        knownVersions={[{ id: 'a', version: '3' }]}
        onClose={onClose}
      />,
    )
    fireEvent.click(screen.getByTestId('add-to-group-apply'))
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(screen.queryByTestId('bulk-write-confirm')).toBeNull()
    expect(mock.patch).toHaveBeenCalledTimes(1)
  })

  it('asks before writing several rows and cancels without patching', async () => {
    const onClose = vi.fn()
    render(
      <AddToGroupFlow
        open
        ids={['a', 'b']}
        typeKeys={['product', 'product']}
        defs={defs}
        knownVersions={[{ id: 'a', version: '1' }, { id: 'b', version: '2' }]}
        onClose={onClose}
      />,
    )
    fireEvent.click(screen.getByTestId('add-to-group-apply'))
    expect(screen.getByTestId('bulk-write-impact').textContent).toBe('Add 2 products to cheese?')
    fireEvent.click(within(screen.getByTestId('bulk-write-confirm')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('bulk-write-confirm')).toBeNull()
    expect(mock.patch).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('add-to-group-apply'))
    fireEvent.click(screen.getByTestId('bulk-write-confirm-button'))
    await waitFor(() => expect(mock.patch).toHaveBeenCalledTimes(2))
  })
})