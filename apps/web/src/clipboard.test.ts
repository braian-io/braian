import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyText } from './clipboard'
import { resetWriteStatus, writeStatus } from './write-status'

afterEach(() => {
  resetWriteStatus()
  vi.unstubAllGlobals()
})

describe('copyText', () => {
  it('writes through the clipboard API', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(copyText('hello')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')
    expect(writeStatus().error).toBeNull()
  })

  it('reports a clipboard failure on the status bar', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    await expect(copyText('hello')).resolves.toBe(false)
    expect(writeStatus().error).toBe('denied')
  })
})
