/** Ask open Detail panes to commit pending field editors (blur / measure flush). */
export const DETAIL_FLUSH_EVENT = 'braian-flush-detail-fields'

export function requestDetailFieldFlush() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(DETAIL_FLUSH_EVENT))
}