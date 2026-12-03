import { copy } from './i18n'
import type { UiLocale } from './i18n'
import type { PaletteItem } from './palette-model'

export const languageCommandId = 'ui:set-language'

export function isLanguageRoot(id: string) {
  return id === languageCommandId
}

export function languageSubmenuRows(): PaletteItem[] {
  return [
    {
      id: 'ui:set-language:en',
      group: 'views',
      title: copy.languageEnglish,
      subtitle: copy.language,
      keywords: ['english', 'en'],
    },
    {
      id: 'ui:set-language:sv',
      group: 'views',
      title: copy.languageSwedish,
      subtitle: copy.language,
      keywords: ['swedish', 'svenska', 'sv'],
    },
  ]
}

export function parseLanguageChoice(id: string): UiLocale | null {
  if (id === 'ui:set-language:en') return 'en'
  if (id === 'ui:set-language:sv') return 'sv'
  return null
}
