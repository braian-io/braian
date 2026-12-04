import { textValue, type Json } from './api'
import { copy, uiLanguage } from './i18n'

/** One step as the review surfaces show it: a sentence with display names. */
export type ModelStepText = {
  key: string
  op: string
  sentence: string
  /** The step changes the trees a type may use, so the review highlights it. */
  allowedTrees: boolean
}

function rec(value: unknown): Json | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Json
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item)) : []
}

function label(value: unknown): string {
  return textValue(value, uiLanguage).trim()
}

function typeRecord(defs: Json | undefined, key: string): Json | undefined {
  if (!key) return undefined
  return ((defs?.types as Json[] | undefined) ?? []).find(
    (item) => String(item.key ?? '') === key || String(item.id ?? '') === key,
  )
}

function typeName(defs: Json | undefined, key: string): string {
  const objectType = typeRecord(defs, key)
  return label(objectType?.singular) || label(objectType?.labels) || label(objectType?.plural) || copy.objectType
}

function attributeName(defs: Json | undefined, key: string, fallback = ''): string {
  const attribute = ((defs?.attributes as Json[] | undefined) ?? []).find(
    (item) => String(item.key ?? '') === key || String(item.id ?? '') === key,
  )
  return label(attribute?.labels) || fallback || copy.attribute
}

function structureRecord(defs: Json | undefined, token: string): Json | undefined {
  if (!token) return undefined
  return ((defs?.structures as Json[] | undefined) ?? []).find(
    (item) => String(item.id ?? '') === token || String(item.key ?? '') === token,
  )
}

function structureName(defs: Json | undefined, token: string): string {
  return label(structureRecord(defs, token)?.labels) || copy.structure
}

function groupName(defs: Json | undefined, structureToken: string, groupToken: string): string {
  const structure = structureRecord(defs, structureToken)
  const groups = (structure?.groups as Json[] | undefined) ?? []
  const group = groups.find(
    (item) => String(item.id ?? '') === groupToken || String(item.key ?? '') === groupToken,
  )
  return label(group?.labels) || copy.group
}

function valueListName(defs: Json | undefined, key: string): string {
  const valueList = ((defs?.value_lists as Json[] | undefined) ?? []).find(
    (item) => String(item.key ?? '') === key || String(item.id ?? '') === key,
  )
  return label(valueList?.labels) || copy.newValueList
}

function unitFamilyName(defs: Json | undefined, key: string): string {
  const family = ((defs?.unit_families as Json[] | undefined) ?? []).find(
    (item) => String(item.key ?? '') === key || String(item.id ?? '') === key,
  )
  return label(family?.labels) || text(family?.dimension) || copy.newUnitFamily
}

function optionName(defs: Json | undefined, listKey: string, option: string): string {
  const valueList = ((defs?.value_lists as Json[] | undefined) ?? []).find(
    (item) => String(item.key ?? '') === listKey || String(item.id ?? '') === listKey,
  )
  const found = ((valueList?.options as Json[] | undefined) ?? []).find(
    (item) => String(item.code ?? '') === option || String(item.key ?? '') === option,
  )
  return label(found?.labels) || copy.valueOption
}

function linkTypeName(defs: Json | undefined, key: string): string {
  const objectType = typeRecord(defs, key)
  return label(objectType?.singular) || label(objectType?.labels) || copy.newLinkType
}

function target(
  defs: Json | undefined,
  typeKey: string,
  structure: string,
  group: string,
): string {
  if (typeKey) return typeName(defs, typeKey)
  if (group) return groupName(defs, structure, group)
  if (structure) return structureName(defs, structure)
  return copy.dataModel
}

function say(template: string, values: Record<string, string> = {}) {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (token, key: string) => values[key] ?? token)
}

function allowedTreesSentence(defs: Json | undefined, typeKey: string, tokens: string[]): string {
  const names = tokens.map((token) => label(structureRecord(defs, token)?.labels)).filter(Boolean)
  return `${copy.allowedTreesFor} ${typeName(defs, typeKey)}: ${names.length > 0 ? names.join(', ') : copy.none}`
}

/**
 * A human sentence for one model step, using display names from the definitions.
 * Keys and ids stay out unless the step itself is about a key change.
 */
export function modelStepSentence(step: Json, defs: Json | undefined): string {
  const op = String(step.op ?? '')
  const typeKey = String(step.type_key ?? step.type ?? step.key ?? step.id ?? '')
  switch (op) {
    case 'set_structures':
      return allowedTreesSentence(defs, typeKey, list(step.structures))
    case 'update_type': {
      const parts: string[] = []
      const display = typeName(defs, typeKey)
      const singular = text(step.singular)
      const plural = text(step.plural)
      if (singular) parts.push(say(copy.stepSetSingular, { name: display, value: singular }))
      if (plural) parts.push(say(copy.stepSetPlural, { name: display, value: plural }))
      if (step.structures !== undefined) parts.push(allowedTreesSentence(defs, typeKey, list(step.structures)))
      if (step.defaults !== undefined) parts.push(say(copy.stepUpdateDefaults, { name: display }))
      return parts.join('. ') || say(copy.stepUpdateType, { name: display })
    }
    case 'create_type': {
      const display = text(step.label) || typeName(defs, String(step.key ?? ''))
      return say(copy.stepCreateType, { name: display })
    }
    case 'create_link_type': {
      const display = text(step.label) || linkTypeName(defs, String(step.key ?? ''))
      return say(copy.stepCreateLinkType, { name: display })
    }
    case 'update_link_type': {
      const display = text(step.label) || linkTypeName(defs, String(step.key ?? ''))
      return say(copy.stepUpdateLinkType, { name: display })
    }
    case 'delete_link_type':
      return say(copy.stepDeleteLinkType, { name: linkTypeName(defs, String(step.key ?? '')) })
    case 'delete_type':
      return say(copy.stepDeleteType, { name: typeName(defs, String(step.key ?? '')) })
    case 'create_attribute': {
      const display = text(step.label) || attributeName(defs, String(step.key ?? ''))
      return say(copy.stepCreateAttribute, { name: display })
    }
    case 'attach_attribute':
      return say(copy.stepAddTo, {
        name: attributeName(defs, String(step.attribute ?? '')),
        target: target(defs, String(step.type_key ?? ''), String(step.structure ?? ''), String(step.group ?? '')),
      })
    case 'detach_attribute':
      return say(copy.stepRemoveFrom, {
        name: attributeName(defs, String(step.attribute ?? '')),
        target: target(defs, String(step.type_key ?? ''), String(step.structure ?? ''), String(step.group ?? '')),
      })
    case 'delete_attribute':
      return say(copy.stepDeleteAttribute, { name: attributeName(defs, String(step.key ?? '')) })
    case 'add_attribute':
      return say(copy.stepAddTo, {
        name: attributeName(defs, String(step.attribute ?? '')),
        target: groupName(defs, String(step.structure ?? ''), String(step.class_key ?? step.group ?? '')),
      })
    case 'remove_attribute':
      return say(copy.stepRemoveFrom, {
        name: attributeName(defs, String(step.attribute ?? '')),
        target: groupName(defs, String(step.structure ?? ''), String(step.class_key ?? step.group ?? '')),
      })
    case 'reorder_attributes':
      return say(copy.stepReorderIn, {
        name: groupName(defs, String(step.structure ?? ''), String(step.class_key ?? step.group ?? '')),
      })
    case 'reorder_type_attributes':
      return say(copy.stepReorderOn, { name: typeName(defs, typeKey) })
    case 'move_class':
      return say(copy.stepMoveTo, {
        name: groupName(defs, String(step.structure ?? ''), String(step.class_key ?? '')),
        target: groupName(defs, String(step.structure ?? ''), String(step.group ?? '')),
      })
    case 'set_parent':
      return say(copy.stepSetParent, {
        name: groupName(defs, String(step.structure ?? ''), String(step.class_key ?? step.group ?? '')),
      })
    case 'create_group':
    case 'create_class': {
      const display = text(step.label) || groupName(defs, String(step.structure ?? ''), String(step.group ?? step.class_key ?? ''))
      return say(copy.stepAddGroupTo, { name: display, target: structureName(defs, String(step.structure ?? '')) })
    }
    case 'rename_group': {
      const display = text(step.label) || groupName(defs, String(step.structure ?? ''), String(step.group ?? ''))
      return say(copy.stepRenameGroupTo, { name: display })
    }
    case 'move_group': {
      const display = groupName(defs, String(step.structure ?? ''), String(step.group ?? ''))
      const parent = text(step.parent)
        ? groupName(defs, String(step.structure ?? ''), String(step.parent))
        : copy.structureRoot
      return say(copy.stepMoveUnder, { name: display, parent })
    }
    case 'delete_group':
      return say(copy.stepDeleteGroup, {
        name: groupName(defs, String(step.structure ?? ''), String(step.group ?? '')),
      })
    case 'duplicate_group': {
      const display = groupName(defs, String(step.structure ?? ''), String(step.group ?? ''))
      return say(copy.stepDuplicateGroup, { name: display })
    }
    case 'create_structure': {
      const display = text(step.label) || structureName(defs, String(step.key ?? ''))
      return say(copy.stepCreateStructure, { name: display })
    }
    case 'rename_structure':
    case 'update_structure':
      return say(copy.stepRenameStructureTo, {
        name: text(step.label) || structureName(defs, String(step.structure ?? '')),
      })
    case 'delete_structure':
      return say(copy.stepDeleteStructureNamed, { name: structureName(defs, String(step.structure ?? '')) })
    case 'create_value_list': {
      const display = text(step.label) || valueListName(defs, String(step.key ?? ''))
      return say(copy.stepCreateValueList, { name: display })
    }
    case 'update_value_list':
      return say(copy.stepUpdateValueList, { name: valueListName(defs, String(step.key ?? '')) })
    case 'delete_value_list':
      return say(copy.stepDeleteValueList, { name: valueListName(defs, String(step.key ?? '')) })
    case 'delete_value_option':
      return say(copy.stepDeleteOptionFrom, {
        name: optionName(defs, String(step.list ?? ''), String(step.option ?? '')),
        list: valueListName(defs, String(step.list ?? '')),
      })
    case 'create_unit_family': {
      const display = text(step.label) || unitFamilyName(defs, String(step.key ?? ''))
      return say(copy.stepCreateUnitFamily, { name: display })
    }
    case 'update_unit_family':
      return say(copy.stepUpdateUnitFamily, { name: unitFamilyName(defs, String(step.key ?? '')) })
    case 'delete_unit_family':
      return say(copy.stepDeleteUnitFamily, { name: unitFamilyName(defs, String(step.key ?? '')) })
    case 'delete_unit':
      return say(copy.stepDeleteUnitFrom, {
        name: text(step.unit) || copy.unit,
        family: unitFamilyName(defs, String(step.family ?? '')),
      })
    case 'rename_type_key':
      return say(copy.stepRenameKeyOf, { name: typeName(defs, String(step.key ?? '')), key: text(step.new_key) })
    case 'rename_attribute_key':
      return say(copy.stepRenameKeyOf, { name: attributeName(defs, String(step.key ?? '')), key: text(step.new_key) })
    case 'rename_structure_key':
      return say(copy.stepRenameKeyOf, { name: structureName(defs, String(step.structure ?? '')), key: text(step.new_key) })
    case 'rename_group_key':
      return say(copy.stepRenameKeyOf, {
        name: groupName(defs, String(step.structure ?? ''), String(step.group ?? '')),
        key: text(step.new_key),
      })
    case 'rename_value_list_key':
      return say(copy.stepRenameKeyOf, { name: valueListName(defs, String(step.key ?? '')), key: text(step.new_key) })
    case 'rename_unit_family_key':
      return say(copy.stepRenameKeyOf, { name: unitFamilyName(defs, String(step.key ?? '')), key: text(step.new_key) })
    case 'upsert_attribute': {
      const attribute = rec(step.attribute)
      return say(copy.stepSaveAttribute, { name: label(attribute?.labels) || copy.attribute })
    }
    case 'upsert_type': {
      const objectType = rec(step.object_type)
      return say(copy.stepSaveType, { name: label(objectType?.singular) || label(objectType?.labels) || copy.objectType })
    }
    case 'upsert_structure': {
      const structure = rec(step.structure)
      return say(copy.stepSaveStructure, { name: label(structure?.labels) || copy.structure })
    }
    case 'upsert_unit_family': {
      const family = rec(step.family)
      return say(copy.stepSaveUnitFamily, {
        name: label(family?.labels) || text(family?.dimension) || copy.newUnitFamily,
      })
    }
    case 'upsert_catalog':
      return copy.stepSaveCatalog
    case 'delete_catalog':
      return copy.stepDeleteCatalog
    case 'upsert_workspace_template':
      return copy.stepSaveWorkspaceTemplate
    case 'delete_workspace_template':
      return copy.stepDeleteWorkspaceTemplate
    case 'set_languages':
      return copy.stepUpdateLanguages
    default:
      return copy.stepChangeDataModel
  }
}

/** Every step in order, each with the sentence the Review dialog shows. */
export function describeModelSteps(steps: unknown, defs: Json | undefined): ModelStepText[] {
  if (!Array.isArray(steps)) return []
  return steps.flatMap((value, index) => {
    const step = rec(value)
    if (!step) return []
    const op = String(step.op ?? '')
    return [{
      key: `${index}:${op}`,
      op,
      sentence: modelStepSentence(step, defs),
      allowedTrees:
        op === 'set_structures' || (op === 'update_type' && step.structures !== undefined),
    }]
  })
}
