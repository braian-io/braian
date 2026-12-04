import { commandTitle, registryCommands, type CommandTarget } from './command-registry'
import { copy } from './i18n'
import type { PaletteItem } from './palette-model'

function subtitleFor(id: string): string {
  switch (id) {
    case 'ui:set-language':
      return copy.language
    case 'theme:toggle':
      return copy.subtitleToggleTheme
    case 'agent:open':
      return copy.subtitleAskAgent
    case 'session:sign-out':
      return copy.subtitleEndSession
    case 'session:reload-new-version':
      return copy.newVersionAvailable
    case 'layout:focus:left':
      return copy.subtitleFocusLeft
    case 'layout:focus:right':
      return copy.subtitleFocusRight
    case 'layout:focus:up':
      return copy.subtitleFocusUp
    case 'layout:focus:down':
      return copy.subtitleFocusDown
    case 'layout:move_view_left':
      return copy.subtitleMoveLeft
    case 'layout:move_view_right':
      return copy.subtitleMoveRight
    case 'layout:move_view_up':
      return copy.subtitleMoveUp
    case 'layout:move_view_down':
      return copy.subtitleMoveDown
    case 'layout:zoom':
      return copy.subtitleZoom
    case 'graph:reset-zoom':
      return copy.subtitleGraph
    case 'layout:close_view':
      return copy.subtitleCloseView
    case 'layout:split-left':
      return copy.subtitleSplitLeft
    case 'layout:split-right':
      return copy.subtitleSplitRight
    case 'layout:split-top':
      return copy.subtitleSplitTop
    case 'layout:split-bottom':
      return copy.subtitleSplitBottom
    default:
      return ''
  }
}

const titleOverrides: Record<string, (target: CommandTarget) => string> = {
  'theme:toggle': (target) => (target.theme === 'dark' ? copy.lightMode : copy.darkMode),
}

export type RegistryPaletteOptions = {
  theme?: 'dark' | 'light'
  target?: CommandTarget
}

/** Palette rows derived from registry commands marked `palette: true`. */
export function registryPaletteRows({ theme = 'dark', target = {} }: RegistryPaletteOptions = {}): PaletteItem[] {
  const paletteTarget = { ...target, theme }
  return registryCommands
    .filter((command) => command.palette === true)
    .filter((command) => !command.when || command.when(paletteTarget))
    .map((command) => {
      const row: PaletteItem = {
        id: command.id,
        group: command.group ?? 'views',
        title: titleOverrides[command.id]?.(paletteTarget) ?? commandTitle(command, paletteTarget),
        subtitle: subtitleFor(command.id),
      }
      if (command.keywords?.length) row.keywords = command.keywords
      if (command.kbd) {
        row.kbd = command.kbd
        row.shortcut = command.kbd
      }
      return row
    })
}



const LAYOUT_FOCUS_IDS = [
  'layout:focus:left',
  'layout:focus:right',
  'layout:focus:up',
  'layout:focus:down',
] as const

/** Ctrl+K rows for pane focus, derived from the shared command registry. */
export function registryLayoutFocusPaletteRows(): PaletteItem[] {
  return LAYOUT_FOCUS_IDS.map((id) => {
    const command = registryCommands.find((item) => item.id === id)
    if (!command) throw new Error(`missing registry command ${id}`)
    const row: PaletteItem = {
      id: command.id,
      group: command.group ?? 'views',
      title: commandTitle(command),
      subtitle: subtitleFor(command.id),
      keywords: command.keywords,
    }
    if (command.kbd) {
      row.kbd = command.kbd
      row.shortcut = command.kbd
    }
    return row
  })
}

export const registryLayoutFocusCommandIds = new Set<string>(LAYOUT_FOCUS_IDS)

const COLUMN_MOVE_IDS = new Set(['column:move-left', 'column:move-right'])

/** Ctrl+K rows for move-left/right, derived from the shared command registry. */
export function registryColumnMovePaletteRows(target: CommandTarget = {}): PaletteItem[] {
  return registryCommands
    .filter((command) => COLUMN_MOVE_IDS.has(command.id))
    .filter((command) => !command.when || command.when(target))
    .map((command) => {
      const header = typeof target.columnHeader === 'string' ? target.columnHeader : ''
      const row: PaletteItem = {
        id: command.id,
        group: command.group ?? 'views',
        title: commandTitle(command, target),
        subtitle: header,
        keywords: [...(command.keywords ?? []), ...(header ? [header] : [])],
      }
      if (command.kbd) {
        row.kbd = command.kbd
        row.shortcut = command.kbd
      }
      return row
    })
}

export const registryColumnMoveCommandIds = COLUMN_MOVE_IDS

export const registryPaletteCommandIds = new Set(
  registryCommands.filter((command) => command.palette === true).map((command) => command.id),
)
