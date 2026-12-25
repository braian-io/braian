import { copy } from '../i18n'
import { writeSettled } from '../write-status'

/** Write text to the clipboard. Failures go to the status bar. */
export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) {
      writeSettled(copy.copyViewLinkFailed)
      return false
    }
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    writeSettled(copy.copyViewLinkFailed)
    return false
  }
}
