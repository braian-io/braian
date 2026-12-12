import { copy } from './i18n'

const STATUS: Record<string, keyof typeof copy> = {
  accepted: 'wireStatusAccepted',
  discarded: 'wireStatusDiscarded',
  open: 'wireStatusOpen',
  pending: 'wireStatusPending',
  succeeded: 'wireStatusSucceeded',
}

const SOURCE: Record<string, keyof typeof copy> = {
  bulk_write: 'bulkWrite',
  import: 'importJob',
  mass_edit: 'massEdit',
}

function label(key: keyof typeof copy, fallback: string): string {
  const value = copy[key]
  return typeof value === 'string' ? value : fallback
}

/** Localized label for API proposal/job status enums (wire values stay English). */
export function wireStatusLabel(status: string): string {
  const mapKey = STATUS[status.trim().toLowerCase()]
  return mapKey ? label(mapKey, status) : status
}

/** Localized label for proposal source enums. */
export function wireSourceLabel(source: string): string {
  const mapKey = SOURCE[source.trim().toLowerCase()]
  return mapKey ? label(mapKey, source) : source
}