// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import {
  armPaletteQueryBuffer,
  disarmPaletteQueryBuffer,
  shouldBufferPaletteQueryKey,
  takePaletteQueryBuffer,
} from './palette-query-buffer'

function keydown(key: string, target: EventTarget = document.body, init: Partial<KeyboardEventInit> = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'target', { value: target })
  window.dispatchEvent(event)
  return event
}

describe('palette-query-buffer', () => {
  afterEach(() => {
    disarmPaletteQueryBuffer()
    document.body.innerHTML = ''
  })

  it('buffers printable keys while the palette is open and input is not focused', () => {
    const palette = document.createElement('div')
    palette.setAttribute('data-testid', 'command-palette')
    document.body.append(palette)

    armPaletteQueryBuffer()
    keydown('c')
    keydown('a')
    expect(takePaletteQueryBuffer()).toBe('ca')
  })

  it('does not buffer modified keys or control characters', () => {
    document.body.innerHTML = '<div data-testid="command-palette"></div>'
    armPaletteQueryBuffer()
    keydown('c', document.body, { ctrlKey: true })
    keydown('Enter')
    keydown('ArrowDown')
    expect(takePaletteQueryBuffer()).toBe('')
  })

  it('stops buffering once the query field is the event target', () => {
    document.body.innerHTML = '<div data-testid="command-palette"><input data-testid="palette-input" /></div>'
    const input = document.querySelector<HTMLInputElement>('[data-testid="palette-input"]')!
    armPaletteQueryBuffer()
    keydown('a')
    keydown('b', input)
    expect(takePaletteQueryBuffer()).toBe('a')
  })

  it('classifies compositing and process keys as non-bufferable', () => {
    expect(shouldBufferPaletteQueryKey(new KeyboardEvent('keydown', { key: 'a', isComposing: true }))).toBe(false)
    expect(shouldBufferPaletteQueryKey(new KeyboardEvent('keydown', { key: 'Process' }))).toBe(false)
    expect(shouldBufferPaletteQueryKey(new KeyboardEvent('keydown', { key: 'x' }))).toBe(true)
  })
})