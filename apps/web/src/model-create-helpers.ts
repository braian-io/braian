import { attributeKey } from './model-view'
import { defaultPlural } from './type-labels'

export type ModelCreateAutoFields = {
  name: string
  key: string
  plural: string
}

export function slugFromModelName(name: string) {
  return attributeKey(name.trim())
}

export function pluralFromModelName(name: string, currentPlural: string, touched: boolean) {
  if (touched) return currentPlural
  const trimmed = name.trim()
  return trimmed ? defaultPlural(trimmed) : ''
}

export function applyModelNameAutoFill(
  name: string,
  current: ModelCreateAutoFields,
  touched: { key: boolean; plural: boolean },
): ModelCreateAutoFields {
  return {
    name,
    key: touched.key ? current.key : slugFromModelName(name),
    plural: pluralFromModelName(name, current.plural, touched.plural),
  }
}