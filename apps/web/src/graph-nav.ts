import { copy } from './i18n'
import { nodeRadius, type NodeKind } from './graph-scene'
import type { RegistryCommand } from './command-registry'

export type SpatialDirection = 'up' | 'down' | 'left' | 'right'

export type SpatialNode = { id: string; x?: number | null; y?: number | null; kind: NodeKind; typeKey?: string }

/**
 * The nearest node in that direction.
 * Candidates inside a 90° cone around the arrow win; the closest one by
 * straight-line distance is the move. If nothing sits in the cone, the
 * closest node in the open half-plane is the fallback. A node behind the
 * arrow is never chosen.
 */
export function spatialNeighbor(
  nodes: SpatialNode[],
  hidden: Set<string>,
  current: string,
  direction: SpatialDirection,
  isHidden: (hidden: Set<string>, node: SpatialNode) => boolean = () => false,
) {
  const visible = nodes.filter((node) => !isHidden(hidden, node) && node.x != null && node.y != null)
  const self = visible.find((node) => node.id === current)
  if (!self || self.x == null || self.y == null) return current
  const cone: Array<{ id: string; dist: number }> = []
  const half: Array<{ id: string; dist: number }> = []
  for (const node of visible) {
    if (node.id === self.id || node.x == null || node.y == null) continue
    const dx = node.x - self.x
    const dy = node.y - self.y
    const forward = direction === 'right' ? dx : direction === 'left' ? -dx : direction === 'down' ? dy : -dy
    const lateral = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx)
    if (forward <= 0.5) continue
    const dist = Math.hypot(dx, dy)
    const step = { id: node.id, dist }
    half.push(step)
    if (forward >= lateral) cone.push(step)
  }
  const pool = cone.length > 0 ? cone : half
  if (pool.length === 0) return self.id
  pool.sort((left, right) => left.dist - right.dist || left.id.localeCompare(right.id))
  return pool[0]?.id ?? self.id
}

type Disc = { x: number; y: number; r: number }

/** A spot beside `neighbour` whose circle does not cover any occupied disc. */
export function placeNewNode(
  neighbour: Disc,
  occupied: Disc[],
  radius: number,
  preferredAngle: number,
): { x: number; y: number } {
  const gap = 28
  const base = neighbour.r + radius + gap
  const clear = (x: number, y: number) =>
    occupied.every((node) => {
      const dx = node.x - x
      const dy = node.y - y
      const need = node.r + radius + gap
      return dx * dx + dy * dy >= need * need
    })
  for (let ring = 0; ring < 8; ring += 1) {
    const dist = base + ring * (radius * 2 + gap)
    for (let step = 0; step < 24; step += 1) {
      const turn = Math.ceil(step / 2) * (Math.PI / 12)
      const angle = preferredAngle + (step % 2 === 0 ? 1 : -1) * turn
      const x = neighbour.x + Math.cos(angle) * dist
      const y = neighbour.y + Math.sin(angle) * dist
      if (clear(x, y)) return { x, y }
    }
  }
  const dist = base + 8 * (radius * 2 + gap)
  return {
    x: neighbour.x + Math.cos(preferredAngle + Math.PI / 2) * dist,
    y: neighbour.y + Math.sin(preferredAngle + Math.PI / 2) * dist,
  }
}

export function discOf(kind: NodeKind, degree: number, x: number, y: number): Disc {
  return { x, y, r: nodeRadius(kind, degree) }
}

export type RemovableEdge = { source: string; target: string; label: string; linkId?: string }

/** Direct object links between a peer node and the focus object. The hub itself has none. */
export function removableGraphLinks(nodeId: string, focusKey: string, edges: RemovableEdge[]) {
  if (!focusKey || !nodeId || nodeId === focusKey) return []
  const seen = new Set<string>()
  const links: Array<{ linkId: string; label: string }> = []
  for (const edge of edges) {
    if (!edge.linkId || seen.has(edge.linkId)) continue
    const touches = edge.source === nodeId || edge.target === nodeId
    const toFocus = edge.source === focusKey || edge.target === focusKey
    if (!touches || !toFocus) continue
    seen.add(edge.linkId)
    links.push({ linkId: edge.linkId, label: edge.label })
  }
  return links
}

export function graphRemoveItems(links: Array<{ linkId: string; label: string }>): RegistryCommand[] {
  return links.map((link) => ({
    id: `graph:remove-link:${link.linkId}`,
    title: links.length === 1 ? copy.removeLink : `${copy.removeLink} · ${link.label}`,
    contexts: ['graph-node'],
    group: 'object',
    palette: false,
    danger: true,
  }))
}
