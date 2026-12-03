import type { Json } from './api'
import { copy } from './i18n'

function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (token, key: string) => values[key] ?? token)
}

/** Palette progress lines. Text follows the active UI locale. */
export function stepText(op: string, args: Json = {}, typeName?: { singular?: string; plural?: string }): string {
  const query = text(args.q ?? args.text ?? args.filter)
  const plural = typeName?.plural?.trim()
  const singular = typeName?.singular?.trim()
  switch (op) {
    case 'read':
      return copy.stepReadingQuestion
    case 'search':
    case 'list_objects':
      return query
        ? fill(copy.stepFilteringOn, { query })
        : plural
          ? fill(copy.stepOpeningListOf, { plural: plural.toLowerCase() })
          : copy.stepOpeningList
    case 'ui.filter':
      return fill(copy.stepFilteringOn, { query })
    case 'ui.group':
      return copy.stepGrouping
    case 'ui.sort':
      return copy.stepSorting
    case 'ui.open_workspace':
    case 'ui.open_template':
      return copy.stepOpeningWorkspace
    case 'ui.open_changes':
      return copy.stepOpeningChanges
    case 'ui.open_view':
    case 'ui.place':
    case 'open_view':
      return copy.stepOpeningView
    case 'move_view':
    case 'move_view_left':
    case 'move_view_right':
    case 'move_view_up':
    case 'move_view_down':
      return copy.stepMovingView
    case 'split':
      return copy.stepSplitting
    case 'resize':
      return copy.stepResizing
    case 'swap':
      return copy.stepSwapping
    case 'focus':
      return copy.stepFocusing
    case 'zoom':
      return copy.stepMaximizing
    case 'close_view':
      return copy.stepClosingView
    case 'reset_layout':
      return copy.stepResettingLayout
    case 'get_layout':
      return copy.stepReadingLayout
    case 'ui.select':
    case 'get_object':
      return singular ? fill(copy.stepOpeningThe, { singular }) : copy.stepOpeningObject
    case 'ui.get_context':
      return copy.stepReadingScreen
    case 'ui.get_selection':
      return copy.stepReadingSelection
    case 'ui.select_rows':
      return copy.stepSelectingRows
    case 'ui.show_column':
    case 'ui.hide_column':
    case 'ui.move_column':
      return copy.stepChangingColumns
    case 'ui.set_theme':
      return copy.stepSwitchingTheme
    case 'ui.set_language':
      return copy.stepSwitchingLanguage
    case 'ui.export':
    case 'export':
      return copy.stepExporting
    case 'patch_object':
    case 'create_object':
    case 'mass_edit':
    case 'create_link':
    case 'rollback':
      return copy.stepPreparingProposal
    case 'list_assortments':
      return copy.stepListingSelections
    case 'assortment.save':
      return copy.stepPreparingSelection
    case 'assortment.add_members':
    case 'assortment.remove_members':
      return copy.stepPreparingSelectionChange
    case 'model.list_attribute_definitions':
      return copy.stepListingAttributes
    case 'model.attribute_usage':
      return copy.stepReadingUsage
    case 'model.command':
    case 'model.draft':
    case 'model.move_class':
    case 'model.add_attribute':
    case 'model.remove_attribute':
    case 'model.reorder_attributes':
    case 'model.create_attribute':
    case 'model.attach_attribute':
    case 'model.detach_attribute':
    case 'model.update_attribute':
    case 'model.create_class':
    case 'model.create_group':
    case 'model.rename_type_key':
    case 'model.rename_attribute_key':
    case 'model.rename_structure_key':
    case 'model.rename_group_key':
    case 'model.rename_value_list_key':
    case 'model.rename_unit_family_key':
    case 'model.rename_group':
    case 'model.move_group':
    case 'model.duplicate_group':
    case 'model.delete_group':
    case 'model.set_parent':
      return copy.stepPreparingModel
    default:
      return fill(copy.stepRunning, { op })
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}
