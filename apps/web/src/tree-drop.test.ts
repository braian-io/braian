import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Json } from './api'
import {
  commitTreeDrop,
  treeDropDecision,
  treeDropGroups,
  treeDropNeedsConfirm,
  typeFitsStructure,
} from './tree-drop'

const mock = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}))

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api')
  return { ...actual, api: mock }
})

const food = { id: 'structure-food', key: 'food' }
const channel = { id: 'structure-channel', key: 'channel' }

const defs: Json = {
  types: [
    {
      key: 'product',
      kind: 'entity',
      plural: { en: 'Products' },
      structures: ['structure-food'],
    },
    {
      key: 'article',
      kind: 'entity',
      plural: { en: 'Articles' },
      structures: ['food'],
    },
    { key: 'supplier', kind: 'entity', plural: { en: 'Suppliers' }, structures: [] },
    { key: 'legacy', kind: 'entity', plural: { en: 'Legacy' } },
    { key: 'product_articles', kind: 'link', plural: { en: 'Products' } },
  ],
}

const base = {
  loading: false,
  defs,
  structureId: food.id,
  structureKey: food.key,
  structureLabel: 'Food',
  groupKey: 'cheese',
  groupLabel: 'Cheese',
}

beforeEach(() => {
  mock.get.mockReset()
  mock.post.mockReset()
  mock.put.mockReset()
  mock.patch.mockReset()
  mock.delete.mockReset()
})

describe('tree drop decision', () => {
  it('places one row with no confirm, and asks only when several rows drop', () => {
    const one = treeDropDecision({ ...base, draggedTypes: ['product'], mode: 'add' })
    expect(one).toEqual({
      accept: true,
      mode: 'add',
      hint: 'Add to Cheese',
      confirm: null,
      groups: { food: { add: 'cheese' } },
    })
    expect(treeDropNeedsConfirm(1)).toBe(false)
    const many = treeDropDecision({ ...base, draggedTypes: ['product', 'product'], mode: 'add' })
    expect(many.accept).toBe(true)
    if (many.accept) {
      expect(many.hint).toBe('Add 2 products to Cheese')
      expect(many.confirm).toBe('Add 2 products to Cheese?')
      expect(many.groups).toEqual({ food: { add: 'cheese' } })
    }
  })

  it('shows Move when shift is held and replaces the group while add keeps the others', () => {
    const added = treeDropDecision({ ...base, draggedTypes: ['product'], mode: 'add' })
    const moved = treeDropDecision({ ...base, draggedTypes: ['product', 'product'], mode: 'move' })
    expect(added.accept && moved.accept).toBe(true)
    if (added.accept && moved.accept) {
      expect(moved.hint).toBe('Move 2 products to Cheese')
      expect(moved.confirm).toBe('Move 2 products to Cheese?')
      expect(added.groups).toEqual(treeDropGroups('food', 'cheese', 'add'))
      expect(moved.groups).toEqual(treeDropGroups('food', 'cheese', 'move'))
      expect(moved.groups).toEqual({ food: 'cheese' })
      expect(added.groups).toEqual({ food: { add: 'cheese' } })
    }
    expect(treeDropGroups('food', 'unplaced', 'add')).toEqual({ food: null })
    expect(treeDropGroups('food', 'unplaced', 'move')).toEqual({ food: null })
  })

  it('accepts a type by structure id or key, and a type with no structure limit', () => {
    expect(typeFitsStructure(defs, 'product', food)).toBe(true)
    expect(typeFitsStructure(defs, 'article', food)).toBe(true)
    expect(typeFitsStructure(defs, 'legacy', channel)).toBe(true)
    expect(treeDropDecision({ ...base, draggedTypes: ['legacy'], mode: 'move' }).accept).toBe(true)
  })

  it('refuses a type that cannot belong in the structure and writes nothing', () => {
    expect(typeFitsStructure(defs, 'supplier', food)).toBe(false)
    expect(typeFitsStructure(defs, 'product_articles', food)).toBe(false)
    expect(typeFitsStructure(defs, 'product', channel)).toBe(false)
    const denied = treeDropDecision({
      ...base,
      draggedTypes: ['product', 'supplier'],
      mode: 'add',
    })
    expect(denied).toEqual({
      accept: false,
      reason: 'denied',
      hint: "Suppliers can't be placed in Food",
    })
    expect(treeDropDecision({ ...base, draggedTypes: [], mode: 'add' })).toMatchObject({
      accept: false,
      reason: 'denied',
    })
  })

  it('refuses every row while definitions are still loading', () => {
    expect(treeDropDecision({
      ...base,
      loading: true,
      defs: undefined,
      draggedTypes: ['product'],
      mode: 'add',
    })).toEqual({ accept: false, reason: 'loading', hint: 'Loading definitions…' })
    expect(treeDropDecision({
      ...base,
      loading: true,
      draggedTypes: ['product'],
      mode: 'add',
    }).accept).toBe(true)
  })
})

describe('tree drop write', () => {
  it('patches each object and keeps rows already written when one fails', async () => {
    mock.patch.mockImplementation(async (_path: string, init: { params: { path: { id: string } } }) => {
      if (init.params.path.id === 'b') throw new ApiError(409, 'version conflict', { detail: 'version conflict' })
      return { id: init.params.path.id, version: 5, groups: { food: 'cheese' } }
    })
    const result = await commitTreeDrop({
      targets: [{ id: 'a', version: 1 }, { id: 'b', version: 1 }, { id: 'c', version: 2 }],
      groups: treeDropGroups('food', 'cheese', 'move'),
    })
    expect(mock.patch).toHaveBeenCalledTimes(3)
    expect(result.applied).toEqual(['a', 'c'])
    expect(result.failed).toEqual([{ id: 'b', message: 'version conflict' }])
    expect(mock.post).not.toHaveBeenCalled()
  })

  it('writes the structure group with object patches and does not create a proposal', async () => {
    mock.patch.mockImplementation(async (_path: string, init: { params: { path: { id: string } } }) => ({
      id: init.params.path.id,
      version: 3,
      groups: { food: 'cheese' },
    }))
    const saved: string[] = []
    const groups = treeDropGroups('food', 'cheese', 'move')
    const result = await commitTreeDrop({
      targets: [{ id: 'a', version: 2 }, { id: 'b', version: 4 }],
      groups,
      onSaved: async (_body, id) => { saved.push(id) },
    })
    expect(result).toEqual({ applied: ['a', 'b'], failed: [] })
    expect(saved).toEqual(['a', 'b'])
    expect(mock.post).not.toHaveBeenCalled()
    expect(mock.patch).toHaveBeenNthCalledWith(1, '/v1/objects/{id}', {
      params: { path: { id: 'a' }, header: { 'If-Match': 2 } },
      body: { groups: { food: 'cheese' } },
    })
    expect(mock.patch).toHaveBeenNthCalledWith(2, '/v1/objects/{id}', {
      params: { path: { id: 'b' }, header: { 'If-Match': 4 } },
      body: { groups: { food: 'cheese' } },
    })
    const paths = mock.patch.mock.calls.map((call) => String(call[0]))
    expect(paths.every((path) => path === '/v1/objects/{id}')).toBe(true)
    expect(paths.some((path) => path.includes('mass_edit') || path.includes('/v1/bulk'))).toBe(false)
  })

  it('counts a filed proposal as a failure', async () => {
    mock.patch.mockResolvedValue({ proposal_id: 'prop-1', needs_approval: true })
    const result = await commitTreeDrop({
      targets: [{ id: 'a', version: 1 }],
      groups: { food: 'cheese' },
    })
    expect(result.applied).toEqual([])
    expect(result.failed).toEqual([{
      id: 'a',
      message: 'The change was filed as a proposal and was not saved.',
    }])
  })
})
