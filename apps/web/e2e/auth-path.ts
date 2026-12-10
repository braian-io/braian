import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Cookie jar for one Playwright process. Keyed by web port so parallel slots do not share it. */
export function storageStatePath(): string {
  const base = process.env.BRAIAN_WEB_URL ?? 'http://127.0.0.1:3000'
  const port = new URL(base).port || 'default'
  return join(tmpdir(), `braian-e2e-storage-${port}.json`)
}
