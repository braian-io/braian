// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AttributeDefinitions } from './attribute-definitions'
import { copy } from './i18n'
import { SharedContextMenuHost } from './shared-context-menu'
import { bindCatalog } from './catalog-scope'

const mock = vi.hoisted(() => {
  const methods = { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }
  const use = (impl: (path: string, init?: { body?: unknown; params?: { path?: Record<string, string> } }) => unknown) => {
    for (const fn of Object.values(methods)) fn.mockReset().mockImplementation(impl)
  }
  const calls = () => Object.values(methods).flatMap((fn) => fn.mock.calls)
  return { methods, use, calls }
})

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api')
  return { ...actual, api: mock.methods }
})

const NUMBER = '018f0000-0000-7000-8000-000000000100'

const definitions = {
  attributes: [],
  types: [
    { id: 't-article', key: 'article', singular: { en: 'Article' }, attributes: ['a-weight', NUMBER] },
    { id: 't-supplier', key: 'supplier', singular: { en: 'Supplier' }, attributes: [] },
  ],
  structures: [
    {
      id: 's-food',
      key: 'food',
      labels: { en: 'Food' },
      groups: [{ id: 'g-cheese', key: 'cheese', labels: { en: 'Cheese' }, attributes: ['a-weight'] }],
      classes: [],
    },
  ],
  unit_families: [],
  value_lists: [],
}

const catalog = {
  attributes: [
    {
      id: '018f0000-0000-7000-8000-00000000a003',
      key: 'created_at',
      label: 'Created',
      kind: 'text',
      standard: true,
      flags: { standard: true },
      used_in: { objects: 3, types: [{ id: 't-article', key: 'article', label: 'Article', objects: 3 }], groups: [] },
    },
    {
      id: NUMBER,
      key: 'number',
      label: 'Number',
      kind: 'text',
      standard: true,
      flags: { required: true, standard: true },
      used_in: { objects: 3, types: [{ id: 't-article', key: 'article', label: 'Article', objects: 3 }], groups: [] },
    },
    {
      id: 'a-weight',
      key: 'gross_weight',
      label: 'Gross weight',
      kind: 'number',
      unit_family: { key: 'mass', label: 'mass' },
      standard: false,
      flags: { sortable: true },
      used_in: {
        objects: 1200,
        types: [{ id: 't-article', key: 'article', label: 'Article', objects: 1200 }],
        groups: [{ id: 'g-cheese', key: 'cheese', label: 'Cheese', structure_key: 'food', structure_label: 'Food', objects: 4 }],
      },
    },
  ],
}

function Host() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return (
    <QueryClientProvider client={client}>
      <SharedContextMenuHost />
      <AttributeDefinitions />
    </QueryClientProvider>
  )
}

describe('attribute definitions view', () => {
  beforeEach(() => {
    bindCatalog('product')
    mock.use((path, init) => {
      const bare = String(path).replace(/^\/v1\/catalogs\/[^/]+/, '/v1')
      if (bare === '/v1/definitions') return Promise.resolve(definitions)
      if (bare === '/v1/model/draft') return Promise.resolve({ count: 0, conflict: false, steps: [] })
      if (bare === '/v1/operations/{name}' && init?.params?.path?.name === 'model.list_attribute_definitions') return Promise.resolve(catalog)
      if (bare === '/v1/model/draft/steps') return Promise.resolve({ count: 1, steps: [] })
      return Promise.resolve({})
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('lists attributes, formats where they are used, and keeps standard attributes locked', async () => {
    render(<Host />)
    const rows = await screen.findAllByTestId('attribute-definition-row')
    expect(rows.map((row) => row.getAttribute('data-key'))).toEqual(['created_at', 'gross_weight', 'number'])
    expect(screen.getByText('Date and time')).toBeTruthy()
    const weight = rows.find((row) => row.getAttribute('data-key') === 'gross_weight')
    expect(weight?.querySelector('[data-testid="used-in"]')?.textContent).toBe('2 places')
    expect(weight?.querySelector('[data-testid="used-in"]')?.getAttribute('title')).toBe('Article (1,200), Food / Cheese (4)')
    expect(weight?.querySelector('[data-testid="used-in"]')?.getAttribute('data-objects')).toBe('1200')
    const created = rows.find((row) => row.getAttribute('data-key') === 'created_at')
    expect(created?.querySelector('[data-testid="used-in"]')?.textContent).toBe('1 place')
    expect(created?.querySelector('[data-testid="used-in"]')?.getAttribute('title')).toBe('Article (3)')

    const numberRow = rows.find((row) => row.getAttribute('data-key') === 'number') as HTMLElement
    fireEvent.contextMenu(numberRow)
    const menu = await screen.findByTestId('context-menu')
    expect(menu.textContent).toContain('Rename')
    expect(menu.textContent).not.toContain('Rename key')
    expect(menu.textContent).not.toContain('Delete')
    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('context-menu')).toBeNull())

    // Standard key is not editable via F2 (canEdit blocks it).
    numberRow.focus()
    fireEvent.keyDown(numberRow, { key: 'F2' })
    // First editable column is label — editor may open for label, not key.
    const editors = screen.queryAllByTestId(/^attr-key-/)
    // Key cells render as spans when not editing; standard key never becomes an enabled input.
    expect(editors.every((node) => node.tagName !== 'INPUT' || (node as HTMLInputElement).disabled)).toBe(true)
  })

  it('puts add to type in the draft from the keyboard', async () => {
    render(<Host />)
    const search = await screen.findByTestId('quick-filter')
    expect(screen.getAllByTestId('quick-filter')).toHaveLength(1)
    expect(screen.queryByTestId('attribute-search')).toBeNull()
    fireEvent.change(search, { target: { value: 'weight' } })
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    const row = await screen.findByTestId('attribute-definition-row')
    expect(row.getAttribute('data-key')).toBe('gross_weight')
    row.focus()
    fireEvent.keyDown(row, { key: 'ContextMenu' })
    const menu = await screen.findByTestId('context-menu')
    const addType = Array.from(menu.querySelectorAll('button')).find((button) =>
      (button.textContent ?? '').toLowerCase().includes('type'),
    )
    expect(addType).toBeTruthy()
    fireEvent.click(addType as HTMLButtonElement)
    const dialog = await screen.findByRole('dialog', { name: copy.addToType })
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
    const picker = await screen.findByTestId('add-to-type-search')
    fireEvent.change(picker, { target: { value: 'Supplier' } })
    fireEvent.keyDown(picker, { key: 'Enter' })

    await waitFor(() => {
      const posted = mock.methods.post.mock.calls.find((call) => call[0] === '/v1/model/commit')
      expect(posted?.[1]?.body).toEqual({
        base_revision: 0,
        operation: 'model.attach_attribute',
        args: { attribute: 'gross_weight', type: 'supplier' },
      })
    })
  })

  it('creates an attribute from the plus dialog', async () => {
    render(<Host />)
    await screen.findAllByTestId('attribute-definition-row')
    fireEvent.click(screen.getByRole('button', { name: /new attribute/i }))
    const dialog = await screen.findByRole('dialog', { name: copy.newAttribute })
    fireEvent.change(within(dialog).getByRole('textbox', { name: copy.name }), { target: { value: 'Colour' } })
    fireEvent.click(within(dialog).getByTestId('create-object'))
    await waitFor(() => {
      const posted = mock.methods.post.mock.calls.find((call) => call[0] === '/v1/model/commit')
      expect(posted?.[1]?.body).toEqual({
        base_revision: 0,
        operation: 'model.create_attribute',
        args: { key: 'colour', label: 'Colour', kind: 'text' },
      })
    })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: copy.newAttribute })).toBeNull())
  })
})
