import { api, type Json } from './api'
import { copy } from './i18n'
import { uniqueNonEmpty } from './lib/unique'
import { pluralOf } from './type-labels'
import {
  loadSetFieldTargets,
  setFieldFailureMessage,
  setFieldNeedsConfirm,
  setFieldNoun,
  writeSetField,
  type SetFieldFailure,
  type SetFieldTarget,
  type SetFieldWriteResult,
} from './set-field'

export type TreeDropMode = 'add' | 'move'

export type TreeDropDecision =
  | {
      accept: true
      mode: TreeDropMode
      hint: string
      /** Plain count question when more than one row is dropped. One row writes directly. */
      confirm: string | null
      /** One structure. Add keeps the other nodes; move replaces them. */
      groups: Record<string, GroupPatchValue>
    }
  | { accept: false; reason: 'loading' | 'denied'; hint: string }

type StructureRef = { id: string; key: string }

/** A placement write for one structure. A string replaces. `add` keeps the other nodes. */
export type GroupPatchValue = string | { add: string } | { remove: string } | null

/**
 * Add keeps every other node in this structure. Move leaves the object only
 * in the target node. `unplaced` clears this structure either way.
 */
export function treeDropGroups(
  structureKey: string,
  groupKey: string,
  mode: TreeDropMode,
): Record<string, GroupPatchValue> {
  if (!structureKey) return {}
  if (groupKey === 'unplaced') return { [structureKey]: null }
  if (mode === 'add') return { [structureKey]: { add: groupKey } }
  return { [structureKey]: groupKey }
}

export function treeDropNeedsConfirm(count: number): boolean {
  return setFieldNeedsConfirm(count)
}

export function treeDropVerb(mode: TreeDropMode): string {
  return mode === 'move' ? copy.treeDropMove : copy.treeDropAdd
}

/** Lowercase plural when every row shares a type, otherwise "objects". */
export function treeDropNoun(defs: Json | undefined, typeKeys: string[]): string {
  const unique = uniqueNonEmpty(typeKeys)
  if (unique.length !== 1) return copy.setFieldObjects
  return setFieldNoun(pluralOf(defs, unique[0] ?? '', 'en'))
}

export function treeDropHint(mode: TreeDropMode, groupLabel: string, count: number, noun: string): string {
  const verb = treeDropVerb(mode)
  if (count > 1) {
    return copy.treeDropMany
      .replaceAll('{verb}', verb)
      .replaceAll('{count}', String(count))
      .replaceAll('{noun}', noun)
      .replaceAll('{group}', groupLabel)
  }
  return copy.treeDropOne.replaceAll('{verb}', verb).replaceAll('{group}', groupLabel)
}

export function treeDropConfirmMessage(mode: TreeDropMode, groupLabel: string, count: number, noun: string): string {
  const verb = treeDropVerb(mode)
  return copy.treeDropConfirm
    .replaceAll('{verb}', verb)
    .replaceAll('{count}', String(count))
    .replaceAll('{noun}', noun)
    .replaceAll('{group}', groupLabel)
}

/** A type may sit in this tree. Missing `structures` means any tree; an empty list means none. */
export function typeFitsStructure(defs: Json | undefined, typeKey: string, structure: StructureRef): boolean {
  const type = ((defs?.types as Json[] | undefined) ?? []).find((item) => String(item.key ?? '') === typeKey)
  if (!type || type.kind === 'link') return false
  if (type.structures == null) return true
  if (!Array.isArray(type.structures) || type.structures.length === 0) return false
  const allowed = type.structures.map(String)
  return allowed.includes(structure.id) || allowed.includes(structure.key)
}

export function treeDropDeniedMessage(defs: Json | undefined, typeKeys: string[], structureLabel: string): string {
  const unique = uniqueNonEmpty(typeKeys)
  const names = unique.map((key) => pluralOf(defs, key, 'en') || key)
  const types = names.length > 0 ? names.join(' and ') : copy.setFieldObjects
  return copy.treeDropDenied.replaceAll('{types}', types).replaceAll('{structure}', structureLabel)
}

/** Refuse the whole drop when any dragged type cannot belong in the structure. */
export function treeDropDecision(input: {
  loading: boolean
  defs?: Json
  structureId: string
  structureKey: string
  structureLabel: string
  groupKey: string
  groupLabel: string
  draggedTypes: string[]
  mode: TreeDropMode
}): TreeDropDecision {
  if (input.loading && !input.defs) {
    return { accept: false, reason: 'loading', hint: copy.treeDropLoading }
  }
  const structure = { id: input.structureId, key: input.structureKey }
  const blocked = input.draggedTypes.filter((typeKey) => !typeFitsStructure(input.defs, typeKey, structure))
  if (input.draggedTypes.length === 0 || blocked.length > 0) {
    return {
      accept: false,
      reason: 'denied',
      hint: treeDropDeniedMessage(input.defs, blocked.length > 0 ? blocked : input.draggedTypes, input.structureLabel),
    }
  }
  const noun = treeDropNoun(input.defs, input.draggedTypes)
  const count = input.draggedTypes.length
  return {
    accept: true,
    mode: input.mode,
    hint: treeDropHint(input.mode, input.groupLabel, count, noun),
    confirm: treeDropNeedsConfirm(count)
      ? treeDropConfirmMessage(input.mode, input.groupLabel, count, noun)
      : null,
    groups: treeDropGroups(input.structureKey, input.groupKey, input.mode),
  }
}

/**
 * Set one structure group on each object with `PATCH /v1/objects/{id}`.
 * A failure leaves the rows already written in place.
 */
export async function commitTreeDrop(input: {
  targets: SetFieldTarget[]
  groups: Record<string, GroupPatchValue>
  onSaved?: (saved: Json, id: string) => Promise<void>
}): Promise<SetFieldWriteResult> {
  return writeSetField({
    targets: input.targets,
    values: {},
    patch: async (target) => {
      const saved = await api.patch('/v1/objects/{id}', {
        params: { path: { id: target.id }, header: { 'If-Match': target.version } },
        body: { groups: input.groups },
      }) as Json
      if (saved.proposal_id || saved.needs_approval === true) {
        throw new Error(copy.treeDropProposal)
      }
      await input.onSaved?.({ ...saved, id: String(saved.id ?? target.id) }, target.id)
    },
  })
}

export async function loadTreeDropTargets(
  ids: string[],
  knownVersions: ReadonlyMap<string, number>,
): Promise<{ targets: SetFieldTarget[]; failed: SetFieldFailure[] }> {
  return loadSetFieldTargets(ids, knownVersions, async (id) => {
    const object = await api.get('/v1/objects/{id}', { params: { path: { id } } })
    return Number(object.version ?? 0)
  })
}

export function treeDropFailureMessage(failed: SetFieldFailure[], applied: number): string {
  return setFieldFailureMessage(failed, applied)
}
