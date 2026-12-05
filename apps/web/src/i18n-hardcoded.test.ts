import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { en } from './messages/en'
import { i18nAllowExact } from './i18n-allowlist'
import { shortcuts } from './shortcuts'

const root = new URL('.', import.meta.url).pathname
const props = new Set(['aria-label', 'title', 'placeholder', 'label', 'alt'])
const moduleKeys = new Set([
  'label',
  'title',
  'subtitle',
  'description',
  'placeholder',
  'ariaLabel',
  'message',
  'confirmText',
  'cancelText',
  'reason',
  'saveReason',
  'discardReason',
])
const reasonKeys = moduleKeys
const allowed = new Set<string>(i18nAllowExact)

function filesUnder(dir: string, extension: '.ts' | '.tsx'): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...filesUnder(path, extension))
    else if (
      extension === '.ts'
      && name.endsWith('.ts')
      && !name.endsWith('.tsx')
      && !name.endsWith('.d.ts')
      && !name.endsWith('.test.ts')
    ) out.push(path)
    else if (extension === '.tsx' && name.endsWith('.tsx') && !name.endsWith('.test.tsx')) out.push(path)
  }
  return out
}

function propertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text
  return null
}

function inside(node: ts.Node, rootNode: ts.Node): boolean {
  let current: ts.Node | undefined = node
  while (current) {
    if (current === rootNode) return true
    current = current.parent
  }
  return false
}

/** Lowercase tokens: ids, command ids, css classes, urls, test ids. */
function machineToken(shown: string): boolean {
  if (/\s/.test(shown)) return false
  if (/^(https?:|data:)/i.test(shown) || shown.startsWith('/') || shown.startsWith('#')) return true
  return /^[a-z0-9_.:/@+-]+$/.test(shown)
}

/** True when `node` is the property value, or a branch of `||` / `??` / `?:` that is. */
function userReasonKey(node: ts.Node, literal: ts.Node): string | null {
  let current: ts.Node | undefined = literal.parent
  while (current) {
    if (
      ts.isBinaryExpression(current)
      && current.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(current.left)
      && reasonKeys.has(current.left.text)
      && inside(literal, current.right)
      && onValueSpine(literal, current.right)
    ) return current.left.text
    if (
      ts.isVariableDeclaration(current)
      && current.initializer
      && ts.isIdentifier(current.name)
      && reasonKeys.has(current.name.text)
      && inside(literal, current.initializer)
      && onValueSpine(literal, current.initializer)
    ) return current.name.text
    if (
      ts.isCallExpression(current)
      && ts.isPropertyAccessExpression(current.expression)
      && current.expression.name.text === 'push'
      && ts.isIdentifier(current.expression.expression)
      && current.expression.expression.text === 'errors'
      && current.arguments[0] === literal
    ) return 'errors'
    if (ts.isSourceFile(current)) break
    current = current.parent
  }
  return null
}

function onValueSpine(node: ts.Node, rootNode: ts.Node): boolean {
  let current: ts.Node = node
  while (current !== rootNode) {
    const parent = current.parent
    if (!parent) return false
    if (ts.isConditionalExpression(parent)) {
      if (current === parent.condition) return false
    } else if (ts.isBinaryExpression(parent)) {
      const kind = parent.operatorToken.kind
      if (
        kind !== ts.SyntaxKind.BarBarToken
        && kind !== ts.SyntaxKind.QuestionQuestionToken
        && kind !== ts.SyntaxKind.AmpersandAmpersandToken
      ) return false
    } else if (
      !ts.isParenthesizedExpression(parent)
      && !ts.isAsExpression(parent)
      && !ts.isSatisfiesExpression(parent)
      && !ts.isTemplateExpression(parent)
      && !ts.isTemplateSpan(parent)
    ) return false
    current = parent
  }
  return true
}

function literalStatic(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (!ts.isTemplateExpression(node)) return null
  const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)]
  const text = parts.join(' ')
  if (!/[A-Za-z\u00C5\u00C4\u00D6\u00E5\u00E4\u00F6]{4,}/.test(text)) return null
  return text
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
    for (const file of filesUnder(root, '.tsx')) {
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

  it('rejects label-like string literals in modules that are not in the catalogs', () => {
    const hits: string[] = []
    for (const file of filesUnder(root, '.ts')) {
      if (file.includes('/messages/')) continue
      const text = readFileSync(file, 'utf8')
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line
      const lineText = (node: ts.Node) => text.split(/\r?\n/)[lineOf(node)] ?? ''
      const visit = (node: ts.Node) => {
        const raw = literalStatic(node)
        if (raw && !lineText(node).includes('i18n-allow')) {
          let current: ts.Node | undefined = node.parent
          let key: string | null = userReasonKey(node, node)
          let owner: ts.ObjectLiteralExpression | null = null
          while (current && !key) {
            if (
              (ts.isPropertyAssignment(current) || ts.isPropertyDeclaration(current))
              && current.initializer
              && inside(node, current.initializer)
              && onValueSpine(node, current.initializer)
            ) {
              key = propertyName(current.name)
              owner = ts.isObjectLiteralExpression(current.parent) ? current.parent : null
              break
            }
            if (ts.isSourceFile(current)) break
            current = current.parent
          }
          const shown = raw && key && reasonKeys.has(key) ? visible(raw) : key === 'errors' ? visible(raw) : null
          const englishDocs = key === 'description' && owner?.properties.some((property) => (
            ts.isPropertyAssignment(property) && propertyName(property.name) === 'copyKey'
          ))
          if (shown && !englishDocs && !machineToken(shown)) {
            if (!(shown.includes('{') && shown.includes('}') && /background|color-mix|box-shadow/.test(shown))) {
              hits.push(`${file.slice(root.length)}:${lineOf(node) + 1} ${key} ${shown}`)
            }
          }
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
