// Playwright against its own Postgres database and Typesense alias.
// The demo database used by `just dev` is not written.
//
// BRAIAN_BIN, when set, is the server binary. CI points it at the profile.ci
// binary built once per workflow so this script does not compile.
// BRAIAN_E2E_SHARDS / BRAIAN_E2E_SHARD select one weighted bin. CI gives each
// shard its own runner, Postgres and Typesense.
// BRAIAN_E2E_WORKERS (default 1) splits that bin across processes. Workers stay
// at 1 inside each Playwright process so tests in one file keep their order.
// BRAIAN_E2E_ISOLATE=1 (also the default when there is more than one shard or
// worker) drops the database and starts a new API, seed and search alias
// before every spec file. A shared database lets an earlier file's saved view
// columns make a later file edit the wrong row.
// BRAIAN_E2E_PSQL_MODE=direct administers the database with psql and
// DATABASE_URL instead of `docker compose exec`, for runners without a socket.

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const debugBinary = `${root}/target/debug/braian${process.platform === 'win32' ? '.exe' : ''}`

const specs = [
  'e2e/smoke.spec.ts',
  'e2e/drag.spec.ts',
  'e2e/dock-view-menu.spec.ts',
  'e2e/layout.spec.ts',
  'e2e/focus-styles.spec.ts',
  'e2e/design-polish-low-rows.spec.ts',
  'e2e/graph.spec.ts',
  'e2e/row128-type-menu.spec.ts',
  'e2e/row128b-object-node-links.spec.ts',
  'e2e/row128c-graph-link-flow.spec.ts',
  'e2e/row128d-link-flow-polish.spec.ts',
  'e2e/row128e-picker-on-top.spec.ts',
  'e2e/row128f-graph-camera.spec.ts',
  'e2e/row128g-graph-menu-fit.spec.ts',
  'e2e/row226-graph-fixes.spec.ts',
  'e2e/row223-graph-keyboard.spec.ts',
  'e2e/row243-graph-fit.spec.ts',
  'e2e/row251-220-graph-full-toolbar.spec.ts',
  'e2e/history.spec.ts',
  'e2e/history-restore-inline.spec.ts',
  'e2e/row262-restore-review.spec.ts',
  'e2e/import.spec.ts',
  'e2e/row118-import-mappings.spec.ts',
  'e2e/row344-import-catalog.spec.ts',
  'e2e/structure.spec.ts',
  'e2e/group-filter.spec.ts',
  'e2e/type-workspace.spec.ts',
  'e2e/type-template-peer.spec.ts',
  'e2e/pane-scroll.spec.ts',
  'e2e/model-tree.spec.ts',
  'e2e/change-flow.spec.ts',
  'e2e/row221-review-keyboard.spec.ts',
  'e2e/row222-delete-type-workspace.spec.ts',
  'e2e/proposal-lifecycle.spec.ts',
  'e2e/config-apply.spec.ts',
  'e2e/config-drop.spec.ts',
  'e2e/record.spec.ts',
  'e2e/detail-name-edit-flicker.spec.ts',
  'e2e/description-hover.spec.ts',
  'e2e/field-picker.spec.ts',
  'e2e/unit-field-single-choice.spec.ts',
  'e2e/column-prefs-multitab.spec.ts',
  'e2e/object-table-default-columns.spec.ts',
  'e2e/grid-focus-select.spec.ts',
  'e2e/row327a-table-selection.spec.ts',
  'e2e/row327b-delete-copy-tsv.spec.ts',
  'e2e/row327c-set-field.spec.ts',
  'e2e/row327d-drag-to-tree.spec.ts',
  'e2e/row327e-group-link.spec.ts',
  'e2e/row339-multi-membership.spec.ts',
  'e2e/row342-catalog-references.spec.ts',
  'e2e/row327f-union.spec.ts',
  'e2e/row327g-ask-agent.spec.ts',
  'e2e/row269-instant-detail-arrow.spec.ts',
  'e2e/row270-open-structure.spec.ts',
  'e2e/column-drag-and-system-fields.spec.ts',
  'e2e/column-move-target.spec.ts',
  'e2e/column-move-race.spec.ts',
  'e2e/table-flash-sort-palette.spec.ts',
  'e2e/move-col-flash-sse.spec.ts',
  'e2e/palette-root-focus.spec.ts',
  'e2e/palette-query-focus.spec.ts',
  'e2e/nested-chrome.spec.ts',
  'e2e/palette-home-end.spec.ts',
  'e2e/palette-list-keyboard-scroll.spec.ts',
  'e2e/palette-stack.spec.ts',
  'e2e/palette-drill.spec.ts',
  'e2e/agent-tab.spec.ts',
  'e2e/agent-presence.spec.ts',
  'e2e/agent-session.spec.ts',
  'e2e/agent-rename.spec.ts',
  'e2e/agent-chat-dock.spec.ts',
  'e2e/row281-agent-dock-reload.spec.ts',
  'e2e/row282-hold-arrow-no-reload.spec.ts',
  'e2e/row283-object-table-arrow-scroll.spec.ts',
  'e2e/agent-chat-pane.spec.ts',
  'e2e/agent-chat-keyboard.spec.ts',
  'e2e/row265-ctrl-j-compose.spec.ts',
  'e2e/row280-agent-focus.spec.ts',
  'e2e/open-type-view-ready.spec.ts',
  'e2e/duplicate-type-views.spec.ts',
  'e2e/legacy-model-workspace.spec.ts',
  'e2e/dangling-model-workspace.spec.ts',
  'e2e/row264-layout-repair-personal.spec.ts',
  'e2e/inline-cell-edit.spec.ts',
  'e2e/row49-inline-table-edit.spec.ts',
  'e2e/no-success-toasts.spec.ts',
  'e2e/write-error.spec.ts',
  'e2e/create-dialog.spec.ts',
  'e2e/link-picker.spec.ts',
  'e2e/link-drag.spec.ts',
  'e2e/link-to-submenu.spec.ts',
  'e2e/context-menu-placement.spec.ts',
  'e2e/cell-editor-unloaded-value.spec.ts',
  'e2e/model-table-row-selection.spec.ts',
  'e2e/grid-inline-edit-geometry.spec.ts',
  'e2e/list-values-mappings-row-selection.spec.ts',
  'e2e/new-selection-draft.spec.ts',
  'e2e/edit-selection-click.spec.ts',
  'e2e/dynamic-selections.spec.ts',
  'e2e/row232-selections-polish.spec.ts',
  'e2e/row233-manual-selection.spec.ts',
  'e2e/row317-selection-members-proposal.spec.ts',
  'e2e/agent-selection-names.spec.ts',
  'e2e/cell-edit-key-guard.spec.ts',
  'e2e/status-select-cell-edit.spec.ts',
  'e2e/persist-active-workspace.spec.ts',
  'e2e/delete-workspace.spec.ts',
  'e2e/template-picker.spec.ts',
  'e2e/shortcut-registry.spec.ts',
  'e2e/user-menu.spec.ts',
  'e2e/row219-menu-tab-focus.spec.ts',
  'e2e/new-version-status.spec.ts',
  'e2e/view-source-type.spec.ts',
  'e2e/view-source-label-picker.spec.ts',
  'e2e/view-source-lock.spec.ts',
  'e2e/peer-source.spec.ts',
  'e2e/peer-source-empty.spec.ts',
  'e2e/peer-source-chain.spec.ts',
  'e2e/select-source-target.spec.ts',
  'e2e/select-source-reload.spec.ts',
  'e2e/select-source-derivable.spec.ts',
  'e2e/source-all-explicit.spec.ts',
  'e2e/row41-structure-tree-auto-link.spec.ts',
  'e2e/tree-group-table.spec.ts',
  'e2e/tree-show-entities.spec.ts',
  'e2e/row272-peer-label-selection.spec.ts',
  'e2e/row273-cross-table-group-label.spec.ts',
  'e2e/row307-units-v2.spec.ts',
  'e2e/row307-new-family-dialog.spec.ts',
  'e2e/link-source-repair.spec.ts',
  'e2e/link-types.spec.ts',
  'e2e/save-confirm.spec.ts',
  'e2e/row120-type-attributes-batch.spec.ts',
  'e2e/row421-type-attributes-draft-persist.spec.ts',
  'e2e/row422-type-attributes-draft-patch-persist.spec.ts',
  'e2e/row309-model-reload-banner.spec.ts',
  'e2e/model-table-autosave.spec.ts',
  'e2e/row308-attribute-description.spec.ts',
  'e2e/row47-attribute-properties.spec.ts',
  'e2e/row47-link-types.spec.ts',
  'e2e/row47-ordering.spec.ts',
  'e2e/row47-type-header-leave.spec.ts',
  'e2e/attribute-table-bool-columns.spec.ts',
  'e2e/switch-catalog-view.spec.ts',
  'e2e/row261-views-race.spec.ts',
  'e2e/row252-catalogs-table.spec.ts',
  'e2e/row292-catalog-followups.spec.ts',
  'e2e/z-catalogs.spec.ts',
  'e2e/row343-demo-catalogs.spec.ts',
  'e2e/readable-urls.spec.ts',
  'e2e/row129-allowed-trees.spec.ts',
  'e2e/row129c-allowed-trees-review.spec.ts',
  'e2e/row129d-allowed-trees-polish.spec.ts',
  'e2e/row129e-allowed-trees-input.spec.ts',
  'e2e/row129f-allowed-trees-state-lock.spec.ts',
  'e2e/row209-workspace-new-button.spec.ts',
  'e2e/row236-select-fields-path.spec.ts',
  'e2e/fields-picker-single-hit-list.spec.ts',
  'e2e/row237-unit-display-select-fields.spec.ts',
  'e2e/measure-unit-inline-edit.spec.ts',
  'e2e/detail-measure-draft-save.spec.ts',
  'e2e/detail-measure-skip-blur.spec.ts',
  'e2e/detail-measure-unchanged-format.spec.ts',
  'e2e/detail-autosave.spec.ts',
  'e2e/row211-new-from-template.spec.ts',
  'e2e/row213-open-view.spec.ts',
  'e2e/row213b-add-view-clone.spec.ts',
  'e2e/row216-delete-object.spec.ts',
  'e2e/row216b-delete-fixes.spec.ts',
  'e2e/row217-detail-deleted.spec.ts',
  'e2e/row227-trash-table.spec.ts',
  'e2e/row218-sort-reload.spec.ts',
  'e2e/row238-detail-save.spec.ts',
  'e2e/row57-save-once.spec.ts',
  'e2e/row231-draft-flow.spec.ts',
  'e2e/row239-detail-width.spec.ts',
  'e2e/row240-contrast.spec.ts',
  'e2e/row250-detail-header-actions.spec.ts',
  'e2e/row242-search-reset.spec.ts',
  'e2e/row229-search-isolation.spec.ts',
  'e2e/row230-links-polish.spec.ts',
  'e2e/row275-invalid-table-sort.spec.ts',
  'e2e/ui-language.spec.ts',
]

// Explicit compose targeting. The default keeps `just up` and CI on the
// repository project, braian. Set BRAIAN_E2E_COMPOSE_PROJECT (for example
// braian-e2e-170) to keep containers, network and named volumes separate.
const composeProject =
  process.env.BRAIAN_E2E_COMPOSE_PROJECT || process.env.COMPOSE_PROJECT_NAME || 'braian'
// When set, compose uses this env file instead of the implicit .env in the
// project directory. Isolated runs point it at a throwaway file with synthetic
// credentials.
const composeEnvFile = process.env.BRAIAN_E2E_COMPOSE_ENV_FILE

function composeArgs(args) {
  const prefix = ['compose', '--project-name', composeProject]
  if (composeEnvFile) prefix.push('--env-file', composeEnvFile)
  return [...prefix, ...args]
}

// BRAIAN_E2E_SPEC narrows the suite, for example readable-urls.spec.ts or
// e2e/readable-urls.spec.ts. Comma-separated values are accepted. Unset keeps
// every spec.
function selectedSpecs() {
  const raw = process.env.BRAIAN_E2E_SPEC
  if (!raw) return specs
  const wanted = raw.split(',').map((value) => value.trim()).filter(Boolean)
  if (wanted.length === 0) return specs
  const matches = (file, value) =>
    file === value || file === `e2e/${value}` || file.endsWith(`/${value}`)
  const matched = specs.filter((file) => wanted.some((value) => matches(file, value)))
  const unmatched = wanted.filter((value) => !specs.some((file) => matches(file, value)))
  if (unmatched.length > 0) {
    console.error(`BRAIAN_E2E_SPEC matched no spec: ${unmatched.join(', ')}`)
    process.exit(1)
  }
  return matched
}

const runSpecs = selectedSpecs()

function positiveInt(name, fallback) {
  const raw = process.env[name] || fallback
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1) {
    console.error(`${name} must be a positive integer, got ${raw}`)
    process.exit(1)
  }
  return parsed
}

function shardIndex(count) {
  const raw = process.env.BRAIAN_E2E_SHARD || '0'
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= count) {
    console.error(`BRAIAN_E2E_SHARD must be an integer in 0..${count - 1}, got ${raw}`)
    process.exit(1)
  }
  return parsed
}

// Per-file share of the Playwright step in seconds; `reseedSeconds` adds the
// database reset and API start on top. Recalibrated 2026-11-12 a second time
// from actual per-file Playwright durations on PR #312 after-runs 966 (shard
// 7) and 967 (all eight shards). The first calibration split each baseline
// shard total in proportion to the old weights, which left several files far
// too light: column-move-race stayed at 6s but ran 1.7–1.8m, and layout stayed
// at 15s but ran 1.1–1.3m. Those two files plus other underweights landed in
// shard 7 and pushed the first after median to 8m07s, short of the 7m56s
// target. The map below uses ceil(seconds) of the observed file time (the
// maximum where 966 and 967 both measured a file). Test count is still a
// poor weight. A file missing from this map uses 4s per test as a
// conservative placeholder.
const measuredSeconds = {
  'e2e/smoke.spec.ts': 11,
  'e2e/drag.spec.ts': 35,
  'e2e/dock-view-menu.spec.ts': 18,
  'e2e/layout.spec.ts': 78,
  'e2e/focus-styles.spec.ts': 55,
  'e2e/design-polish-low-rows.spec.ts': 15,
  'e2e/graph.spec.ts': 23,
  'e2e/row128-type-menu.spec.ts': 42,
  'e2e/row128b-object-node-links.spec.ts': 24,
  'e2e/row128c-graph-link-flow.spec.ts': 30,
  'e2e/row128d-link-flow-polish.spec.ts': 44,
  'e2e/row128e-picker-on-top.spec.ts': 28,
  'e2e/row128f-graph-camera.spec.ts': 66,
  'e2e/row128g-graph-menu-fit.spec.ts': 59,
  'e2e/row226-graph-fixes.spec.ts': 70,
  'e2e/row223-graph-keyboard.spec.ts': 50,
  'e2e/row243-graph-fit.spec.ts': 55,
  'e2e/row251-220-graph-full-toolbar.spec.ts': 45,
  'e2e/history.spec.ts': 5,
  'e2e/restore-dialog.spec.ts': 8,
  'e2e/row262-restore-dialog-dismiss.spec.ts': 35,
  'e2e/import.spec.ts': 3,
  'e2e/row118-import-mappings.spec.ts': 90,
  'e2e/row344-import-catalog.spec.ts': 100,
  'e2e/structure.spec.ts': 8,
  'e2e/group-filter.spec.ts': 7,
  'e2e/type-workspace.spec.ts': 7,
  'e2e/type-template-peer.spec.ts': 4,
  'e2e/pane-scroll.spec.ts': 5,
  'e2e/model-tree.spec.ts': 4,
  'e2e/change-flow.spec.ts': 15,
  'e2e/row221-review-keyboard.spec.ts': 40,
  'e2e/row222-delete-type-workspace.spec.ts': 55,
  'e2e/proposal-lifecycle.spec.ts': 27,
  'e2e/config-apply.spec.ts': 3,
  'e2e/config-drop.spec.ts': 7,
  'e2e/record.spec.ts': 4,
  'e2e/detail-name-edit-flicker.spec.ts': 35,
  'e2e/description-hover.spec.ts': 50,
  'e2e/field-picker.spec.ts': 45,
  'e2e/unit-field-single-choice.spec.ts': 40,
  'e2e/column-prefs-multitab.spec.ts': 19,
  'e2e/object-table-default-columns.spec.ts': 6,
  'e2e/grid-focus-select.spec.ts': 75,
  'e2e/row327a-table-selection.spec.ts': 80,
  'e2e/row327b-delete-copy-tsv.spec.ts': 100,
  'e2e/row327c-set-field.spec.ts': 120,
  'e2e/row327d-drag-to-tree.spec.ts': 180,
  'e2e/row339-multi-membership.spec.ts': 180,
  'e2e/row327f-union.spec.ts': 180,
  'e2e/row327g-ask-agent.spec.ts': 120,
  'e2e/row269-instant-detail-arrow.spec.ts': 49,
  'e2e/row270-open-structure.spec.ts': 20,
  'e2e/column-drag-and-system-fields.spec.ts': 13,
  'e2e/column-move-target.spec.ts': 19,
  'e2e/column-move-race.spec.ts': 108,
  'e2e/table-flash-sort-palette.spec.ts': 19,
  'e2e/move-col-flash-sse.spec.ts': 16,
  'e2e/palette-root-focus.spec.ts': 6,
  'e2e/palette-query-focus.spec.ts': 8,
  'e2e/nested-chrome.spec.ts': 6,
  'e2e/palette-home-end.spec.ts': 8,
  'e2e/palette-list-keyboard-scroll.spec.ts': 10,
  'e2e/palette-stack.spec.ts': 5,
  'e2e/palette-drill.spec.ts': 26,
  'e2e/agent-tab.spec.ts': 53,
  'e2e/agent-presence.spec.ts': 42,
  'e2e/agent-session.spec.ts': 32,
  'e2e/agent-rename.spec.ts': 5,
  'e2e/agent-chat-dock.spec.ts': 80,
  'e2e/row281-agent-dock-reload.spec.ts': 300,
  'e2e/row282-hold-arrow-no-reload.spec.ts': 35,
  'e2e/row283-object-table-arrow-scroll.spec.ts': 30,
  'e2e/agent-chat-pane.spec.ts': 20,
  'e2e/agent-chat-keyboard.spec.ts': 60,
  'e2e/row265-ctrl-j-compose.spec.ts': 70,
  'e2e/row280-agent-focus.spec.ts': 50,
  'e2e/open-type-view-ready.spec.ts': 4,
  'e2e/duplicate-type-views.spec.ts': 6,
  'e2e/legacy-model-workspace.spec.ts': 6,
  'e2e/dangling-model-workspace.spec.ts': 8,
  'e2e/row264-layout-repair-personal.spec.ts': 15,
  'e2e/inline-cell-edit.spec.ts': 7,
  'e2e/row49-inline-table-edit.spec.ts': 90,
  'e2e/no-success-toasts.spec.ts': 25,
  'e2e/write-error.spec.ts': 5,
  'e2e/create-dialog.spec.ts': 45,
  'e2e/link-picker.spec.ts': 15,
  'e2e/link-drag.spec.ts': 51,
  'e2e/link-to-submenu.spec.ts': 3,
  'e2e/context-menu-placement.spec.ts': 4,
  'e2e/cell-editor-unloaded-value.spec.ts': 9,
  'e2e/model-table-row-selection.spec.ts': 6,
  'e2e/grid-inline-edit-geometry.spec.ts': 25,
  'e2e/list-values-mappings-row-selection.spec.ts': 7,
  'e2e/new-selection-draft.spec.ts': 4,
  'e2e/edit-selection-click.spec.ts': 17,
  'e2e/dynamic-selections.spec.ts': 8,
  'e2e/row232-selections-polish.spec.ts': 60,
  'e2e/row233-manual-selection.spec.ts': 30,
  'e2e/row317-selection-members-proposal.spec.ts': 90,
  'e2e/agent-selection-names.spec.ts': 120,
  'e2e/cell-edit-key-guard.spec.ts': 5,
  'e2e/status-select-cell-edit.spec.ts': 9,
  'e2e/persist-active-workspace.spec.ts': 7,
  'e2e/delete-workspace.spec.ts': 13,
  'e2e/template-picker.spec.ts': 10,
  'e2e/shortcut-registry.spec.ts': 9,
  'e2e/user-menu.spec.ts': 13,
  'e2e/row219-menu-tab-focus.spec.ts': 12,
  'e2e/new-version-status.spec.ts': 4,
  'e2e/view-source-type.spec.ts': 5,
  'e2e/view-source-label-picker.spec.ts': 12,
  'e2e/view-source-lock.spec.ts': 50,
  'e2e/peer-source.spec.ts': 6,
  'e2e/peer-source-empty.spec.ts': 7,
  'e2e/peer-source-chain.spec.ts': 5,
  'e2e/select-source-target.spec.ts': 10,
  'e2e/select-source-reload.spec.ts': 9,
  'e2e/select-source-derivable.spec.ts': 15,
  'e2e/source-all-explicit.spec.ts': 6,
  'e2e/row41-structure-tree-auto-link.spec.ts': 8,
  'e2e/tree-group-table.spec.ts': 70,
  'e2e/tree-show-entities.spec.ts': 55,
  'e2e/row272-peer-label-selection.spec.ts': 14,
  'e2e/row273-cross-table-group-label.spec.ts': 60,
  'e2e/row307-units-v2.spec.ts': 90,
  'e2e/row307-new-family-dialog.spec.ts': 120,
  'e2e/link-source-repair.spec.ts': 4,
  'e2e/link-types.spec.ts': 18,
  'e2e/save-confirm.spec.ts': 16,
  'e2e/row120-type-attributes-batch.spec.ts': 15,
  'e2e/row421-type-attributes-draft-persist.spec.ts': 30,
  'e2e/row422-type-attributes-draft-patch-persist.spec.ts': 20,
  'e2e/row309-model-reload-banner.spec.ts': 18,
  'e2e/model-table-autosave.spec.ts': 18,
  'e2e/row308-attribute-description.spec.ts': 90,
  'e2e/row47-attribute-properties.spec.ts': 90,
  'e2e/row47-link-types.spec.ts': 120,
  'e2e/row47-ordering.spec.ts': 180,
  'e2e/row47-type-header-leave.spec.ts': 180,
  'e2e/attribute-table-bool-columns.spec.ts': 12,
  'e2e/switch-catalog-view.spec.ts': 5,
  'e2e/row261-views-race.spec.ts': 25,
  'e2e/row252-catalogs-table.spec.ts': 8,
  'e2e/row292-catalog-followups.spec.ts': 6,
  'e2e/z-catalogs.spec.ts': 13,
  'e2e/row343-demo-catalogs.spec.ts': 20,
  'e2e/readable-urls.spec.ts': 44,
  'e2e/row129-allowed-trees.spec.ts': 15,
  'e2e/row129c-allowed-trees-review.spec.ts': 23,
  'e2e/row129d-allowed-trees-polish.spec.ts': 40,
  'e2e/row129e-allowed-trees-input.spec.ts': 30,
  'e2e/row129f-allowed-trees-state-lock.spec.ts': 16,
  'e2e/row209-workspace-new-button.spec.ts': 25,
  'e2e/row236-select-fields-path.spec.ts': 45,
  'e2e/fields-picker-single-hit-list.spec.ts': 45,
  'e2e/row237-unit-display-select-fields.spec.ts': 55,
  'e2e/measure-unit-inline-edit.spec.ts': 105,
  'e2e/detail-measure-draft-save.spec.ts': 50,
  'e2e/detail-measure-skip-blur.spec.ts': 50,
  'e2e/detail-measure-unchanged-format.spec.ts': 50,
  'e2e/detail-autosave.spec.ts': 90,
  'e2e/row211-new-from-template.spec.ts': 40,
  'e2e/row213-open-view.spec.ts': 30,
  'e2e/row213b-add-view-clone.spec.ts': 35,
  'e2e/row216-delete-object.spec.ts': 8,
  'e2e/row216b-delete-fixes.spec.ts': 21,
  'e2e/row217-detail-deleted.spec.ts': 50,
  'e2e/row227-trash-table.spec.ts': 10,
  'e2e/row218-sort-reload.spec.ts': 45,
  'e2e/row238-detail-save.spec.ts': 45,
  'e2e/row57-save-once.spec.ts': 70,
  'e2e/row231-draft-flow.spec.ts': 90,
  'e2e/row239-detail-width.spec.ts': 45,
  'e2e/row240-contrast.spec.ts': 45,
  'e2e/row250-detail-header-actions.spec.ts': 28,
  'e2e/row242-search-reset.spec.ts': 200,
  'e2e/row229-search-isolation.spec.ts': 240,
  'e2e/row230-links-polish.spec.ts': 90,
  'e2e/row275-invalid-table-sort.spec.ts': 200,
  'e2e/ui-language.spec.ts': 40,
}

const reseedSeconds = 4

function fileWeight(file) {
  const measured = measuredSeconds[file]
  if (measured) return measured + reseedSeconds
  const text = readFileSync(join(root, 'apps/web', file), 'utf8')
  const matches = text.match(/^\s*test(?:\.[A-Za-z]+)?\(/gm)
  const tests = matches ? matches.length : 1
  return tests * 4 + reseedSeconds
}

// Longest-first assignment. Each file still runs on one database, in its
// original relative order. The previous list-order pack left field-picker
// and layout on the same worker, so that process ran about a minute longer.
// Empty bins stay in place so shard N is stable.
function assign(list, workers) {
  const bins = Array.from({ length: workers }, () => ({ files: [], weight: 0 }))
  const ranked = [...list].sort((a, b) => fileWeight(b) - fileWeight(a) || list.indexOf(a) - list.indexOf(b))
  for (const file of ranked) {
    let lightest = bins[0]
    for (const bin of bins) {
      if (bin.weight < lightest.weight) lightest = bin
    }
    lightest.files.push(file)
    lightest.weight += fileWeight(file)
  }
  const order = new Map(list.map((file, index) => [file, index]))
  return bins.map((bin) => bin.files.sort((a, b) => order.get(a) - order.get(b)))
}

function partition(list, workers) {
  return assign(list, workers).filter((files) => files.length > 0)
}

function withDatabase(url, name) {
  const queryAt = url.indexOf('?')
  const base = queryAt === -1 ? url : url.slice(0, queryAt)
  const query = queryAt === -1 ? '' : url.slice(queryAt)
  const slash = base.lastIndexOf('/')
  return `${base.slice(0, slash + 1)}${name}${query}`
}

// BRAIAN_E2E_PSQL_MODE=direct runs psql against DATABASE_URL instead of
// `docker compose exec`. That lets a containerized runner administer its own
// database without the Docker socket. The URL always targets the maintenance
// database, so the API's database is never assumed to exist yet. Unset keeps
// the existing project-scoped compose path.
function psql(sql) {
  if (process.env.BRAIAN_E2E_PSQL_MODE === 'direct') {
    const url = process.env.DATABASE_URL
    if (!url) {
      console.error('BRAIAN_E2E_PSQL_MODE=direct needs DATABASE_URL')
      process.exit(1)
    }
    execFileSync(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-c', sql, withDatabase(url, 'postgres')],
      { cwd: root, stdio: 'pipe', env: { ...process.env, PGCONNECT_TIMEOUT: process.env.PGCONNECT_TIMEOUT || '10' } },
    )
    return
  }
  const user = process.env.POSTGRES_USER || 'braian'
  execFileSync(
    'docker',
    composeArgs(['exec', '-T', 'postgres', 'psql', '-U', user, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql]),
    { cwd: root, stdio: 'pipe' },
  )
}

function databaseNameOk(name) {
  return /^[a-z][a-z0-9_]*$/.test(name)
}

function ensureDatabase(name) {
  if (!databaseNameOk(name)) throw new Error(`refusing database name ${name}`)
  try {
    psql(`CREATE DATABASE ${name}`)
  } catch (error) {
    const text = `${error.stderr ?? ''} ${error.stdout ?? ''}`
    if (!text.includes('already exists')) {
      console.error(text || error.message)
      throw error
    }
  }
}

function resetDatabase(name) {
  if (!databaseNameOk(name)) throw new Error(`refusing database name ${name}`)
  psql(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
  psql(`CREATE DATABASE ${name}`)
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // the process is still starting
    }
    await delay(1000)
  }
  throw new Error(`timed out waiting for ${url}`)
}

function resolveBinary() {
  if (process.env.BRAIAN_BIN) {
    if (!existsSync(process.env.BRAIAN_BIN)) {
      console.error(`BRAIAN_BIN does not exist: ${process.env.BRAIAN_BIN}`)
      process.exit(1)
    }
    console.log(`e2e binary ${process.env.BRAIAN_BIN} (cargo not invoked)`)
    return process.env.BRAIAN_BIN
  }
  if (!existsSync(debugBinary)) {
    execFileSync('cargo', ['build', '-p', 'braian-server'], { cwd: root, stdio: 'inherit' })
  }
  return debugBinary
}

const source = process.env.DATABASE_URL
if (!source) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env first.')
  process.exit(1)
}

const binary = resolveBinary()
const shardCount = positiveInt('BRAIAN_E2E_SHARDS', '1')
const shard = shardIndex(shardCount)
const shardFiles = assign(runSpecs, shardCount)[shard]
const workers = positiveInt('BRAIAN_E2E_WORKERS', '1')
// More than one shard or worker means this process must not keep mutations
// another file will read. CI sets BRAIAN_E2E_ISOLATE=1 as well.
const isolate =
  process.env.BRAIAN_E2E_ISOLATE === '1' || shardCount > 1 || workers > 1
const groups = partition(shardFiles, workers)
console.log(
  `e2e compose=${composeProject} env_file=${composeEnvFile ?? '(default)'} ` +
    `specs=${runSpecs.length} shard ${shard}/${shardCount} isolate=${isolate ? 1 : 0} workers=${groups.length}`,
)
for (const [index, files] of groups.entries()) {
  const weight = files.reduce((sum, file) => sum + fileWeight(file), 0)
  console.log(`e2e slot ${index} weight=${weight}s files=${files.join(' ')}`)
}
if (process.env.BRAIAN_E2E_PLAN === '1') {
  for (const [index, files] of assign(runSpecs, shardCount).entries()) {
    const weight = files.reduce((sum, file) => sum + fileWeight(file), 0)
    console.log(`e2e plan shard ${index} weight=${weight}s files=${files.join(' ')}`)
  }
  process.exit(0)
}
if (shardFiles.length === 0) {
  console.log(`e2e shard ${shard} has no files`)
  process.exit(0)
}

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const windows = process.platform === 'win32'
const children = []

function stop() {
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM')
  }
}
process.on('SIGINT', () => {
  stop()
  process.exit(1)
})

function spawnLogged(command, args, env) {
  const child = spawn(command, args, { cwd: root, env, stdio: 'inherit', shell: windows })
  children.push(child)
  return child
}

// Parallel Vite processes in one project share node_modules/.vite and deadlock
// or corrupt the optimizer. Give each worker its own cacheDir. The generated
// config sits beside that cache so Vite's cleanup cannot delete it, and it
// only overrides root and cacheDir.
function viteDevArgs(webPort, isolated) {
  const args = [
    '--dir',
    'apps/web',
    'exec',
    'vite',
    'dev',
    '--host',
    '127.0.0.1',
    '--port',
    String(webPort),
    '--strictPort',
  ]
  if (!isolated) return args
  const parent = join(root, 'apps/web/node_modules/.cache')
  mkdirSync(parent, { recursive: true })
  const cacheDir = mkdtempSync(join(parent, 'braian-e2e-vite-'))
  const webRoot = join(root, 'apps/web')
  const configPath = join(parent, `braian-e2e-vite-${webPort}.config.mjs`)
  writeFileSync(
    configPath,
    `import { mergeConfig } from 'vite'
import base from ${JSON.stringify(pathToFileURL(join(webRoot, 'vite.config.ts')).href)}
export default mergeConfig(base, {
  root: ${JSON.stringify(webRoot)},
  cacheDir: ${JSON.stringify(cacheDir)},
})
`,
  )
  args.push('--config', configPath)
  return args
}

function apiEnvFor(db, apiPort, alias) {
  const apiEnv = { ...process.env }
  delete apiEnv.KAFKA_BROKERS
  apiEnv.DATABASE_URL = withDatabase(source, db)
  apiEnv.BRAIAN_SEARCH_ALIAS = alias
  apiEnv.BRAIAN_API_ADDR = `127.0.0.1:${apiPort}`
  apiEnv.BRAIAN_SEED_COUNT = process.env.BRAIAN_E2E_SEED_COUNT || '250'
  apiEnv.BRAIAN_AGENT_MOCK = process.env.BRAIAN_AGENT_MOCK || '1'
  apiEnv.BRAIAN_E2E = '1'
  return apiEnv
}

// Parallel rows on one host must not fight over the fixed 8095/3010 pair.
// Track A keeps its API and Vite inside its own 2545x range.
const apiBasePort = positiveInt('BRAIAN_E2E_API_PORT', '8095')
const webBasePort = positiveInt('BRAIAN_E2E_WEB_PORT', '3010')

const slots = groups.map((files, index) => {
  const db = groups.length === 1 ? 'braian_e2e' : `braian_e2e_${index}`
  const apiPort = apiBasePort + index
  const webPort = webBasePort + index
  const alias = groups.length === 1 ? 'braian_e2e' : `braian_e2e_${index}`
  const web = spawnLogged(pnpm, viteDevArgs(webPort, groups.length > 1), {
    ...process.env,
    BRAIAN_API_PROXY: `http://127.0.0.1:${apiPort}`,
  })
  return { files, db, apiPort, webPort, alias, web }
})

function exitCode(error) {
  const status = error && typeof error === 'object' ? error.status : undefined
  if (typeof status === 'number') return status
  console.error(error instanceof Error ? error.message : error)
  return 1
}

function runPlaywright(files, webUrl) {
  const extra = process.env.BRAIAN_E2E_PW_ARGS_JSON
    ? JSON.parse(process.env.BRAIAN_E2E_PW_ARGS_JSON)
    : []
  return new Promise((resolve) => {
    const child = spawn(pnpm, ['--dir', 'apps/web', 'exec', 'playwright', 'test', ...extra, ...files], {
      cwd: root,
      stdio: 'inherit',
      shell: windows,
      env: { ...process.env, BRAIAN_WEB_URL: webUrl },
    })
    children.push(child)
    child.on('error', (error) => resolve(exitCode(error)))
    child.on('exit', (code) => resolve(code ?? 1))
  })
}

function waitExit(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve()
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000)
    child.on('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

// The first /v1/definitions on a fresh process compiles the model. A spec that
// opens a palette submenu copies the type list it sees at the click. If that
// request is still in flight, the submenu stays empty. Warm it before the browser.
async function warmDefinitions(apiPort) {
  const token = process.env.BRAIAN_DEMO_TOKEN
  if (!token) return
  const url = `http://127.0.0.1:${apiPort}/v1/catalogs/product/definitions`
  const headers = { Authorization: `Bearer ${token}` }
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(url, { headers })
      if (response.ok) {
        const body = await response.json()
        if (Array.isArray(body.types) && body.types.length > 0) {
          console.log(`e2e warm definitions types=${body.types.length}`)
          return
        }
      } else if (attempt === 0 || attempt === 29) {
        console.log(`e2e warm definitions HTTP ${response.status}`)
      }
    } catch {
      // the listener is up; the route may still be settling
    }
    await delay(500)
  }
  throw new Error(`definitions were not ready at ${url}`)
}

async function withApi(slot, files, alias) {
  const api = spawnLogged(binary, ['all'], apiEnvFor(slot.db, slot.apiPort, alias))
  try {
    await waitFor(`http://127.0.0.1:${slot.apiPort}/healthz`)
    await warmDefinitions(slot.apiPort)
    console.log(`e2e db=${slot.db} alias=${alias} api=${slot.apiPort} web=${slot.webPort} files=${files.join(' ')}`)
    return await runPlaywright(files, `http://127.0.0.1:${slot.webPort}`)
  } finally {
    if (api.exitCode === null && !api.killed) api.kill('SIGTERM')
    await waitExit(api)
    await delay(200)
  }
}

async function runSlot(slot) {
  await waitFor(`http://127.0.0.1:${slot.webPort}/`)
  if (!isolate) {
    ensureDatabase(slot.db)
    return withApi(slot, slot.files, slot.alias)
  }
  // Each file gets a reseeded database and its own Typesense alias. `braian all`
  // seeds and reindexes before it listens, so /healthz means the alias is the
  // seed, not an empty collection. A new Playwright process drops browser
  // state from the previous file. Files that share a database leave saved
  // views behind, and the next file opens the wrong row.
  for (let i = 0; i < slot.files.length; i += 1) {
    resetDatabase(slot.db)
    const alias = `${slot.alias}_s${shard}_${i}`
    const status = await withApi(slot, [slot.files[i]], alias)
    if (status !== 0) return status
  }
  return 0
}

let code = 1
try {
  const results = await Promise.all(slots.map((slot) => runSlot(slot)))
  const failed = results.find((status) => status !== 0)
  code = failed ?? 0
} catch (error) {
  code = exitCode(error)
} finally {
  stop()
}
process.exit(code)
