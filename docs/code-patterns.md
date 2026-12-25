# Code patterns

Canonical patterns for Braian. Product behavior lives in the [guide](guide/index.md).
This page is the engineering contract: one helper, one client, one error path.

## Backend

- **Errors.** Handlers return `Problem` (`crates/api/src/problem.rs`). The body is
  `application/problem+json` with `code`, `detail`, and optional `errors`. Map store
  failures through `store_status`. Do not invent a second error envelope.
- **Store.** SQL and transactions stay in `crates/store`. API handlers call store
  methods and translate `StoreError`. `crates/model` and `crates/rules` stay free of I/O.
- **Workspace and catalog scope.** A workspace row is owned by a user
  (`workspace_members`). Catalog data routes are `/v1/catalogs/{key}/...` and rewrite
  onto the unscoped handler. The active catalog is
  `view.catalogOverride ?? workspace.catalog` (`crates/store/src/catalog_resolve.rs`
  and `catalog-ref.ts`). Do not treat a legacy `state.catalog` string as an override.
- **Validation.** Internal rules (type, length, value list, unit) run in the API on
  every write. External data-quality checks run later from the change log.
- **Migrations.** Schema changes are numbered SQL in `crates/store/migrations`.
  Breaking definition changes are versioned and migrated; they do not reset demo data.
  `changes` is append-only. Rollback is a new batch, not an update of the log.

## Frontend

- **Typed API.** Call `api.get/post/put/patch/delete` from `apps/web/src/api.ts`.
  Failures throw `ApiError`. Routes that are not in OpenAPI (`/v1/catalogs`,
  `/v1/workspace-templates`) go through `fetchJson` in `api/fetch-json.ts`.
  Keepalive layout writes use `keepaliveJsonPut`.
- **Errors.** Read a problem body with `messageFromErrorBody` / `writeErrorMessage`
  in `write-error.ts`. Map known `code` values to UI copy there. Do not parse
  `detail` ad hoc in a view.
- **URL state.** The index route syncs `ws`, `view`, `catalog`, and `object` through
  `url-state.ts`. See [urls.md](urls.md).
- **Autosave.** Detail, model tables, and similar editors save in place. Do not add
  a Save/Discard bar for ordinary field edits. Review drafts are the exception.
- **Keyboard and Ctrl+K.** A command lives in the registry (`command-registry.ts`)
  and the shortcut table (`shortcuts.ts`). Palette rows, context menus, and chords
  call the same runner. Generated shortcut docs: [shortcuts.md](shortcuts.md).
- **i18n.** English source is `messages/en.ts`; Swedish is `messages/sv.ts`. API
  `code` values stay English; the UI translates them. Catalog values follow the
  data language, not the chrome locale.
- **UI primitives.** Reuse `components/ui/*` and `cn` from `lib/utils.ts`. Loading
  keeps the chrome and one reserved skeleton; do not flash a second spinner or an
  empty table.
- **Shared helpers.** Browser storage: `lib/storage.ts`. Unique string lists:
  `lib/unique.ts`. JSON objects: `jsonRecord` in `api.ts`. Do not copy
  `localStorageOrNull`, `[...new Set(...)]`, or `asRecord` into a new file.

## Testing

- Unit tests are Vitest next to the module (`*.test.ts` / `*.test.tsx`).
- Playwright specs live in `apps/web/e2e/` and must be listed in `scripts/e2e.mjs`.
  Shared waits belong in `e2e/ui.ts` and `e2e/session.ts`.
- Wait on a condition (`expect(...).toBeVisible()`, `waitDetailReady`). Do not add
  `waitForTimeout`, sleeps, or `toPass` to hide a race.
- Web checks: `pnpm --dir apps/web typecheck`, `pnpm --dir apps/web test`,
  `pnpm --dir apps/web build`.

## Follow-up after the open UI pull requests

These `.tsx` (and a few agent) call sites still duplicate helpers. Migrate them
after Unslop 1–3 and the current UI branches land. Do not mix that work into
those PRs.

| File | Duplication |
| --- | --- |
| `apps/web/src/model-draft-ui.tsx` | Local `asRecord`; `[...new Set(...)]` on staged types |
| `apps/web/src/shell.tsx` | Raw `fetch('/v1/catalogs')`; local `localStorage` guards; unique id lists |
| `apps/web/src/panes.tsx` | Unique id lists; `navigator.clipboard.writeText` |
| `apps/web/src/palette.tsx` | Unique type ids; clipboard writes |
| `apps/web/src/graph-map.tsx` | `[...new Set(ids.filter(Boolean))]` |
| `apps/web/src/catalogs/catalogs-table.tsx` | Raw `fetch` for catalog infer |
| `apps/web/src/detail-meta.tsx` | Timestamp format parallel to `formatTimestamp` |
| `apps/web/src/agent-stream.ts` | Unused `streamAgent`; ad-hoc `body.detail` parse |
| `apps/web/src/agent-runs.ts` | Raw `fetch` for `/v1/agent/runs` (typed client exists) |
| `apps/web/src/agent-session.ts` | Local sessionStorage guard; unique view ids |
| `apps/web/src/import/controller.ts` | Ad-hoc `body.detail` parse instead of `messageFromErrorBody` |
| `apps/web/src/import/view.tsx` | Unique page indexes |
| `apps/web/src/fields/fields-mode.tsx` | Unique subtitle parts |
| `apps/web/src/link-drop.tsx` | Unique table object ids |
| `apps/web/src/consequence.tsx` | Unique names |
| `apps/web/src/delete-objects-dialog.tsx` | Unique detail lines |
| `apps/web/src/channels-model.ts` | Local `asRecord` instead of `jsonRecord` |
| `apps/web/src/channels-api.ts` | Raw `fetch`, local `readJson`, and `problemDetail` |
