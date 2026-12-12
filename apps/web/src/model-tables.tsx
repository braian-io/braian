import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, textValue, type Json } from './api'
import { activeCatalog, inCatalog } from './catalog-scope'
import { CreateDialog, requiredFieldErrors, requireText } from './create-dialog'
import { applyModelNameAutoFill } from './model-create-helpers'
import { copy, uiLanguage } from './i18n'
import { attributeKey, objectTypes } from './model-view'
import { onDraftChange, setModelFocus } from './model-stage'
import { commitModelOperation, commitModelSteps, dropSavedDraftRow, type ModelStep } from './model-commit'
import { buildLinkTypeCreateSteps, buildLinkTypeUpdateSteps } from './link-type-table-steps'
import {
  clearStoredLinkTypesTableDraft,
  readStoredLinkTypesTableDraft,
  restoreLinkTypesTableDraft,
  serializeLinkTypeDraftRow,
  writeStoredLinkTypesTableDraft,
} from './link-type-table-draft-persist'
import { entityTypeKeys, linkTypeRows, type LinkTypeRow } from './link-type-view'
import { registerModelTableDraft } from './model-table-draft'
import type { ModelTableDraftScope } from './data-model'
import { typeNames } from './type-labels'
import { StandardEditableTable, type StandardColumn } from './standard-editable-table'
import { getModelSelection, subscribeModelSelection } from './model-selection'
import { tryChooseModelSelection } from './model-table-draft'
import { clearPendingModelType, OPEN_MODEL_TYPE, peekPendingModelType } from './model-type-open'
import { StateNote } from './states'

type TypeRow = {
  id: string
  key: string
  label: string
  singular: string
  plural: string
  kind: string
}

type ListRow = { id: string; key: string; label: string; optionCount: number }
type OptionRow = { id: string; code: string; label: string; listKey: string }
type UnitRow = {
  id: string
  family: string
  familyKey: string
  baseUnit: string
  code: string
  factor: string
  offset: string
  symbol: string
  label: string
  isBase: boolean
}

export function valueListOptions(defs: Json | undefined, listKey: string): OptionRow[] {
  const list = ((defs?.value_lists as Json[] | undefined) ?? []).find((item) => String(item.key) === listKey)
  if (!list) return []
  return ((list.options as Json[] | undefined) ?? []).map((option) => {
    const code = String(option.code ?? option.key ?? '')
    return {
      id: `${listKey}:${code}`,
      code,
      label: textValue(option.labels as Json, uiLanguage) || code,
      listKey,
    }
  })
}

function useModelDefs() {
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
  useEffect(() => onDraftChange(() => {
    void queryClient.invalidateQueries({ queryKey: ['model-draft', catalogKey] })
  }), [queryClient, catalogKey])
  const preview = draft.data?.conflict === true ? undefined : (draft.data?.definitions as Json | undefined)
  return { stored, defs: preview ?? stored.data, draft }
}

function rememberSaved<T>(setDraftRows: (value: Record<string, T> | ((current: Record<string, T>) => Record<string, T>)) => void, row: T & { id: string }) {
  setDraftRows((current) => dropSavedDraftRow(current, row.id, row))
}


/** Local active row for StandardEditableTable selection chrome (same pattern as Attribute definitions). */
function useActiveRowId() {
  const [activeRowId, setActiveRowId] = useState<string | null>(null)
  return { activeRowId, setActiveRowId }
}

export function ObjectTypesTable() {
  const queryClient = useQueryClient()
  const { stored, defs } = useModelDefs()
  const [filter, setFilter] = useState('')
  const { activeRowId, setActiveRowId } = useActiveRowId()
  const [draftRows, setDraftRows] = useState<Record<string, TypeRow>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const [singularName, setSingularName] = useState('')
  const typeKeyTouched = useRef(false)
  const typePluralTouched = useRef(false)
  const [pluralName, setPluralName] = useState('')
  const [typeKey, setTypeKey] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const rows = useMemo(() => {
    const raw = ((defs?.types as Json[]) ?? []).filter((item) => item.kind !== 'link')
    return objectTypes({ ...defs, types: raw }, uiLanguage).map((item) => ({
      id: item.key,
      key: item.key,
      label: item.label,
      singular: item.singular,
      plural: item.plural || item.label,
      kind: 'object',
    }))
  }, [defs])

  useEffect(() => {
    if (!pendingKey) return
    const row = rows.find((item) => item.id === pendingKey || item.key === pendingKey)
    if (!row) return
    setActiveRowId(row.id)
    setModelFocus({ kind: 'type', key: row.key })
    setPendingKey(null)
    clearPendingModelType(row.key)
  }, [rows, pendingKey])

  // The selected type survives a reload through model-selection. Put it back
  // into this table's row state too, so the Object types row is highlighted,
  // not only the Type attributes title.
  useEffect(() => {
    const restore = () => {
      const selection = getModelSelection()
      if (selection?.kind !== 'type') return
      if (!rows.some((item) => item.id === selection.typeKey || item.key === selection.typeKey)) return
      setActiveRowId(selection.typeKey)
    }
    restore()
    return subscribeModelSelection(restore)
  }, [rows])

  useEffect(() => {
    const open = () => {
      const key = peekPendingModelType()
      if (key) setPendingKey(key)
    }
    window.addEventListener(OPEN_MODEL_TYPE, open)
    open()
    return () => window.removeEventListener(OPEN_MODEL_TYPE, open)
  }, [])

  const columns: Array<StandardColumn<TypeRow>> = [
    {
      id: 'singular',
      header: copy.singular,
      editable: true,
      read: (row) => row.singular,
      write: (row, value) => ({ ...row, singular: value, label: value || row.label }),
    },
    {
      id: 'plural',
      header: copy.plural,
      editable: true,
      read: (row) => row.plural,
      write: (row, value) => ({ ...row, plural: value }),
    },
    {
      id: 'key',
      header: copy.key,
      editable: true,
      read: (row) => row.key,
      write: (row, value) => ({ ...row, key: value }),
    },
  ]

  if (stored.isPending) return <StateNote tone="loading" title={copy.loadingModel} />
  if (stored.isError) return <StateNote tone="error" title={copy.errorModel} />

  return (
    <>
    <StandardEditableTable
      testId="object-types-table"
      columns={columns}
      rows={rows}
      draftRows={draftRows}
      onDraftRowsChange={setDraftRows}
      onNewRow={() => {
        setSingularName('')
        setPluralName('')
        setTypeKey('')
        typeKeyTouched.current = false
        typePluralTouched.current = false
        setCreateOpen(true)
      }}
      newRowLabel={copy.newType}
      filterValue={filter}
      onFilterChange={(value) => {
        setFilter(value)
        setActiveRowId(null)
      }}
      activeRowId={activeRowId}
      getRowKeyAttr={(row) => row.key}
      menuContext={(row) => (row?.key ? 'model-type' : 'model')}
      getMenuTarget={(row) => ({ typeKey: row?.key || undefined })}
      onActivateRow={(row) => {
        if (!row.key) return
        tryChooseModelSelection({ kind: 'type', typeKey: row.key })
        setModelFocus({ kind: 'type', key: row.key })
      }}
      saveCell={async (row) => {
        const existing = rows.some((item) => item.id === row.id)
        if (!existing) return
        await commitModelOperation(queryClient, 'model.update_type', {
          key: row.id,
          singular: row.singular,
          plural: row.plural,
          language: uiLanguage,
          ...(row.key !== row.id ? { new_key: row.key } : {}),
        })
        rememberSaved(setDraftRows, row)
      }}
    />
    <CreateDialog
      open={createOpen}
      title={copy.newType}
      description={copy.createDialogIntro}
      fields={[
        { id: 'singular', label: copy.singular, value: singularName, testId: 'new-name', autoFocus: true },
        { id: 'plural', label: copy.plural, value: pluralName, testId: 'new-plural' },
        { id: 'key', label: copy.key, value: typeKey, testId: 'new-key' },
      ]}
      validate={() => requiredFieldErrors([
        { id: 'singular', value: singularName },
        { id: 'key', value: typeKey || singularName },
      ])}
      onField={(id, value) => {
        if (id === 'singular') {
          const next = applyModelNameAutoFill(value, { name: value, key: typeKey, plural: pluralName }, {
            key: typeKeyTouched.current,
            plural: typePluralTouched.current,
          })
          setSingularName(next.name)
          if (!typeKeyTouched.current) setTypeKey(next.key)
          if (!typePluralTouched.current) setPluralName(next.plural)
          return
        }
        if (id === 'plural') {
          typePluralTouched.current = true
          setPluralName(value)
          return
        }
        typeKeyTouched.current = true
        setTypeKey(value)
      }}
      onClose={() => setCreateOpen(false)}
      onSubmit={async () => {
        const singular = requireText(singularName)
        const key = attributeKey(typeKey || singular)
        if (!key) throw new Error(copy.validation)
        await commitModelOperation(queryClient, 'model.create_type', {
          key,
          label: singular,
          singular,
          plural: pluralName.trim() || singular,
          language: uiLanguage,
        })
        setPendingKey(key)
      }}
    />
    </>
  )
}

export function LinkTypesTable({ draftScope }: { draftScope?: ModelTableDraftScope }) {
  const queryClient = useQueryClient()
  const { stored, defs } = useModelDefs()
  const [filter, setFilter] = useState('')
  const { activeRowId, setActiveRowId } = useActiveRowId()
  const serverRows = useMemo(() => linkTypeRows(defs, uiLanguage), [defs])
  const [draftRows, setDraftRows] = useState<Record<string, LinkTypeRow>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const [linkName, setLinkName] = useState('')
  const [fromType, setFromType] = useState('')
  const [toType, setToType] = useState('')
  const [fromCardinality, setFromCardinality] = useState('many')
  const [toCardinality, setToCardinality] = useState('many')
  const [fromLabel, setFromLabel] = useState('')
  const [toLabel, setToLabel] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const entityKeys = useMemo(() => entityTypeKeys(defs), [defs])
  const entityChoices = useMemo(
    () => typeNames(defs, uiLanguage)
      .filter((item) => item.kind === 'entity')
      .map((item) => ({ value: item.key, label: item.singular || item.key })),
    [defs],
  )
  const cardinalityOptions = useMemo(
    () => [
      { value: 'one', label: copy.cardinalityOne },
      { value: 'many', label: copy.cardinalityMany },
    ],
    [],
  )

  const hydratedDraft = useRef('')
  useEffect(() => {
    if (!draftScope?.userId || !draftScope.workspaceId) return
    const scope = `${draftScope.userId}:${draftScope.workspaceId}`
    // Hydrate once. Repeating this on every definitions refetch put a save
    // that had just landed back into the table, which opened the leave dialog
    // over the next cell edit.
    if (hydratedDraft.current === scope) return
    if (serverRows.length === 0) return
    hydratedDraft.current = scope
    const storedDraft = readStoredLinkTypesTableDraft(draftScope.userId, draftScope.workspaceId)
    if (!storedDraft) return
    const { draftRows: restored } = restoreLinkTypesTableDraft(storedDraft, serverRows)
    if (Object.keys(restored).length > 0) setDraftRows(restored)
  }, [draftScope?.userId, draftScope?.workspaceId, serverRows])

  useEffect(() => {
    if (!draftScope?.userId || !draftScope.workspaceId) return
    if (Object.keys(draftRows).length === 0) {
      clearStoredLinkTypesTableDraft(draftScope.userId, draftScope.workspaceId)
      return
    }
    const payload = {
      v: 1 as const,
      draftRows: Object.fromEntries(
        Object.entries(draftRows).flatMap(([id, row]) => {
          const server = serverRows.find((item) => item.id === id)
          if (!server) return []
          const stored = serializeLinkTypeDraftRow(server, row)
          return stored ? [[id, stored]] : []
        }),
      ),
    }
    writeStoredLinkTypesTableDraft(draftScope.userId, draftScope.workspaceId, payload)
  }, [draftRows, draftScope?.userId, draftScope?.workspaceId, serverRows])

  const dirty = useCallback(() => Object.keys(draftRows).length > 0, [draftRows])
  const discardDraft = useCallback(() => {
    setDraftRows({})
    if (draftScope?.userId && draftScope.workspaceId) {
      clearStoredLinkTypesTableDraft(draftScope.userId, draftScope.workspaceId)
    }
  }, [draftScope?.userId, draftScope?.workspaceId])
  const saveLinkRow = useCallback(async (row: LinkTypeRow) => {
    const server = serverRows.find((item) => item.id === row.id)
    const steps: ModelStep[] = server ? buildLinkTypeUpdateSteps(server, row) : buildLinkTypeCreateSteps(row)
    if (steps.length === 0) return
    await commitModelSteps(queryClient, steps)
    rememberSaved(setDraftRows, row)
  }, [queryClient, serverRows])

  const reviewDraftRows = useCallback(async () => {
    for (const row of Object.values(draftRows)) await saveLinkRow(row)
  }, [draftRows, saveLinkRow])

  useEffect(() => {
    registerModelTableDraft({
      dirty,
      discard: discardDraft,
      review: reviewDraftRows,
      flushToDraft: reviewDraftRows,
    })
    return () => registerModelTableDraft(null)
  }, [dirty, discardDraft, reviewDraftRows])

  useEffect(() => {
    if (!pendingKey) return
    const row = serverRows.find((item) => item.id === pendingKey || item.key === pendingKey)
    if (!row) return
    setActiveRowId(row.id)
    setModelFocus({ kind: 'type', key: row.key })
    tryChooseModelSelection({ kind: 'type', typeKey: row.key })
    setPendingKey(null)
  }, [serverRows, pendingKey])

  const columns: Array<StandardColumn<LinkTypeRow>> = [
    {
      id: 'key',
      header: copy.key,
      editable: true,
      truncate: true,
      read: (row) => row.key,
      write: (row, value) => ({ ...row, key: value }),
      validate: (value) => (attributeKey(value) ? undefined : copy.validation),
    },
    {
      id: 'fromType',
      header: copy.fromType,
      type: 'enum',
      enumSelect: true,
      editable: true,
      width: 128,
      options: entityChoices,
      read: (row) => row.fromType,
      write: (row, value) => ({ ...row, fromType: value }),
    },
    {
      id: 'toType',
      header: copy.toType,
      type: 'enum',
      enumSelect: true,
      editable: true,
      width: 128,
      options: entityChoices,
      read: (row) => row.toType,
      write: (row, value) => ({ ...row, toType: value }),
    },
    {
      id: 'fromLabel',
      header: copy.linkForwardLabel,
      editable: true,
      truncate: true,
      width: 148,
      read: (row) => row.fromLabel,
      write: (row, value) => ({ ...row, fromLabel: value }),
    },
    {
      id: 'toLabel',
      header: copy.linkReverseLabel,
      editable: true,
      truncate: true,
      width: 148,
      read: (row) => row.toLabel,
      write: (row, value) => ({ ...row, toLabel: value }),
    },
    {
      id: 'fromCardinality',
      header: `${copy.fromType} ${copy.cardinality}`,
      type: 'enum',
      enumSelect: true,
      editable: true,
      width: 156,
      options: cardinalityOptions,
      read: (row) => row.fromCardinality,
      write: (row, value) => ({ ...row, fromCardinality: value === 'one' ? 'one' : 'many' }),
    },
    {
      id: 'toCardinality',
      header: `${copy.toType} ${copy.cardinality}`,
      type: 'enum',
      enumSelect: true,
      editable: true,
      width: 156,
      options: cardinalityOptions,
      read: (row) => row.toCardinality,
      write: (row, value) => ({ ...row, toCardinality: value === 'one' ? 'one' : 'many' }),
    },
  ]

  if (stored.isPending) return <StateNote tone="loading" title={copy.loadingModel} />
  if (stored.isError) return <StateNote tone="error" title={copy.errorModel} />

  return (
    <>
    <StandardEditableTable
      testId="link-types-table"
      columns={columns}
      rows={serverRows}
      draftRows={draftRows}
      onDraftRowsChange={setDraftRows}
      reviewVisible={dirty()}
      onNewRow={() => {
        setLinkName('')
        setFromLabel('')
        setToLabel('')
        setFromType(entityKeys[0] ?? '')
        setToType(entityKeys[0] ?? '')
        setFromCardinality('many')
        setToCardinality('many')
        setCreateOpen(true)
      }}
      newRowLabel={copy.newLinkType}
      filterValue={filter}
      onFilterChange={(value) => {
        setFilter(value)
        setActiveRowId(null)
      }}
      activeRowId={activeRowId}
      getRowKeyAttr={(row) => row.key}
      menuContext={(row) => (row?.key ? 'model-link' : 'model')}
      getMenuTarget={(row) => ({ typeKey: row?.key || undefined })}
      onActivateRow={(row) => {
        setActiveRowId(row.id)
        if (!row.key) return
        tryChooseModelSelection({ kind: 'type', typeKey: row.key })
        setModelFocus({ kind: 'type', key: row.key })
      }}
      saveCell={(row) => saveLinkRow(row)}
    />
    <CreateDialog
      open={createOpen}
      title={copy.newLinkType}
      description={copy.createDialogIntro}
      fields={[
        { id: 'name', label: copy.name, value: linkName, testId: 'new-name', autoFocus: true },
        { id: 'from', label: copy.fromType, value: fromType, testId: 'link-type-from', options: entityChoices },
        { id: 'to', label: copy.toType, value: toType, testId: 'link-type-to', options: entityChoices },
        { id: 'fromLabel', label: copy.linkForwardLabel, value: fromLabel, testId: 'link-type-from-label' },
        { id: 'toLabel', label: copy.linkReverseLabel, value: toLabel, testId: 'link-type-to-label' },
        { id: 'fromCardinality', label: `${copy.fromType} ${copy.cardinality}`, value: fromCardinality, testId: 'link-type-from-cardinality', options: cardinalityOptions },
        { id: 'toCardinality', label: `${copy.toType} ${copy.cardinality}`, value: toCardinality, testId: 'link-type-to-cardinality', options: cardinalityOptions },
      ]}
      validate={() => requiredFieldErrors([
        { id: 'name', value: linkName },
        { id: 'from', value: fromType },
        { id: 'to', value: toType },
      ])}
      onField={(id, value) => {
        if (id === 'name') {
          const slug = attributeKey(value.trim())
          if (slug && !fromLabel.trim()) setFromLabel(value.trim())
          if (slug && !toLabel.trim()) setToLabel(value.trim())
          setLinkName(value)
        }
        else if (id === 'from') setFromType(value)
        else if (id === 'to') setToType(value)
        else if (id === 'fromLabel') setFromLabel(value)
        else if (id === 'toLabel') setToLabel(value)
        else if (id === 'fromCardinality') setFromCardinality(value)
        else setToCardinality(value)
      }}
      onClose={() => setCreateOpen(false)}
      onSubmit={async () => {
        const name = requireText(linkName)
        const key = attributeKey(name)
        if (!key || !fromType || !toType) throw new Error(copy.validation)
        const row: LinkTypeRow = {
          id: key,
          key,
          fromType,
          toType,
          fromLabel: fromLabel.trim() || name,
          toLabel: toLabel.trim() || name,
          fromCardinality: fromCardinality === 'one' ? 'one' : 'many',
          toCardinality: toCardinality === 'one' ? 'one' : 'many',
        }
        const steps = buildLinkTypeCreateSteps(row)
        if (steps.length === 0) throw new Error(copy.validation)
        await commitModelSteps(queryClient, steps)
        setPendingKey(key)
      }}
    />
    </>
  )
}

export function ValueListsTable({ onOpenList }: { onOpenList?: (key: string) => void }) {
  const queryClient = useQueryClient()
  const { stored, defs } = useModelDefs()
  const [filter, setFilter] = useState('')
  const { activeRowId, setActiveRowId } = useActiveRowId()
  const [draftRows, setDraftRows] = useState<Record<string, ListRow>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const listKeyTouched = useRef(false)
  const [listName, setListName] = useState('')
  const [listKeyField, setListKeyField] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const rows = useMemo<ListRow[]>(
    () =>
      ((defs?.value_lists as Json[]) ?? []).map((list) => {
        const key = String(list.key ?? '')
        return {
          id: key,
          key,
          label: textValue(list.labels as Json, uiLanguage) || key,
          optionCount: ((list.options as Json[]) ?? []).length,
        }
      }),
    [defs],
  )

  useEffect(() => {
    if (!pendingKey) return
    const row = rows.find((item) => item.id === pendingKey || item.key === pendingKey)
    if (!row) return
    setActiveRowId(row.id)
    setModelFocus({ kind: 'value_list', key: row.key })
    setPendingKey(null)
  }, [rows, pendingKey])

  const columns: Array<StandardColumn<ListRow>> = [
    {
      id: 'label',
      header: copy.name,
      editable: true,
      read: (row) => row.label,
      write: (row, value) => ({ ...row, label: value }),
    },
    {
      id: 'key',
      header: copy.key,
      editable: true,
      read: (row) => row.key,
      write: (row, value) => ({ ...row, key: value }),
    },
    {
      id: 'options',
      header: copy.rows,
      type: 'readonly',
      editable: false,
      read: (row) => row.optionCount,
    },
  ]

  if (stored.isPending) return <StateNote tone="loading" title={copy.loadingModel} />
  if (stored.isError) return <StateNote tone="error" title={copy.errorModel} />

  return (
    <>
    <StandardEditableTable
      testId="value-lists-table"
      columns={columns}
      rows={rows}
      draftRows={draftRows}
      onDraftRowsChange={setDraftRows}
      onNewRow={() => {
        setListName('')
        setListKeyField('')
        setCreateOpen(true)
      }}
      newRowLabel={copy.newValueList}
      filterValue={filter}
      onFilterChange={(value) => {
        setFilter(value)
        setActiveRowId(null)
      }}
      activeRowId={activeRowId}
      menuContext={(row) => (row?.key ? 'model-list' : 'model')}
      getMenuTarget={(row) => ({ listKey: row?.key || undefined })}
      onActivateRow={(row) => {
        setActiveRowId(row.id)
        if (!row.key) return
        setModelFocus({ kind: 'value_list', key: row.key })
        onOpenList?.(row.key)
        window.dispatchEvent(new CustomEvent('braian-open-value-list', { detail: { key: row.key } }))
      }}
      saveCell={async (row) => {
        const existing = rows.some((item) => item.id === row.id)
        if (!existing) return
        await commitModelOperation(queryClient, 'model.update_value_list', {
          key: row.id,
          label: row.label,
          language: uiLanguage,
          ...(row.key !== row.id ? { new_key: row.key } : {}),
        })
        rememberSaved(setDraftRows, row)
      }}
    />
    <CreateDialog
      open={createOpen}
      title={copy.newValueList}
      description={copy.createDialogIntro}
      fields={[
        { id: 'name', label: copy.name, value: listName, testId: 'new-name', autoFocus: true },
        { id: 'key', label: copy.key, value: listKeyField, testId: 'new-key' },
      ]}
      validate={() => requiredFieldErrors([
        { id: 'name', value: listName },
        { id: 'key', value: listKeyField || listName },
      ])}
      onField={(id, value) => {
        if (id === 'name') {
          const next = applyModelNameAutoFill(value, { name: value, key: listKeyField, plural: '' }, { key: listKeyTouched.current, plural: true })
          setListName(next.name)
          if (!listKeyTouched.current) setListKeyField(next.key)
          return
        }
        listKeyTouched.current = true
        setListKeyField(value)
      }}
      onClose={() => {
        listKeyTouched.current = false
        setCreateOpen(false)
      }}
      onSubmit={async () => {
        const label = requireText(listName)
        const key = attributeKey(listKeyField || label)
        if (!key) throw new Error(copy.validation)
        await commitModelOperation(queryClient, 'model.create_value_list', { key, label, language: uiLanguage })
        setPendingKey(key)
      }}
    />
    </>
  )
}

export function ValueListValuesTable({ listKey }: { listKey: string }) {
  const queryClient = useQueryClient()
  const { stored, defs } = useModelDefs()
  const [filter, setFilter] = useState('')
  const { activeRowId, setActiveRowId } = useActiveRowId()
  const [draftRows, setDraftRows] = useState<Record<string, OptionRow>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const [optionName, setOptionName] = useState('')
  const [optionCode, setOptionCode] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const rows = useMemo(() => valueListOptions(defs, listKey), [defs, listKey])

  useEffect(() => {
    if (!pendingKey) return
    const row = rows.find((item) => item.id === pendingKey || item.code === pendingKey)
    if (!row) return
    setActiveRowId(row.id)
    setPendingKey(null)
  }, [rows, pendingKey])

  const columns: Array<StandardColumn<OptionRow>> = [
    {
      id: 'label',
      header: copy.name,
      editable: true,
      read: (row) => row.label,
      write: (row, value) => ({ ...row, label: value }),
    },
    {
      id: 'code',
      header: copy.key,
      editable: true,
      read: (row) => row.code,
      write: (row, value) => ({ ...row, code: value }),
    },
  ]

  if (!listKey) return <StateNote tone="empty" title={copy.pickValueList} />
  if (stored.isPending) return <StateNote tone="loading" title={copy.loadingModel} />

  return (
    <>
    <StandardEditableTable
      testId="value-list-values-table"
      columns={columns}
      rows={rows}
      draftRows={draftRows}
      onDraftRowsChange={setDraftRows}
      onNewRow={() => {
        setOptionName('')
        setOptionCode('')
        setCreateOpen(true)
      }}
      newRowLabel={copy.newListValue}
      filterValue={filter}
      onFilterChange={(value) => {
        setFilter(value)
        setActiveRowId(null)
      }}
      activeRowId={activeRowId}
      onActivateRow={(row) => setActiveRowId(row.id)}
      menuContext={(row) => (row?.code ? 'model-option' : 'model-list')}
      getMenuTarget={(row) => ({
        listKey: row?.listKey || listKey,
        optionCode: row?.code || undefined,
      })}
      reorderable
      saveCell={async (row) => {
        const options = rows.map((item) => item.id === row.id ? { code: row.code, label: row.label } : { code: item.code, label: item.label })
        if (!rows.some((item) => item.id === row.id)) return
        await commitModelOperation(queryClient, 'model.update_value_list', {
          key: listKey,
          language: uiLanguage,
          options,
        })
        rememberSaved(setDraftRows, row)
      }}
      onReorder={async (ordered) => {
        await commitModelOperation(queryClient, 'model.update_value_list', {
          key: listKey,
          language: uiLanguage,
          options: ordered.map((item) => ({ code: item.code, label: item.label })),
        })
        setDraftRows({})
      }}
    />
    <CreateDialog
      open={createOpen}
      title={copy.newListValue}
      description={copy.createDialogIntro}
      fields={[
        { id: 'name', label: copy.name, value: optionName, testId: 'new-name', autoFocus: true },
        { id: 'code', label: copy.key, value: optionCode, testId: 'new-key' },
      ]}
      onField={(id, value) => {
        if (id === 'name') setOptionName(value)
        else setOptionCode(value)
      }}
      onClose={() => setCreateOpen(false)}
      onSubmit={async () => {
        const label = requireText(optionName)
        const code = attributeKey(optionCode || label)
        if (!code) throw new Error(copy.validation)
        await commitModelOperation(queryClient, 'model.update_value_list', {
          key: listKey,
          language: uiLanguage,
          options: [...rows.map((row) => ({ code: row.code, label: row.label })), { code, label }],
        })
        setPendingKey(code)
      }}
    />
    </>
  )
}

export function UnitsTable() {
  const queryClient = useQueryClient()
  const { stored, defs } = useModelDefs()
  const [filter, setFilter] = useState('')
  const { activeRowId, setActiveRowId } = useActiveRowId()
  const [draftRows, setDraftRows] = useState<Record<string, UnitRow>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const [familyName, setFamilyName] = useState('')
  const [unitCode, setUnitCode] = useState('')
  const [factor, setFactor] = useState('1')
  const [offset, setOffset] = useState('0')
  const [symbol, setSymbol] = useState('')
  const [unitLabel, setUnitLabel] = useState('')
  const [pendingId, setPendingId] = useState<string | null>(null)
  const rows = useMemo<UnitRow[]>(() => {
    const out: UnitRow[] = []
    for (const family of (defs?.unit_families as Json[] | undefined) ?? []) {
      const familyKey = String(family.key ?? '')
      const baseUnit = String(family.base_unit ?? '')
      const familyLabel = familyKey
      for (const unit of (family.units as Json[] | undefined) ?? []) {
        const code = String(unit.code ?? '')
        out.push({
          id: `${familyKey}:${code}`,
          family: familyLabel,
          familyKey,
          baseUnit,
          code,
          factor: String(unit.factor ?? '1'),
          offset: String(unit.offset ?? '0'),
          symbol: String(unit.symbol ?? code),
          label: textValue(unit.labels as Json, uiLanguage),
          isBase: code === baseUnit,
        })
      }
      if (((family.units as Json[] | undefined) ?? []).length === 0) {
        out.push({
          id: `${familyKey}:`,
          family: familyLabel,
          familyKey,
          baseUnit,
          code: '',
          factor: '',
          offset: '',
          symbol: '',
          label: '',
          isBase: false,
        })
      }
    }
    return out
  }, [defs])

  useEffect(() => {
    if (!pendingId) return
    const row = rows.find((item) => item.id === pendingId)
    if (!row) return
    setActiveRowId(row.id)
    setPendingId(null)
  }, [rows, pendingId])

  const columns: Array<StandardColumn<UnitRow>> = [
    {
      id: 'family',
      header: copy.unitFamilies,
      editable: false,
      width: 160,
      truncate: true,
      read: (row) => row.family,
      write: (row, value) => ({ ...row, family: value }),
    },
    {
      id: 'code',
      header: copy.key,
      editable: true,
      width: 112,
      read: (row) => row.code,
      write: (row, value) => ({ ...row, code: value }),
    },
    {
      id: 'labels',
      header: copy.labels,
      editable: true,
      read: (row) => row.label,
      write: (row, value) => ({ ...row, label: value }),
    },
    {
      id: 'symbol',
      header: copy.symbol,
      editable: true,
      read: (row) => row.symbol,
      write: (row, value) => ({ ...row, symbol: value }),
    },
    {
      id: 'factor',
      header: copy.factor,
      type: 'number',
      editable: true,
      read: (row) => row.factor,
      write: (row, value) => ({ ...row, factor: value }),
      display: (row) => (row.isBase ? '1' : row.factor),
    },
    {
      id: 'offset',
      header: copy.offset,
      type: 'number',
      editable: true,
      read: (row) => row.offset,
      write: (row, value) => ({ ...row, offset: value }),
      display: (row) => (row.isBase ? '0' : row.offset),
    },
    {
      id: 'isBase',
      header: copy.baseUnit,
      type: 'readonly',
      editable: false,
      read: (row) => (row.isBase ? copy.baseUnit : ''),
    },
  ]

  if (stored.isPending) return <StateNote tone="loading" title={copy.loadingModel} />
  if (stored.isError) return <StateNote tone="error" title={copy.errorModel} />

  return (
    <>
    <StandardEditableTable
      testId="units-table"
      columns={columns}
      rows={rows}
      draftRows={draftRows}
      onDraftRowsChange={setDraftRows}
      onNewRow={() => {
        setFamilyName('')
        setUnitCode('')
        setFactor('1')
        setOffset('0')
        setSymbol('')
        setUnitLabel('')
        setCreateOpen(true)
      }}
      newRowLabel={copy.newUnit}
      filterValue={filter}
      onFilterChange={(value) => {
        setFilter(value)
        setActiveRowId(null)
      }}
      activeRowId={activeRowId}
      onActivateRow={(row) => setActiveRowId(row.id)}
      menuContext={(row) => {
        if (row?.code) return 'model-unit'
        if (row?.family) return 'model-family'
        return 'model'
      }}
      getMenuTarget={(row) => ({
        familyKey: row?.family || undefined,
        unitCode: row?.code || undefined,
      })}
      saveCell={async (row) => {
        const existing = rows.some((item) => item.id === row.id)
        if (!existing || !row.code) return
        const unit = row.id.split(':').pop()
        await commitModelOperation(queryClient, 'model.update_unit', {
          unit_family: row.familyKey,
          unit,
          factor: row.factor,
          offset: row.offset,
          symbol: row.symbol,
          label: row.label,
          ...(row.code !== unit ? { new_code: row.code } : {}),
        })
        rememberSaved(setDraftRows, row)
      }}
    />
    <CreateDialog
      open={createOpen}
      title={copy.newUnit}
      description={copy.newUnitHint}
      fields={[
        { id: 'family', label: copy.unitFamilies, value: familyName, testId: 'new-name', autoFocus: true },
        { id: 'code', label: copy.unit, value: unitCode, testId: 'new-key' },
        { id: 'symbol', label: copy.symbol, value: symbol, testId: 'new-symbol' },
        { id: 'factor', label: copy.factor, value: factor, testId: 'new-factor' },
        { id: 'offset', label: copy.offset, value: offset, testId: 'new-offset' },
        { id: 'labels', label: copy.labels, value: unitLabel, testId: 'new-labels' },
      ]}
      validate={() => requiredFieldErrors([
        { id: 'family', value: familyName },
        { id: 'code', value: unitCode || familyName },
      ])}
      onField={(id, value) => {
        if (id === 'family') setFamilyName(value)
        else if (id === 'code') setUnitCode(value)
        else if (id === 'symbol') setSymbol(value)
        else if (id === 'factor') setFactor(value)
        else if (id === 'offset') setOffset(value)
        else setUnitLabel(value)
      }}
      onClose={() => setCreateOpen(false)}
      onSubmit={async () => {
        const family = requireText(familyName)
        const code = unitCode.trim() || family
        const unit = {
          code,
          factor: factor.trim() || '1',
          offset: offset.trim() || '0',
          symbol: symbol.trim(),
          label: unitLabel.trim(),
        }
        const hasFamily = ((defs?.unit_families as Json[]) ?? []).some((item) => String(item.key) === family)
        if (!hasFamily) {
          await commitModelOperation(queryClient, 'model.create_unit_family', {
            key: family,
            dimension: family,
            base_unit: code,
            units: [unit],
          })
        } else {
          await commitModelOperation(queryClient, 'model.add_unit', {
            unit_family: family,
            ...unit,
          })
        }
        setPendingId(`${family}:${code}`)
      }}
    />
    </>
  )
}

/** Thin wrapper kept for shell routing. */
export function ModelTableView({ view, draftScope }: { view: { type: string; state: Json }; draftScope?: ModelTableDraftScope }) {
  if (view.type === 'object_types') return <ObjectTypesTable />
  if (view.type === 'link_types') return <LinkTypesTable draftScope={draftScope} />
  if (view.type === 'value_lists') return <ValueListsTable />
  if (view.type === 'value_list_values') return <ValueListValuesTable listKey={String(view.state.list_key ?? '')} />
  if (view.type === 'units') return <UnitsTable />
  return <StateNote tone="empty" title={copy.unknownView} />
}
