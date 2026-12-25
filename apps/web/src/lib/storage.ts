/** Browser `localStorage`, or null during SSR and in environments without Storage. */
export function localStorageOrNull(): Storage | null {
  if (typeof localStorage === 'undefined') return null
  return localStorage
}

/** Browser `sessionStorage`, or null during SSR and in environments without Storage. */
export function sessionStorageOrNull(): Storage | null {
  if (typeof sessionStorage === 'undefined') return null
  return sessionStorage
}

/**
 * Resolve an optional Storage argument.
 * `undefined` means the browser localStorage; `null` means no storage.
 */
export function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage
  return localStorageOrNull()
}
