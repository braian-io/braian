import { copy } from './i18n'

export type ImportErrorShape = {
  code?: unknown
  message?: unknown
  row?: unknown
}

function codeOf(error: ImportErrorShape): string {
  return typeof error.code === 'string' ? error.code : ''
}

function rowOf(error: ImportErrorShape): number | undefined {
  if (typeof error.row === 'number' && Number.isFinite(error.row)) return error.row
  if (typeof error.row === 'string') {
    const parsed = Number.parseInt(error.row, 10)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function fallbackMessage(error: ImportErrorShape): string {
  if (typeof error.message === 'string' && error.message.trim()) return error.message.trim()
  return copy.importErrorGeneric
}

/** Localized text for one import row/cell/upload error from structured `code`. */
export function importErrorMessage(error: ImportErrorShape): string {
  const code = codeOf(error)
  switch (code) {
    case 'unknown_type':
      return copy.importErrorUnknownType
    case 'duplicate_id': {
      const row = rowOf(error)
      return row != null
        ? copy.importErrorDuplicateId.replace('{row}', String(row))
        : fallbackMessage(error)
    }
    case 'unknown_target':
      return copy.importErrorUnknownTarget
    case 'not_applicable':
      return copy.importErrorNotApplicable
    case 'unknown_link_type':
      return copy.importErrorUnknownLinkType
    case 'invalid_object_ref':
      return copy.importErrorInvalidObjectRef
    case 'unknown_structure':
      return copy.importErrorUnknownStructure
    case 'unknown_group':
      return copy.importErrorUnknownGroup
    case 'invalid_language':
      return copy.importErrorInvalidLanguage
    case 'invalid_decimal':
    case 'not_integer':
      return copy.importErrorInvalidNumber
    case 'invalid_date':
      return copy.importErrorInvalidDate
    case 'invalid_boolean':
      return copy.importErrorInvalidBoolean
    case 'invalid_range':
      return copy.importErrorInvalidRange
    case 'value_not_in_list':
      return copy.importErrorValueNotInList
    case 'file_too_large':
      return copy.importErrorFileTooLarge
    case 'invalid_mapping':
      return copy.importErrorInvalidMapping
    case 'headers_differ':
      return copy.importErrorHeadersDiffer
    default:
      break
  }
  if (code) {
    const mapped = validationCodeMessage(code)
    if (mapped) return mapped
  }
  return fallbackMessage(error)
}

function validationCodeMessage(code: string): string | undefined {
  const table: Record<string, string> = {
    unknown_type: copy.importErrorUnknownType,
    attribute_not_applicable: copy.importErrorNotApplicable,
    language_not_allowed: copy.importErrorInvalidLanguage,
    text_too_long: copy.importErrorTextTooLong,
    value_not_in_list: copy.importErrorValueNotInList,
    invalid_date: copy.importErrorInvalidDate,
    invalid_object_ref: copy.importErrorInvalidObjectRef,
    not_integer: copy.importErrorInvalidNumber,
    invalid_decimal: copy.importErrorInvalidNumber,
  }
  return table[code]
}

export function importErrorLines(errors: unknown): string[] {
  if (!Array.isArray(errors)) return []
  return errors.flatMap((item) => {
    if (typeof item === 'string' && item) return [item]
    if (item && typeof item === 'object') return [importErrorMessage(item as ImportErrorShape)]
    return []
  })
}