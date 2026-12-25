import { copy } from './i18n'
import { reportWriteError } from './write-error'

/** Copy text. A failure is reported on the status bar. Success is silent. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error(copy.clipboardFailed)
    }
    await navigator.clipboard.writeText(text)
    return true
  } catch (error) {
    reportWriteError(error instanceof Error && error.message ? error : new Error(copy.clipboardFailed))
    return false
  }
}
