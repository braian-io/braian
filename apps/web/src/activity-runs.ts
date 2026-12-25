export const openActivityViewEvent = 'braian-open-activity-view'

export function requestOpenActivityView() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(openActivityViewEvent))
}
