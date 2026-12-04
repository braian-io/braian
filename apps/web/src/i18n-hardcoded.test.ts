import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { en } from './messages/en'
import { i18nAllowExact } from './i18n-allowlist'
import { shortcuts } from './shortcuts'

const root = new URL('.', import.meta.url).pathname
const props = new Set(['aria-label', 'title', 'placeholder', 'label', 'alt'])
const allowed = new Set<string>(i18nAllowExact)

function filesUnder(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...filesUnder(path))
    else if (name.endsWith('.tsx') && !name.endsWith('.test.tsx')) out.push(path)
  }
  return out
}

function visible(text: string): string | null {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  if (trimmed.length < 2) return null
  if (!/[A-Za-z\u00C5\u00C4\u00D6\u00E5\u00E4\u00F6]/.test(trimmed)) return null
  if (allowed.has(trimmed)) return null
  return trimmed
}

describe('hardcoded UI strings', () => {
  it('rejects JSX text and common props that are not in the catalogs', () => {
    const hits: string[] = []
    for (const file of filesUnder(root)) {
      if (file.includes('/messages/')) continue
      const text = readFileSync(file, 'utf8')
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line
      const lineText = (node: ts.Node) => text.split(/\r?\n/)[lineOf(node)] ?? ''
      const report = (node: ts.Node, kind: string, value: string) => {
        if (lineText(node).includes('i18n-allow')) return
        const shown = visible(value)
        if (!shown) return
        if (shown.includes('{') && shown.includes('}') && /background|color-mix|box-shadow/.test(shown)) return
        const relative = file.slice(root.length)
        hits.push(`${relative}:${lineOf(node) + 1} ${kind} ${shown}`)
      }
      const visit = (node: ts.Node) => {
        if (ts.isJsxText(node)) report(node, 'text', node.text)
        else if (ts.isJsxAttribute(node) && node.initializer) {
          const name = node.name.getText(source)
          if (props.has(name)) {
            if (ts.isStringLiteral(node.initializer)) report(node, name, node.initializer.text)
            else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
              const expr = node.initializer.expression
              if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) report(expr, name, expr.text)
            }
          }
        } else if (ts.isJsxExpression(node) && node.expression) {
          const expr = node.expression
          if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) report(expr, 'text', expr.text)
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    expect(hits).toEqual([])
  })

  it('keeps shortcut descriptions aligned with the English catalog', () => {
    for (const item of shortcuts) {
      if (!item.copyKey) continue
      const raw = en[item.copyKey]
      expect(typeof raw, item.id).toBe('string')
      const text = item.copyValue ? String(raw).replaceAll('{n}', item.copyValue) : String(raw)
      expect(text, item.id).toBe(item.description)
    }
  })
})
