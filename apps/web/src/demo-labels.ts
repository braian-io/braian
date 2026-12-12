import { copy, getUiLocale } from './i18n'
import { wireSourceLabel } from './wire-labels'
import type { TypeName } from './type-labels'
import { typeKeyFromShare } from './type-workspaces'

const WORKSPACE_SHARE_KEYS: Record<string, keyof typeof copy> = {
  'braian-model': 'dataModel',
  'braian-enrich': 'enrichObjects',
  'braian-review': 'reviewWorkspace',
  'braian-catalogs': 'catalogs',
}

function localizedWorkspaceShareLabel(shareToken: string): string | undefined {
  const key = WORKSPACE_SHARE_KEYS[shareToken]
  if (!key) return undefined
  const value = copy[key]
  return typeof value === 'string' ? value : String(value)
}

export function workspaceDisplayName(name: string, shareToken?: string | null): string {
  if (shareToken) {
    const localized = localizedWorkspaceShareLabel(shareToken)
    if (localized) return localized
  }
  return name
}

/** Top navigation tab label, including type workspaces in the active UI language. */
export function workspaceTabLabel(name: string, shareToken: string | null | undefined, types: TypeName[]) {
  const typeKey = typeKeyFromShare(shareToken)
  if (typeKey) {
    const type = types.find((item) => item.key === typeKey)
    if (getUiLocale() === 'sv' && type?.plural) return type.plural
    if (name.trim()) return name.trim()
    if (type?.plural) return type.plural
  }
  return workspaceDisplayName(name, shareToken)
}

export function viewDisplayTitle(title: string): string {
  return title
}

export function assortmentDisplayName(name: string): string {
  return name
}

/** Seed proposal titles that stay English in the API. */
export function proposalDisplayTitle(title: string): string {
  if (getUiLocale() === 'sv' && title.trim() === 'Agent proposal') return copy.agentProposalTitle
  return title
}

const JOB_TYPE_KEYS: Record<string, keyof typeof copy> = {
  bulk_write: 'bulkWrite',
  import: 'importJob',
  mass_edit: 'massEdit',
}

export function jobTypeDisplayTitle(title: string): string {
  const raw = title.trim()
  const byKey = JOB_TYPE_KEYS[raw.toLowerCase()]
  if (byKey) {
    const value = copy[byKey]
    if (typeof value === 'string') return value
  }
  const fromSource = wireSourceLabel(raw.toLowerCase())
  if (fromSource !== raw.toLowerCase()) return fromSource
  if (raw === 'Bulk write') return copy.bulkWrite
  if (raw === 'Import') return copy.importJob
  return title
}
