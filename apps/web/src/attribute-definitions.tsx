import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, jsonRecord, type Json } from './api'
import { activeCatalog, inCatalog } from './catalog-scope'
import { onAttributeAction, type AttributeAction } from './attribute-actions'
import { rowsFromCatalog, rowsFromDefinitions, type AttributeDefinitionRow, type AttributeFlags } from './attribute-rows'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogTitle } from './components/ui/dialog'
import { formatCount } from './format'
import { copy } from './i18n'
import { CreateDialog, requiredFieldErrors, requireText } from './create-dialog'
import { applyModelNameAutoFill } from './model-create-helpers'
import { attributeKey } from './model-view'
import { onDraftChange, requestReview, setModelFocus, stageModel } from './model-stage'
import { commitModelOperation, dropSavedDraftRow } from './model-commit'
import { registerCommandRunner } from './command-registry'
import { writeErrorMessage } from './write-error'
import { StateNote } from './states'
import {
  StandardEditableTable,
  type EditRequest,
  type StandardColumn,
} from './standard-editable-table'

type Dialog = { kind: 'type' | 'group'; attribute: string } | null

const KINDS: Array<[string, string]> = [
  ['text', copy.kindText],
  ['number', copy.number],
  ['boolean', copy.kindBoolean],
  ['date', copy.kindDate],
  ['value_list', copy.kindValueList],
  ['range', copy.kindRange],
  ['file_ref', copy.kindFile],
]

export function AttributeDefinitions() {
  const queryClient = useQueryClient()
  const catalogKey = activeCatalog()
  const stored = useQuery({
    queryKey: ['definitions', catalogKey],
    queryFn: () => inCatalog(catalogKey, () => api.get('/v1/definitions')),
    enabled: Boolean(catalogKey),
  })
  const draft = useQuery({
    queryKey: ['model-draft', catalogKey],
    queryFn: () => inCatalog(catalogKey, () => api.get('/v1/model/draft')),
    enabled: Boolean(catalogKey),
  })
  const listed = useQuery({
    queryKey: ['attribute-definitions'],
    queryFn: () => api.post('/v1/operations/{name}', { params: { path: { name: "model.list_attribute_definitions" } }, body: {} }),
  })
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [message, setMessage] = useState('')
  const [draftRows, setDraftRows] = useState<Record<string, AttributeDefinitionRow>>({})
  const [editRequest, setEditRequest] = useState<EditRequest | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const createKeyTouched = useRef(false)
  const [createName, setCreateName] = useState('')
  const [createKey, setCreateKey] = useState('')
  const [createKind, setCreateKind] = useState('text')
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const rowsRef = useRef<AttributeDefinitionRow[]>([])

  useEffect(() => onDraftChange(() => {
    void queryClient.invalidateQueries({ queryKey: ['model-draft'] })
  }), [queryClient])

  const preview = draft.data?.conflict === true ? undefined : jsonRecord(draft.data?.definitions) ?? undefined
  const catalog = jsonRecord(listed.data) ?? undefined
  const defs = preview ?? stored.data
  const rows = useMemo(() => {
    const source = preview ? rowsFromDefinitions(preview, catalog) : rowsFromCatalog(catalog)
    return source.sort((left, right) => left.label.localeCompare(right.label) || left.key.localeCompare(right.key))
  }, [preview, catalog])

  useEffect(() => {
    if (!pendingKey) return
    const row = rows.find((item) => item.key === pendingKey)
    if (!row) return
    setActiveId(row.id)
    setModelFocus({ kind: 'attribute', key: row.key })
    setPendingKey(null)
  }, [rows, pendingKey])

  const filteredBase = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (kind && row.kind !== kind) return false
      if (!needle) return true
      const used = usedText(row).toLowerCase()
      return `${row.label} ${row.key} ${kindLabel(row.kind, row.key)} ${used}`.toLowerCase().includes(needle)
    })
  }, [rows, query, kind])

  rowsRef.current = (() => {
    const byId = new Map(filteredBase.map((row) => [row.id, row]))
    for (const [id, draftRow] of Object.entries(draftRows)) byId.set(id, draftRow)
    return [...byId.values()]
  })()
  activeIdRef.current = activeId

  const stage = async (name: string, args: Json) => {
    setMessage('')
    try {
      await stageModel(name, args)
      void queryClient.invalidateQueries({ queryKey: ['model-draft'] })
      return true
    } catch (reason) {
      const message = writeErrorMessage(reason)
      if (message) setMessage(message)
      return false
    }
  }

  const run = (action: AttributeAction) => {
    if (action === 'new') {
      setCreateName('')
      setCreateKey('')
      setCreateKind('text')
      setCreateOpen(true)
      return
    }
    const row =
      rowsRef.current.find((item) => item.id === activeIdRef.current) ??
      rowsRef.current[0]
    if (!row) return
    setModelFocus({ kind: 'attribute', key: row.key })
    if (action === 'add-type' || action === 'add-group') {
      setDialog({ kind: action === 'add-type' ? 'type' : 'group', attribute: row.key })
      return
    }
    if (action === 'rename') {
      setEditRequest({ rowId: row.id, columnId: 'label' })
      return
    }
    if (action === 'rename-key') {
      if (row.standard) return
      setEditRequest({ rowId: row.id, columnId: 'key' })
      return
    }
    if (action === 'delete') {
      if (row.standard) return
      void stage('model.delete_attribute', { attribute: row.key }).then((ok) => {
        if (ok) requestReview()
      })
    }
  }

  const runRef = useRef(run)
  runRef.current = run
  useEffect(() => onAttributeAction((action) => runRef.current(action)), [])
  useEffect(() => {
    const stops = [
      registerCommandRunner('attr:new', () => runRef.current('new')),
      registerCommandRunner('attr:add-type', () => runRef.current('add-type')),
      registerCommandRunner('attr:add-group', () => runRef.current('add-group')),
      registerCommandRunner('attr:rename', () => runRef.current('rename')),
      registerCommandRunner('attr:rename-key', () => runRef.current('rename-key')),
      registerCommandRunner('attr:delete', () => runRef.current('delete')),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])

  const columns: Array<StandardColumn<AttributeDefinitionRow>> = [
    {
      id: 'label',
      header: copy.attributeName,
      editable: true,
      truncate: true,
      width: 160,
      read: (row) => row.label,
      write: (row, value) => ({ ...row, label: value }),
      cellTestId: (row) => (row.key ? `attr-label-${row.key}` : `attr-label-${row.id}`),
    },
    {
      id: 'key',
      header: copy.key,
      editable: true,
      truncate: true,
      width: 120,
      read: (row) => row.key,
      write: (row, value) => ({ ...row, key: value }),
      cellTestId: (row) => (row.key ? `attr-key-${row.key}` : `attr-key-${row.id}`),
      display: (row) => row.key || '—',
    },
    {
      id: 'description',
      header: copy.description,
      type: 'text',
      editable: true,
      truncate: true,
      width: 200,
      read: (row) => row.description,
      write: (row, value) => ({ ...row, description: value }),
      cellTestId: (row) => (row.key ? `attr-desc-${row.key}` : `attr-desc-${row.id}`),
      display: (row) => <span title={row.description || undefined}>{row.description || '—'}</span>,
    },
    {
      id: 'kind',
      header: copy.attributeType,
      type: 'enum',
      editable: true,
      options: KINDS.map(([value, label]) => ({ value, label })),
      read: (row) => row.kind,
      write: (row, value) => ({ ...row, kind: value }),
      display: (row) => kindLabel(row.kind, row.key),
    },
    {
      id: 'unit',
      header: copy.unit,
      type: 'readonly',
      editable: false,
      read: (row) => row.unitFamily || '—',
    },
    {
      id: 'list',
      header: copy.valueLists,
      type: 'readonly',
      editable: false,
      read: (row) => row.valueList || '—',
    },
    {
      id: 'flags',
      header: copy.flags,
      type: 'readonly',
      editable: false,
      truncate: true,
      read: (row) => flagText(row.flags) || '—',
    },
    {
      id: 'used',
      header: copy.usedIn,
      type: 'readonly',
      editable: false,
      truncate: true,
      read: (row) => usedText(row),
      display: (row) => (
        <span data-testid="used-in" data-objects={row.objects} title={usedText(row) || undefined}>
          {usedSummary(row)}
        </span>
      ),
    },
  ]

  if (listed.isPending && stored.isPending) {
    return <div data-testid="attribute-definitions"><StateNote tone="loading" title={copy.loading} /></div>
  }
  if (listed.isError && !listed.data) {
    return <div data-testid="attribute-definitions"><StateNote tone="error" title={copy.validation} /></div>
  }

  return (
    <div className="definition-view" data-testid="attribute-definitions">
      <StandardEditableTable
        testId="attribute-definitions-chrome"
        columns={columns}
        rows={filteredBase}
        draftRows={draftRows}
        onDraftRowsChange={setDraftRows}
        onNewRow={() => run('new')}
        newRowLabel={copy.newAttribute}
        filterValue={query}
        onFilterChange={(value) => {
          setQuery(value)
          setActiveId(null)
        }}
        filterOnKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return
          const row = rowsRef.current[0]
          if (!row) return
          event.preventDefault()
          setActiveId(row.id)
          document
            .querySelector<HTMLElement>(
              `[data-testid="attribute-definition-row"][data-key="${CSS.escape(row.key || row.id)}"]`,
            )
            ?.focus()
        }}
        activeRowId={activeId}
        onActivateRow={(row) => {
          setActiveId(row.id)
          if (row.key) setModelFocus({ kind: 'attribute', key: row.key })
        }}
        getRowTestId={() => 'attribute-definition-row'}
        getRowKeyAttr={(row) => row.key || row.id}
        canEdit={(row, column) => {
          if (column.id === 'key' && row.standard) return false
          if (column.id === 'kind') {
            const isNew = row.id.startsWith('new-') || !rows.some((item) => item.id === row.id)
            return isNew
          }
          return true
        }}
        menuContext="attribute"
        getMenuTarget={(row) => ({
          attributeKey: row?.key || undefined,
          standard: row?.standard,
        })}
        editRequest={editRequest}
        onEditRequestHandled={() => setEditRequest(null)}
        belowBar={
          <div className="standard-table-filters">
            <select aria-label={copy.kindAll} value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="">{copy.allKinds}</option>
              {KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        }
        saveCell={async (row) => {
          const isNew = row.id.startsWith('new-') || !rows.some((item) => item.id === row.id)
          if (isNew) {
            const key = row.key.trim() || attributeKey(row.label)
            if (!key || !row.label.trim()) return
            await commitModelOperation(queryClient, 'model.create_attribute', {
              key,
              label: row.label.trim(),
              kind: row.kind,
              ...(row.description.trim() ? { description: row.description.trim() } : {}),
            })
            setDraftRows((current) => dropSavedDraftRow(current, row.id, row))
            return
          }
          const original = rows.find((item) => item.id === row.id)
          if (!original) return
          if (row.label.trim() && row.label !== original.label) {
            await commitModelOperation(queryClient, 'model.rename_attribute', { attribute: original.key, label: row.label.trim() })
          }
          const keyNow = !row.standard && row.key.trim() && row.key !== original.key ? row.key.trim() : original.key
          if (keyNow !== original.key) {
            await commitModelOperation(queryClient, 'model.rename_attribute_key', { key: original.key, new_key: keyNow })
          }
          const desc = row.description.trim()
          const prev = original.description.trim()
          if (desc !== prev) {
            await commitModelOperation(queryClient, 'model.update_attribute', {
              key: keyNow,
              ...(desc ? { description: desc } : { clear_description: true }),
            })
          }
          setDraftRows((current) => dropSavedDraftRow(current, row.id, row))
        }}
      />
      <CreateDialog
        open={createOpen}
        title={copy.newAttribute}
        description={copy.createDialogIntro}
        fields={[
          { id: 'name', label: copy.name, value: createName, testId: 'new-name', autoFocus: true },
          { id: 'key', label: copy.key, value: createKey, testId: 'new-key' },
          {
            id: 'kind',
            label: copy.attributeType,
            value: createKind,
            testId: 'new-type',
            options: KINDS.map(([value, label]) => ({ value, label })),
          },
        ]}
        validate={() => requiredFieldErrors([
          { id: 'name', value: createName },
          { id: 'key', value: createKey || createName },
        ])}
        onField={(id, value) => {
          if (id === 'name') {
            const next = applyModelNameAutoFill(value, { name: value, key: createKey, plural: '' }, { key: createKeyTouched.current, plural: true })
            setCreateName(next.name)
            if (!createKeyTouched.current) setCreateKey(next.key)
            return
          }
          if (id === 'key') {
            createKeyTouched.current = true
            setCreateKey(value)
            return
          }
          setCreateKind(value)
        }}
        onClose={() => {
          createKeyTouched.current = false
          setCreateOpen(false)
        }}
        onSubmit={async () => {
          const label = requireText(createName)
          const key = attributeKey(createKey || label)
          if (!key) throw new Error(copy.validation)
          await commitModelOperation(queryClient, 'model.create_attribute', { key, label, kind: createKind })
          setPendingKey(key)
        }}
      />
      {message ? <p className="error">{message}</p> : null}
      {dialog?.kind === 'type' || dialog?.kind === 'group' ? (
        <PlacePicker
          mode={dialog.kind}
          defs={defs}
          error={message}
          onClose={() => setDialog(null)}
          onPick={(place) => {
            const attribute = dialog.attribute
            const run = place.kind === 'type'
              ? commitModelOperation(queryClient, 'model.attach_attribute', { attribute, type: place.key })
              : commitModelOperation(queryClient, 'model.attach_attribute', { attribute, structure: place.structure, group: place.key })
            void run.then(() => setDialog(null)).catch((reason: unknown) => {
              const text = writeErrorMessage(reason)
              if (text) setMessage(text)
            })
          }}
        />
      ) : null}
    </div>
  )
}

function PlacePicker({
  mode,
  defs,
  error,
  onClose,
  onPick,
}: {
  mode: 'type' | 'group'
  defs: Json | undefined
  error: string
  onClose: () => void
  onPick: (place: { kind: 'type'; key: string } | { kind: 'group'; structure: string; key: string }) => void
}) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const options = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (mode === 'type') {
      return ((defs?.types as Json[] | undefined) ?? [])
        .map((item) => ({
          kind: 'type' as const,
          key: String(item.key ?? ''),
          label: singular(item),
        }))
        .filter((item) => !needle || `${item.label} ${item.key}`.toLowerCase().includes(needle))
        .sort((left, right) => left.label.localeCompare(right.label))
    }
    const groups: Array<{ kind: 'group'; structure: string; key: string; label: string }> = []
    for (const structure of (defs?.structures as Json[] | undefined) ?? []) {
      const structureKey = String(structure.key ?? '')
      const structureLabel = textLabel(structure.labels, structureKey)
      for (const group of (structure.groups as Json[] | undefined) ?? []) {
        const key = String(group.key ?? '')
        const label = `${structureLabel} / ${textLabel(group.labels, key)}`
        groups.push({ kind: 'group', structure: structureKey, key, label })
      }
    }
    return groups
      .filter((item) => !needle || `${item.label} ${item.key}`.toLowerCase().includes(needle))
      .sort((left, right) => left.label.localeCompare(right.label))
  }, [defs, mode, query])
  const choose = (index: number) => {
    const option = options[index]
    if (!option) return
    if (option.kind === 'type') onPick({ kind: 'type', key: option.key })
    else onPick({ kind: 'group', structure: option.structure, key: option.key })
  }
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent
        data-testid={mode === 'type' ? 'add-to-type' : 'add-to-group'}
        onEscapeKeyDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setCursor((current) => {
              const next = event.key === 'ArrowDown' ? current + 1 : current - 1
              return Math.max(0, Math.min(options.length - 1, next))
            })
            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            choose(Math.min(cursor, Math.max(options.length - 1, 0)))
          }
        }}
      >
        <DialogTitle>{mode === 'type' ? copy.addToType : copy.addToGroup}</DialogTitle>
        <input
          autoFocus
          data-testid={mode === 'type' ? 'add-to-type-search' : 'add-to-group-search'}
          aria-label={copy.search}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setCursor(0)
          }}
        />
        <div className="picker-list" role="listbox">
          {options.map((option, index) => (
            <button
              key={`${option.kind}:${option.key}:${'structure' in option ? option.structure : ''}`}
              type="button"
              className={index === cursor ? 'on' : undefined}
              onClick={() => choose(index)}
              onMouseEnter={() => setCursor(index)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {error ? <p className="error">{error}</p> : null}
        <Button type="button" variant="default" onClick={onClose}>{copy.cancel}</Button>
      </DialogContent>
    </Dialog>
  )
}

function kindLabel(kind: string, key = '') {
  if (key === 'created_at' || key === 'updated_at') return copy.kindDateTime
  return KINDS.find(([value]) => value === kind)?.[1] ?? kind
}

function usedSummary(row: AttributeDefinitionRow) {
  const places = row.types.length + row.groups.length
  if (places === 0) return '—'
  const summary = places === 1 ? copy.usedInSummaryOne : copy.usedInSummary
  return summary.replace('{count}', String(places))
}

function flagText(flags: AttributeFlags) {
  const parts = [
    flags.required ? copy.required : '',
    flags.multiple ? copy.multiple : '',
    flags.languages ? copy.languages : '',
    flags.searchable ? copy.searchable : '',
    flags.filterable ? copy.filterable : '',
    flags.sortable ? copy.sortable : '',
    flags.standard ? copy.standardFlag : '',
  ].filter(Boolean)
  return parts.join(', ')
}

function usedText(row: AttributeDefinitionRow) {
  const types = row.types.map((place) => `${place.label} (${formatCount(place.objects)})`)
  const groups = row.groups.map((place) => `${place.structureLabel ? `${place.structureLabel} / ` : ''}${place.label} (${formatCount(place.objects)})`)
  return [...types, ...groups].join(', ')
}

function singular(objectType: Json) {
  const fromSingular = textLabel(objectType.singular, '')
  if (fromSingular) return fromSingular
  return textLabel(objectType.labels, String(objectType.key ?? ''))
}

function textLabel(value: unknown, fallback: string) {
  if (!value || typeof value !== 'object') return fallback
  const labels = value as Record<string, unknown>
  if (typeof labels.en === 'string' && labels.en) return labels.en
  const first = Object.values(labels).find((item) => typeof item === 'string' && item)
  return typeof first === 'string' ? first : fallback
}
