/** Result of loading row ids for a shift selection that spans unloaded pages. */
export type RangeLoadOutcome = 'success' | 'failed' | 'cancelled'

/**
 * Whether a bulk table action may run after any in-flight range load settles.
 * Block while bounds are still pending, or when the load failed or was superseded.
 */
export function bulkSelectionReady(
  rangeBounds: { start: number; end: number } | null,
  outcome: RangeLoadOutcome | null,
): boolean {
  if (rangeBounds) return false
  if (outcome === 'failed' || outcome === 'cancelled') return false
  return true
}