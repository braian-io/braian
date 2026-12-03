import { useLayoutEffect, type RefObject } from 'react'

/** Bottom inset for fixed overlays; matches `.app` status row height. */
export const APP_CHROME_BOTTOM_PX = 24

export function measureAppChromeTop(header: HTMLElement) {
  return Math.ceil(header.getBoundingClientRect().height)
}

export function syncAppChromeTop(header: HTMLElement, root: HTMLElement = document.documentElement) {
  root.style.setProperty('--app-chrome-top', `${measureAppChromeTop(header)}px`)
}

export function useAppChromeTopRef(headerRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const header = headerRef.current
    if (!header) return
    const root = document.documentElement
    const apply = () => syncAppChromeTop(header, root)
    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(header)
    return () => observer.disconnect()
  }, [headerRef])
}