// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { localStorageOrNull, resolveStorage, sessionStorageOrNull } from './storage'

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('browser storage helpers', () => {
  it('returns localStorage in the browser and null when Storage is missing', () => {
    expect(localStorageOrNull()).toBe(localStorage)
    const original = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined })
    expect(localStorageOrNull()).toBeNull()
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original })
  })

  it('returns sessionStorage in the browser and null when Storage is missing', () => {
    expect(sessionStorageOrNull()).toBe(sessionStorage)
    const original = globalThis.sessionStorage
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: undefined })
    expect(sessionStorageOrNull()).toBeNull()
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: original })
  })

  it('keeps an explicit Storage, including null, and otherwise uses localStorage', () => {
    const memory = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      length: 0,
    } as Storage
    expect(resolveStorage(memory)).toBe(memory)
    expect(resolveStorage(null)).toBeNull()
    expect(resolveStorage()).toBe(localStorage)
  })
})
