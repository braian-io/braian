import { copy } from './i18n'
import type { PaletteItem } from './palette-model'

export type ModelHint = { title: string; subtitle: string }

function review() {
  return copy.modelReviewSubtitle
}

/** Palette hint. The server `interpret` is the source of truth for the draft. */
export function modelCommandTitle(query: string): ModelHint | null {
  const text = query.trim()
  if (!text) return null
  const add = text.match(/^add attribute\s+(.+?)\s+to\s+(.+)$/i)
  if (add) return { title: copy.modelAddAttribute.replace('{attribute}', add[1] ?? '').replace('{type}', add[2] ?? ''), subtitle: review() }
  const remove = text.match(/^remove attribute\s+(.+?)\s+from\s+(.+)$/i)
  if (remove) return { title: copy.modelRemoveAttribute.replace('{attribute}', remove[1] ?? '').replace('{type}', remove[2] ?? ''), subtitle: review() }
  if (/^rename (?:attribute |type |structure |group |value list |unit family )?key\b/i.test(text)) {
    return { title: copy.modelRenameKeyTitle.replace('{rest}', text.replace(/^rename\s+/i, '')), subtitle: review() }
  }
  const group = text.match(/^(add|rename|move|duplicate|delete) group\s+(.+)$/i)
  if (group) {
    const verb = group[1].toLowerCase()
    const title = verb === 'add'
      ? copy.modelAddGroup
      : verb === 'rename'
        ? copy.modelRenameGroup
        : verb === 'move'
          ? copy.modelMoveGroup
          : verb === 'duplicate'
            ? copy.modelDuplicateGroup
            : copy.modelDeleteGroup
    return { title: `${title} ${group[2]}`, subtitle: review() }
  }
  const move = text.match(/^move(?:\s+class)?\s+(.+?)\s+to\s+(.+)$/i)
  if (move) return { title: copy.modelMove.replace('{from}', move[1] ?? '').replace('{to}', move[2] ?? ''), subtitle: review() }
  return null
}

export function assortmentSaveTitle(query: string): { title: string; name: string } | null {
  const match = query.trim().match(/^save (?:assortment|selection)\s+(.+)$/i)
  const name = match?.[1]?.trim() ?? ''
  if (!name) return null
  return { title: copy.modelSaveSelection.replace('{name}', name), name }
}

export function withModelCommand(query: string, rows: PaletteItem[]): PaletteItem[] {
  const save = assortmentSaveTitle(query)
  const model = modelCommandTitle(query)
  const hint = save
    ? { id: 'best:assortment:save', sourceId: 'assortment:save', title: save.title, subtitle: review() }
    : model
      ? { id: 'best:model:command', sourceId: 'model:command', title: model.title, subtitle: review() }
      : null
  if (!hint) return rows
  const command: PaletteItem = {
    id: hint.id,
    sourceId: hint.sourceId,
    group: 'model',
    title: hint.title,
    subtitle: hint.subtitle,
  }
  const rest = rows.filter((row) => row.id !== command.id && row.sourceId !== command.sourceId)
  const recentCount = rest.filter((row) => row.group === 'recent').length
  rest.splice(recentCount, 0, command)
  return rest
}
