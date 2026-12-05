/** Typed glyphs that arrive before the palette query field has focus (grid still focused). */
let pending = ''
let armed = false
let listener: ((event: KeyboardEvent) => void) | null = null

function isPaletteQueryTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && target.matches('[data-testid="palette-input"], [cmdk-input]')
}

export function shouldBufferPaletteQueryKey(event: KeyboardEvent) {
  if (event.defaultPrevented) return false
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  if (event.isComposing || event.key === 'Process') return false
  if (event.key.length !== 1) return false
  return true
}

function disarmListener() {
  armed = false
  if (listener) {
    window.removeEventListener('keydown', listener, true)
    listener = null
  }
}

/** Capture printable keys until the palette input is focused or the palette closes. */
export function armPaletteQueryBuffer() {
  disarmPaletteQueryBuffer()
  pending = ''
  armed = true
  listener = (event: KeyboardEvent) => {
    if (!armed) return
    if (!document.querySelector('[data-testid="command-palette"]')) {
      disarmPaletteQueryBuffer()
      return
    }
    if (isPaletteQueryTarget(event.target)) {
      disarmListener()
      return
    }
    if (!shouldBufferPaletteQueryKey(event)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    pending += event.key
  }
  window.addEventListener('keydown', listener, true)
}

export function disarmPaletteQueryBuffer() {
  disarmListener()
  pending = ''
}

/** Palette mount reads anything typed while focus was still on the pane underneath. */
export function takePaletteQueryBuffer(): string {
  const text = pending
  pending = ''
  disarmListener()
  return text
}