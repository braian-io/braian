/** First-seen unique strings. Later duplicates are dropped. */
export function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)]
}

/** Unique strings after dropping empty values. Order of first occurrence is kept. */
export function uniqueNonEmpty(values: readonly string[]): string[] {
  return uniqueStrings(values.filter(Boolean))
}
