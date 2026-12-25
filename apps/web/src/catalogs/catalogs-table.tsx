import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useCatalogsQuery, type CatalogListRow } from '../catalog-list'
import { ApiError } from '../api'
import { errorCodeFromBody } from '../write-error'
import { selectedCatalogRow, setCatalogSelection } from '../catalog-selection'
import { Button } from '../components/ui/button'
import { copy } from '../i18n'
import { registerCommandRunner } from '../command-registry'
import { onDraftChange, requestDiscardDraft, requestReview, stageModelSteps } from '../model-stage'
import { commitModelSteps } from '../model-commit'
import { publishProposal } from '../proposal-bus'
import { reportWriteError } from '../write-error'
import { StateNote } from '../states'
import {
  SaveCellFieldError,
  StandardEditableTable,
  type EditRequest,
  type StandardColumn,
} from '../standard-editable-table'
import { isValidCatalogKey } from '../catalog-key'
import { attributeKey } from '../model-view'

export type CatalogTableRow = {
  id: string
  key: string
  name: string
  typeKey: string
  editable: boolean
}

function rowFromApi(row: CatalogListRow): CatalogTableRow | null {
  const id = row.id ?? row.key ?? ''
  const key = row.key ?? ''
  if (!id || !key) return null
  return {
    id,
    key,
    name: row.name ?? key,
    typeKey: row.type_key ?? '',
    editable: row.editable !== false,
  }
}

function validateNewCatalogRow(row: CatalogTableRow): string {
  const key = row.key.trim() || attributeKey(row.name)
  if (!key) {
    throw new SaveCellFieldError(copy.catalogKeyRequired, 'key')
  }
  if (!isValidCatalogKey(key)) {
    throw new SaveCellFieldError(copy.catalogKeyInvalid, 'key')
  }
  if (!row.typeKey.trim()) {
    throw new SaveCellFieldError(copy.catalogTypeRequired, 'type')
  }
  return key
}

function upsertStep(row: CatalogTableRow, renamedFrom?: string) {
  return {
    op: 'upsert_catalog' as const,
    catalog: {
      key: row.key.trim(),
      ...(renamedFrom ? { renamed_from: renamedFrom } : {}),
      name: row.name.trim() || row.key.trim(),
      ...(row.typeKey.trim() ? { type_key: row.typeKey.trim() } : {}),
      editable: row.editable,
    },
  }
}

export function CatalogsTable() {
  const queryClient = useQueryClient()
  const listed = useCatalogsQuery()
  const [filter, setFilter] = useState('')
  const [draftRows, setDraftRows] = useState<Record<string, CatalogTableRow>>({})
  const [activeRowId, setActiveRowId] = useState<string | null>(null)
  const [editRequest, setEditRequest] = useState<EditRequest | null>(null)
  const [message, setMessage] = useState<{ text: string; tone: 'error' | 'empty' } | null>(null)
  const [draftConflict, setDraftConflict] = useState(false)
  const [nextNew, setNextNew] = useState(0)
  const rowsRef = useRef<CatalogTableRow[]>([])
  const activeIdRef = useRef<string | null>(null)

  useEffect(() => {
    // The list is cached at login. A catalog created by a model save after that
    // fetch (including a second catalog of a type that already has one) is
    // already committed; opening this table has to read it.
    void queryClient.invalidateQueries({ queryKey: ['catalogs'] })
    return onDraftChange(() => {
      void queryClient.invalidateQueries({ queryKey: ['catalogs'] })
    })
  }, [queryClient])

  const rows = useMemo(() => {
    return (listed.data ?? [])
      .map(rowFromApi)
      .filter((row): row is CatalogTableRow => row != null)
      .sort((left, right) => left.name.localeCompare(right.name) || left.key.localeCompare(right.key))
  }, [listed.data])

  const displayRows = useMemo(() => {
    const byId = new Map(rows.map((row) => [row.id, row]))
    for (const [id, draftRow] of Object.entries(draftRows)) {
      if (!byId.has(id)) byId.set(id, draftRow)
    }
    return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name) || left.key.localeCompare(right.key))
  }, [rows, draftRows])

  rowsRef.current = displayRows
  activeIdRef.current = activeRowId

  useEffect(() => {
    const row = selectedCatalogRow(displayRows, activeRowId)
    setCatalogSelection(row?.key ? { key: row.key } : null)
  }, [activeRowId, displayRows])

  useEffect(() => () => setCatalogSelection(null), [])

  const isPersisted = (row: CatalogTableRow) => rows.some((item) => item.id === row.id)
  const isNew = (row: CatalogTableRow) => row.id.startsWith('catalog-new-') || !isPersisted(row)

  const runAction = async (action: 'new' | 'rename' | 'delete' | 'infer') => {
    const row = selectedCatalogRow(rowsRef.current, activeIdRef.current)
    if (action === 'new') {
      const id = `catalog-new-${nextNew}`
      setNextNew((value) => value + 1)
      const draft: CatalogTableRow = { id, key: '', name: '', typeKey: '', editable: true }
      setDraftRows((current) => ({ ...current, [id]: draft }))
      setActiveRowId(id)
      queueMicrotask(() => setEditRequest({ rowId: id, columnId: 'key' }))
      return
    }
    if (!row) return
    if (action === 'rename') {
      setActiveRowId(row.id)
      queueMicrotask(() => setEditRequest({ rowId: row.id, columnId: 'name' }))
      return
    }
    if (action === 'delete') {
      if (!row.key) return
      setMessage(null)
      setDraftConflict(false)
      try {
        const staged = await stageModelSteps([{ op: 'delete_catalog', key: row.key }])
        void staged
        requestReview({ fastConfirm: true })
      } catch (reason: unknown) {
        if (reason instanceof ApiError && errorCodeFromBody(reason.body) === 'draft_conflict') {
          setDraftConflict(true)
          setMessage({ text: copy.draftConflict, tone: 'error' })
          return
        }
        reportWriteError(reason)
      }
      return
    }
    if (action === 'infer') {
      if (!row.key) return
      setMessage(null)
      try {
        const path = `/v1/catalogs/${encodeURIComponent(row.key)}/infer`
        const response = await fetch(path, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ headers: [] }),
        })
        if (!response.ok) {
          const text = await response.text()
          throw new ApiError(response.status, text || response.statusText, null)
        }
        const payload = await response.json() as { proposal_id?: string | null }
        const proposalId = String(payload.proposal_id ?? '')
        if (!proposalId) {
          setMessage({ text: copy.inferNothingNew, tone: 'empty' })
          return
        }
        publishProposal(
          proposalId,
          'catalog.infer',
          undefined,
          row.key,
        )
        setMessage({ text: copy.catalogProposalReady, tone: 'empty' })
      } catch (reason: unknown) {
        const detail = reason instanceof ApiError ? reason.message : ''
        setMessage({
          text: detail || copy.inferModelFailed,
          tone: 'error',
        })
        reportWriteError(reason)
      }
    }
  }

  const runRef = useRef(runAction)
  runRef.current = runAction
  useEffect(() => {
    const stops = [
      registerCommandRunner('catalog:new', () => { void runRef.current('new') }),
      registerCommandRunner('catalog:rename', () => { void runRef.current('rename') }),
      registerCommandRunner('catalog:delete', () => { void runRef.current('delete') }),
      registerCommandRunner('catalog:infer', () => { void runRef.current('infer') }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [])

  const columns: Array<StandardColumn<CatalogTableRow>> = [
    {
      id: 'name',
      header: copy.catalogName,
      editable: true,
      truncate: true,
      read: (row) => row.name,
      write: (row, value) => ({ ...row, name: value }),
    },
    {
      id: 'key',
      header: copy.catalogKey,
      headerTitle: copy.catalogKeyHint,
      editable: true,
      truncate: true,
      read: (row) => row.key,
      write: (row, value) => ({ ...row, key: attributeKey(value) }),
      display: (row) => row.key || '—',
    },
    {
      id: 'type',
      header: copy.catalogType,
      headerTitle: copy.catalogTypeHint,
      editable: true,
      truncate: true,
      read: (row) => row.typeKey,
      write: (row, value) => ({ ...row, typeKey: attributeKey(value) }),
      display: (row) => row.typeKey || '—',
    },
    {
      id: 'editable',
      header: copy.catalogEditable,
      headerTitle: copy.catalogEditableHint,
      type: 'boolean',
      display: 'checkbox',
      editable: true,
      read: (row) => row.editable,
      write: (row, value) => ({ ...row, editable: value === 'true' }),
    },
  ]

  if (listed.isPending) {
    return (
      <div data-testid="catalogs-table">
        <StateNote tone="loading" title={copy.loading} />
      </div>
    )
  }
  if (listed.isError) {
    return (
      <div data-testid="catalogs-table">
        <StateNote tone="error" title={copy.catalogCreateFailed} />
      </div>
    )
  }

  return (
    <div data-testid="catalogs-table">
      {message ? <StateNote tone={message.tone} title={message.text} testId="catalog-inline-message" /> : null}
      {draftConflict ? (
        <Button
          type="button"
          variant="default"
          data-testid="catalog-discard-draft"
          onClick={() => {
            requestDiscardDraft()
            setDraftConflict(false)
            setMessage(null)
          }}
        >
          {copy.discardDraft}
        </Button>
      ) : null}
      <StandardEditableTable
        testId="catalogs-table-chrome"
        columns={columns}
        rows={rows}
        draftRows={draftRows}
        onDraftRowsChange={setDraftRows}
        onNewRow={() => { void runAction('new') }}
        newRowLabel={copy.newCatalog}
        filterValue={filter}
        onFilterChange={(value) => {
          setFilter(value)
          setActiveRowId(null)
        }}
        activeRowId={activeRowId}
        onActivateRow={(row) => setActiveRowId(row.id)}
        getRowTestId={() => 'catalog-row'}
        getRowKeyAttr={(row) => row.key || row.id}
        canEdit={(row, column) => {
          if (column.id === 'key' && isPersisted(row)) return false
          return true
        }}
        menuContext={(row) => (row?.key ? 'model-catalog' : 'model')}
        getMenuTarget={(row) => ({
          catalogKey: row?.key || undefined,
        })}
        editRequest={editRequest}
        onEditRequestHandled={() => setEditRequest(null)}
        onCancelEdit={({ rowId }) => {
          const row = displayRows.find((item) => item.id === rowId)
          if (!row || !isNew(row)) return
          setDraftRows((current) => {
            if (!(rowId in current)) return current
            const next = { ...current }
            delete next[rowId]
            return next
          })
          if (activeRowId === rowId) setActiveRowId(null)
        }}
        saveCell={async (row) => {
          setMessage(null)
          try {
            if (isNew(row)) {
              const key = validateNewCatalogRow(row)
              await commitModelSteps(queryClient, [upsertStep({ ...row, key, name: row.name.trim() || key })])
            } else {
              const stored = rows.find((item) => item.id === row.id)
              if (!stored) return
              if (row.key !== stored.key) throw new Error(copy.catalogKeyLocked)
              await commitModelSteps(queryClient, [upsertStep(row)])
            }
          } catch (reason: unknown) {
            if (reason instanceof ApiError && errorCodeFromBody(reason.body) === 'type_required') {
              throw new SaveCellFieldError(copy.catalogTypeRequired, 'type')
            }
            if (reason instanceof ApiError && errorCodeFromBody(reason.body) === 'bad_key') {
              throw new SaveCellFieldError(copy.catalogKeyInvalid, 'key')
            }
            throw reason
          }
          setDraftRows((current) => {
            const next = { ...current }
            delete next[row.id]
            return next
          })
        }}
      />
    </div>
  )
}