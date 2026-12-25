import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeClipboardText } from './clipboard'

describe('writeClipboardText', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('writes the text when the clipboard is available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(writeClipboardText('https://example.test/share/view/abc')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('https://example.test/share/view/abc')
  })

  it('returns false when the clipboard write fails', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    await expect(writeClipboardText('link')).resolves.toBe(false)
  })
})
