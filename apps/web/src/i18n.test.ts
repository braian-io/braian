import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { en } from './messages/en'
import { sv } from './messages/sv'
import {
  bindUiLocaleUser,
  copy,
  getUiLocale,
  hydrateUiLocale,
  localeFromBrowser,
  resetUiLocaleForTests,
  setUiLocale,
} from './i18n'

const placeholders = /\{[a-zA-Z0-9_]+\}/g

function leaves(value: unknown, path: string, out: Map<string, unknown>) {
  if (typeof value === 'function') {
    out.set(path, value)
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      leaves(child, path ? `${path}.${key}` : key, out)
    }
    return
  }
  out.set(path, value)
}

function filesUnder(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...filesUnder(path))
    else if (/\.(ts|tsx)$/.test(name)) out.push(path)
  }
  return out
}

describe('UI catalogs', () => {
  afterEach(() => {
    resetUiLocaleForTests()
  })

  it('has the same keys and placeholders in English and Swedish', () => {
    const english = new Map<string, unknown>()
    const swedish = new Map<string, unknown>()
    leaves(en, '', english)
    leaves(sv, '', swedish)
    expect([...swedish.keys()].sort()).toEqual([...english.keys()].sort())
    for (const [key, value] of english) {
      if (typeof value !== 'string') continue
      const other = swedish.get(key)
      expect(typeof other, key).toBe('string')
      const left = value.match(placeholders) ?? []
      const right = String(other).match(placeholders) ?? []
      expect(right.sort(), key).toEqual([...left].sort())
    }
    expect(typeof sv.modelTableDraftRestoreFieldDropped).toBe('function')
    expect(sv.modelTableDraftRestoreFieldDropped('weight', 'unit')).toContain('weight')
    expect(sv.modelTableDraftRestoreFieldDropped('weight', 'unit')).toContain('unit')
  })

  it('uses every top-level key from the English catalog', () => {
    const root = new URL('.', import.meta.url).pathname
    const sources = filesUnder(root).filter((path) => !path.includes('/messages/'))
    const haystack = sources.map((path) => readFileSync(path, 'utf8')).join('\n')
    const missing = Object.keys(en).filter((key) => {
      if (haystack.includes(`copy.${key}`)) return false
      if (haystack.includes(`copy['${key}']`)) return false
      if (haystack.includes(`'${key}'`) || haystack.includes(`"${key}"`)) return false
      return true
    })
    expect(missing).toEqual([])
  })

  it('follows the browser language and keeps English for an automated browser', () => {
    expect(localeFromBrowser(['sv-SE', 'en-US'])).toBe('sv')
    expect(localeFromBrowser(['de-DE', 'fr'])).toBe('en')
    expect(localeFromBrowser(['en-GB'])).toBe('en')
    expect(localeFromBrowser(['sv-SE'], true)).toBe('en')
  })

  it('stores a per-user language and lets an explicit choice win', () => {
    const memory = new Map<string, string>()
    const localStorage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value)
      },
      removeItem: (key: string) => {
        memory.delete(key)
      },
    }
    viStub(localStorage, { language: 'sv-SE', languages: ['sv-SE'], webdriver: false })
    hydrateUiLocale()
    expect(getUiLocale()).toBe('sv')
    bindUiLocaleUser('user-a')
    expect(JSON.parse(memory.get('braian.uiLanguage.user-a') ?? 'null')).toBe('sv')
    setUiLocale('en', 'user-a')
    expect(getUiLocale()).toBe('en')
    expect(copy.account).toBe(en.account)
    setUiLocale('sv', 'user-a')
    expect(copy.account).toBe(sv.account)
    bindUiLocaleUser('user-a')
    expect(getUiLocale()).toBe('sv')
    resetUiLocaleForTests()
    bindUiLocaleUser('user-a')
    expect(getUiLocale()).toBe('sv')
    resetUiLocaleForTests()
    bindUiLocaleUser('user-b')
    expect(getUiLocale()).toBe('sv')
    expect(JSON.parse(memory.get('braian.uiLanguage.user-b') ?? 'null')).toBe('sv')
    setUiLocale('en', 'user-a')
    bindUiLocaleUser('user-b')
    expect(getUiLocale()).toBe('sv')
  })
})

function viStub(
  localStorage: { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void },
  navigator: { language: string; languages: string[]; webdriver: boolean },
) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator })
}
