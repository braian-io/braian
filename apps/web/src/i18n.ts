import { useSyncExternalStore } from 'react'
import { localStorageOrNull } from './lib/storage'
import { en, type Catalog } from './messages/en'
import { sv } from './messages/sv'

/**
 * Content language for product values and attribute labels.
 * Independent of the UI locale. Product data languages are a separate feature.
 */
export const uiLanguage = 'en' as const

export const uiLocales = ['en', 'sv'] as const
export type UiLocale = (typeof uiLocales)[number]

const catalogs: Record<UiLocale, Catalog> = { en, sv }

let locale: UiLocale = 'en'
let explicitChoice = false
let boundUser = ''
const listeners = new Set<() => void>()

const DEVICE_KEY = 'braian.uiLanguage'
const DEVICE_USER_KEY = 'braian.uiLanguageUser'

function storage(): Storage | null {
  return localStorageOrNull()
}

function readKey(key: string): string | null {
  try {
    const raw = storage()?.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    return typeof parsed === 'string' ? parsed : null
  } catch {
    return null
  }
}

function writeKey(key: string, value: string) {
  storage()?.setItem(key, JSON.stringify(value))
}

export function isUiLocale(value: string): value is UiLocale {
  return (uiLocales as readonly string[]).includes(value)
}

/**
 * Browser default. Playwright sets locale `sv-SE` and `navigator.webdriver`;
 * an automated browser stays on English until a person chooses a language,
 * which is the test user's default.
 */
export function localeFromBrowser(languages: readonly string[], webdriver = false): UiLocale {
  if (webdriver) return 'en'
  for (const tag of languages) {
    const base = tag.toLowerCase().split('-')[0]
    if (base === 'sv' || base === 'en') return base
  }
  return 'en'
}

function browserLocale(): UiLocale {
  if (typeof navigator === 'undefined') return 'en'
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language]
  return localeFromBrowser(tags.filter((tag): tag is string => typeof tag === 'string'), Boolean(navigator.webdriver))
}

function storedLocale(key: string): UiLocale | null {
  const raw = readKey(key)
  return raw && isUiLocale(raw) ? raw : null
}

function userKey(userId: string) {
  return `${DEVICE_KEY}.${userId}`
}

function emit() {
  for (const listener of listeners) listener()
}

export function getUiLocale(): UiLocale {
  return locale
}

export function subscribeUiLocale(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function applyLocale(next: UiLocale) {
  if (locale === next) return
  locale = next
  emit()
}

/** Apply a stored or browser locale after hydration so the first paint matches the server. */
export function hydrateUiLocale() {
  applyLocale(storedLocale(DEVICE_KEY) ?? browserLocale())
}

/**
 * Keep the signed-in person's language.
 * A choice made this session wins, then their stored language, then the browser.
 */
export function bindUiLocaleUser(userId: string) {
  if (!userId) return
  if (explicitChoice && boundUser === userId) {
    writeKey(userKey(userId), locale)
    writeKey(DEVICE_KEY, locale)
    writeKey(DEVICE_USER_KEY, userId)
    return
  }
  const own = storedLocale(userKey(userId))
  if (own) {
    writeKey(DEVICE_KEY, own)
    writeKey(DEVICE_USER_KEY, userId)
    boundUser = userId
    applyLocale(own)
    return
  }
  const next = explicitChoice ? locale : browserLocale()
  writeKey(userKey(userId), next)
  writeKey(DEVICE_KEY, next)
  writeKey(DEVICE_USER_KEY, userId)
  boundUser = userId
  applyLocale(next)
}

export function setUiLocale(next: UiLocale, userId?: string) {
  if (!isUiLocale(next)) return
  explicitChoice = true
  if (userId) boundUser = userId
  const changed = locale !== next
  locale = next
  writeKey(DEVICE_KEY, next)
  if (userId) {
    writeKey(userKey(userId), next)
    writeKey(DEVICE_USER_KEY, userId)
  }
  if (typeof document !== 'undefined') document.documentElement.lang = next
  if (changed) emit()
}

/** NumberFormat locale for the active UI language. */
export function intlLocale(current = getUiLocale()): string {
  return current === 'sv' ? 'sv-SE' : 'en'
}

/**
 * DateTimeFormat locale. Both `en-SE` and `sv-SE` use the ISO date order the
 * English UI already shows (`YYYY-MM-DD HH:mm`).
 */
export function dateLocale(current = getUiLocale()): string {
  return current === 'sv' ? 'sv-SE' : 'en-SE'
}

export function useUiLocale(): UiLocale {
  return useSyncExternalStore(subscribeUiLocale, getUiLocale, () => 'en')
}

/** Test helper. Clears the in-memory choice without touching storage. */
export function resetUiLocaleForTests() {
  explicitChoice = false
  boundUser = ''
  const changed = locale !== 'en'
  locale = 'en'
  if (changed) emit()
}

function currentCatalog(): Catalog {
  return catalogs[locale]
}

export const copy: Catalog = new Proxy({} as Catalog, {
  get(_target, prop) {
    if (typeof prop !== 'string') return undefined
    return currentCatalog()[prop as keyof Catalog]
  },
  ownKeys() {
    return Reflect.ownKeys(currentCatalog())
  },
  getOwnPropertyDescriptor(_target, prop) {
    if (typeof prop !== 'string' || !(prop in currentCatalog())) return undefined
    return {
      configurable: true,
      enumerable: true,
      value: currentCatalog()[prop as keyof Catalog],
    }
  },
})

export type MessageKey = keyof Catalog
