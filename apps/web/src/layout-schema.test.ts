import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Dir, LayoutDoc, Node } from './layout'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')

const LAYOUT_DOC_KEYS = ['id', 'title', 'layout', 'focus', 'zoom', 'createdBy'] as const

type LayoutDocKey = (typeof LAYOUT_DOC_KEYS)[number]
type AssertNever<T extends never> = T
type _extra = AssertNever<Exclude<LayoutDocKey, keyof LayoutDoc>>
type _missing = AssertNever<Exclude<keyof LayoutDoc, LayoutDocKey>>

function assertStrictNode(node: Node): void {
  if (node.type === 'tabs') {
    expect(node.views.every((id) => id.length > 0)).toBe(true)
    if (node.views.length === 0) expect(node.active).toBe(0)
    else expect(node.active).toBeLessThan(node.views.length)
    return
  }
  expect(node.dir === 'horizontal' || node.dir === 'vertical').toBe(true)
  expect(node.children.length).toBeGreaterThanOrEqual(2)
  expect(node.ratios).toHaveLength(node.children.length)
  const sum = node.ratios.reduce((total, ratio) => total + ratio, 0)
  expect(Math.abs(sum - 1)).toBeLessThan(1e-3)
  for (const child of node.children) assertStrictNode(child)
}

function parseNode(value: unknown): Node {
  expect(value && typeof value === 'object' && !Array.isArray(value)).toBe(true)
  const record = value as Record<string, unknown>
  if (record.type === 'tabs') {
    expect(Array.isArray(record.views)).toBe(true)
    const views = record.views as unknown[]
    expect(views.every((id) => typeof id === 'string')).toBe(true)
    expect(typeof record.active).toBe('number')
    const node: Node = {
      type: 'tabs',
      views: views as string[],
      active: record.active as number,
    }
    assertStrictNode(node)
    return node
  }
  expect(record.type).toBe('split')
  expect(record.dir === 'horizontal' || record.dir === 'vertical').toBe(true)
  expect(Array.isArray(record.ratios)).toBe(true)
  expect(Array.isArray(record.children)).toBe(true)
  const node: Node = {
    type: 'split',
    dir: record.dir as Dir,
    ratios: record.ratios as number[],
    children: (record.children as unknown[]).map(parseNode),
  }
  assertStrictNode(node)
  return node
}

function parseLayoutDoc(value: unknown): LayoutDoc {
  expect(value && typeof value === 'object' && !Array.isArray(value)).toBe(true)
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  const allowed = new Set<string>(LAYOUT_DOC_KEYS)
  for (const key of keys) expect(allowed.has(key)).toBe(true)
  expect(typeof record.id).toBe('string')
  expect(typeof record.title).toBe('string')
  const doc: LayoutDoc = {
    id: record.id as string,
    title: record.title as string,
    layout: parseNode(record.layout),
  }
  if (typeof record.focus === 'string') doc.focus = record.focus
  if (typeof record.zoom === 'string') doc.zoom = record.zoom
  if (typeof record.createdBy === 'string') doc.createdBy = record.createdBy
  return doc
}

describe('LayoutDoc schema', () => {
  it('round-trips the shared example and matches the web LayoutDoc keys', () => {
    const example = JSON.parse(readFileSync(join(root, 'schemas/layout/layout-doc.example.json'), 'utf8')) as unknown
    const doc = parseLayoutDoc(example)
    expect(JSON.parse(JSON.stringify(doc))).toEqual(example)
    expect(doc.id).toBe('018f2000-0000-7000-8000-000000000003')
    expect(doc.focus).toBe('table')
    expect(doc.createdBy).toBe('018f2000-0000-7000-8000-000000000001')

    const schema = JSON.parse(readFileSync(join(root, 'schemas/layout/layout-doc.schema.json'), 'utf8')) as {
      properties: Record<string, unknown>
      required: string[]
      additionalProperties: boolean
    }
    expect(Object.keys(schema.properties).sort()).toEqual([...LAYOUT_DOC_KEYS].sort())
    expect(schema.required.sort()).toEqual(['id', 'layout', 'title'])
    expect(schema.additionalProperties).toBe(false)
  })
})
