import { describe, expect, it } from 'vitest'
import { graphRemoveItems, placeNewNode, removableGraphLinks, spatialNeighbor } from './graph-nav'

const at = (id: string, x: number, y: number) => ({ id, x, y, kind: 'object' as const })

describe('spatialNeighbor', () => {
  const nodes = [
    at('hub', 0, 0),
    at('near', 100, 10),
    at('far', 400, 0),
    at('behind', -80, 0),
    at('a-tie', 0, 50),
    at('b-tie', 0, 50),
  ]

  it('picks the nearest node inside the direction cone', () => {
    expect(spatialNeighbor(nodes, new Set(), 'hub', 'right')).toBe('near')
  })

  it('ignores nodes behind the current one', () => {
    expect(spatialNeighbor([at('hub', 0, 0), at('behind', -80, 0)], new Set(), 'hub', 'right')).toBe('hub')
  })

  it('breaks a distance tie by id', () => {
    expect(spatialNeighbor([at('hub', 0, 0), at('b-tie', 0, 40), at('a-tie', 0, 40)], new Set(), 'hub', 'down')).toBe('a-tie')
  })

  it('falls back to the nearest node in the open half-plane', () => {
    expect(spatialNeighbor([at('hub', 0, 0), at('steep', 10, 100)], new Set(), 'hub', 'right')).toBe('steep')
  })
})

describe('placeNewNode', () => {
  it('keeps a new disc clear of a value node on the preferred angle', () => {
    const neighbour = { x: 0, y: 0, r: 22 }
    const radius = 16
    const angle = 0
    const value = { x: neighbour.r + radius + 28, y: 0, r: 14 }
    const placed = placeNewNode(neighbour, [neighbour, value], radius, angle)
    const gap = 28
    for (const disc of [neighbour, value]) {
      const need = disc.r + radius + gap
      const dx = disc.x - placed.x
      const dy = disc.y - placed.y
      expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(need * need - 0.01)
    }
  })
})

describe('removableGraphLinks', () => {
  const edges = [
    { source: 'object:hub', target: 'object:peer', label: 'Articles', linkId: 'link-1' },
    { source: 'object:peer', target: 'object:other', label: 'Supplier', linkId: 'link-2' },
  ]

  it('offers nothing on the hub', () => {
    expect(removableGraphLinks('object:hub', 'object:hub', edges)).toEqual([])
  })

  it('offers the stored link between the peer and the hub', () => {
    expect(removableGraphLinks('object:peer', 'object:hub', edges)).toEqual([{ linkId: 'link-1', label: 'Articles' }])
    expect(graphRemoveItems([{ linkId: 'link-1', label: 'Articles' }]).map((item) => item.title)).toEqual(['Remove link'])
  })
})
