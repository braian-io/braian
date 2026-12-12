import { copy, getUiLocale } from './i18n'
import type { TypeName } from './type-labels'
import { typeKeyFromShare } from './type-workspaces'

const WORKSPACE_BY_SHARE: Record<string, string> = {
  'braian-model': copy.dataModel,
  'braian-enrich': copy.enrichObjects,
  'braian-review': copy.reviewWorkspace,
  'braian-catalogs': copy.catalogs,
}

export function workspaceDisplayName(name: string, shareToken?: string | null): string {
  if (shareToken && WORKSPACE_BY_SHARE[shareToken]) {
    const canonical = WORKSPACE_BY_SHARE[shareToken]
    if (!name || name === canonical) return canonical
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

export function jobTypeDisplayTitle(title: string): string {
  return title
}
