// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { measureAppChromeTop, syncAppChromeTop } from './app-chrome-insets'

describe('app chrome insets', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--app-chrome-top')
  })

  it('measures the live app header height', () => {
    const header = document.createElement('header')
    header.getBoundingClientRect = () => ({ height: 47, y: 0, x: 0, width: 100, bottom: 47, left: 0, right: 100, top: 0, toJSON: () => ({}) })
    expect(measureAppChromeTop(header)).toBe(47)
    syncAppChromeTop(header)
    expect(document.documentElement.style.getPropertyValue('--app-chrome-top')).toBe('47px')
  })
})