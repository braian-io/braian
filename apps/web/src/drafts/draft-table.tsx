import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CircleAlert, Pencil, Plus } from 'lucide-react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import * as api from '../api/client'
import { Button } from '../components/ui/button'
import { StandardTableChrome } from '../standard-table'
import { copy } from '../i18n'
import { DiffGridCell } from '../diff-grid'
import { inCatalog } from '../catalog-scope'
import { importCellText, rowClass } from '../import/model'
import { importErrorLines } from '../review-cells'
import { setSkipInvalid } from '../import/controller'

const PAGE = 100
const ROW = 30

type Cell = { value?: unknown; before?: unknown; state?: string; error?: { message?: string }; warning?: { message?: string } }
type DraftRow = {
  row_no: number
  status: string
  object_key?: string | null
  cells: Record<string, Cell>
  errors?: unknown
}
type DraftColumn = { col: number; header: string; label?: string; options?: Array<{ value: string; label: string }> | null }
type Page = {
  total: number
  kind?: string
  session_id?: string
  columns?: DraftColumn[]
  counters?: Record<string, number>
  skip_invalid?: boolean
  rows?: DraftRow[]
}

const FILTERS: Array<{ id: string; label: string; tone: string }> = [
  { id: 'all', label: copy.all, tone: 'neutral' },
  { id: 'new', label: copy.importNew, tone: 'ok' },
  { id: 'changed', label: copy.importChanged, tone: 'warn' },
  { id: 'failed', label: copy.importErrors, tone: 'danger' },
  { id: 'unchanged', label: copy.importUnchanged, tone: 'neutral' },
  { id: 'excluded', label: copy.importExcluded, tone: 'neutral' },
]

export type DraftTableProps = {
  /** Catalog key for import row edits. */
  catalogKey?: string
  /** The proposal that holds the draft. */
  proposalId: string
  /** Changes whenever the draft changes on the server (status, counters). */
  version?: string
  /** Rows the reviewer left out; they are sent as exclude_rows on approve. */
  excluded: number[]
  onExcludedChange: (next: number[]) => void
  editable?: boolean
  testId?: string
}

/**
 * The review table for a draft: paged from the server, virtualized, editable cell by cell.
 * Import dialog (Check step) and the Review pane render the same component.
 */
export function DraftTable({ catalogKey = '', proposalId, version = '', excluded, onExcludedChange, editable = true, testId = 'draft-table' }: DraftTableProps) {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState('all')
  const [text, setText] = useState('')
  const [debounced, setDebounced] = useState('')
  const [editing, setEditing] = useState<{ row: number; col: number; text: string } | null>(null)
  const [error, setError] = useState('')
  const parent = useRef<HTMLDivElement>(null)
  const status = filter === 'all' ? undefined : filter
  const q = debounced || undefined
  useEffect(() => {
    const next = text.trim()
    if (!next) {
      setDebounced('')
      return
    }
    const timer = window.setTimeout(() => setDebounced(next), 120)
    return () => window.clearTimeout(timer)
  }, [text])
  const head = useQuery({
    queryKey: ['draft-rows', proposalId, filter, q, 'head', version],
    queryFn: () => api.get('/v1/proposals/{id}/rows', { params: { path: { id: proposalId }, query: { offset: 0, limit: 1, status, q } } }) as Promise<Page>,
  })
  const total = head.data?.total ?? 0
  const columns = head.data?.columns ?? []
  const counters = head.data?.counters ?? {}
  const sessionId = head.data?.session_id
  const skipInvalid = head.data?.skip_invalid === true
  const [busy, setBusy] = useState(false)
  const changeSkipInvalid = async (value: boolean) => {
    if (!sessionId) return
    setBusy(true)
    try {
      await setSkipInvalid(sessionId, value)
      setError('')
      await queryClient.invalidateQueries({ queryKey: ['draft-rows', proposalId] })
      await queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : copy.draftChangeFailed)
    } finally {
      setBusy(false)
    }
  }
  const virtualizer = useVirtualizer({ count: total, getScrollElement: () => parent.current, estimateSize: () => ROW, overscan: 12 })
  const visible = virtualizer.getVirtualItems()
  const pages = [...new Set(visible.map((item) => Math.floor(item.index / PAGE)))]
  const windows = useQueries({
    queries: pages.map((page) => ({
      queryKey: ['draft-rows', proposalId, filter, q, 'page', page, version, total],
      queryFn: () => api.get('/v1/proposals/{id}/rows', { params: { path: { id: proposalId }, query: { offset: page * PAGE, limit: PAGE, status, q } } }) as Promise<Page>,
    })),
  })
  const byIndex = new Map<number, DraftRow>()
  windows.forEach((result, index) => {
    const page = pages[index] ?? 0
    ;(result.data?.rows ?? []).forEach((row, offset) => byIndex.set(page * PAGE + offset, row))
  })

  useEffect(() => {
    setEditing(null)
  }, [filter, proposalId, q])

  const commit = async () => {
    const current = editing
    if (!current || !sessionId) return
    setEditing(null)
    try {
      const patchRow = () => api.patch('/v1/imports/{id}/rows/{row_no}', {
        params: { path: { id: sessionId, row_no: current.row } },
        body: { col: current.col, value: current.text },
      })
      await (catalogKey ? inCatalog(catalogKey, patchRow) : patchRow())
      setError('')
      await queryClient.invalidateQueries({ queryKey: ['draft-rows', proposalId] })
      await queryClient.invalidateQueries({ queryKey: ['proposal', proposalId] })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : copy.draftEditFailed)
    }
  }
  const onEditKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void commit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setEditing(null)
    }
  }
  const toggle = (rowNo: number) =>
    onExcludedChange(excluded.includes(rowNo) ? excluded.filter((item) => item !== rowNo) : [...excluded, rowNo])
  const template = `${editable ? '28px ' : ''}56px 28px repeat(${Math.max(columns.length, 1)}, minmax(110px, 1fr))`
  const count = (id: string) =>
    id === 'all'
      ? ['new', 'changed', 'failed', 'unchanged', 'excluded'].reduce((sum, key) => sum + Number(counters[key] ?? 0), 0)
      : Number(counters[id] ?? 0)

  if (head.isPending) {
    return (
      <StandardTableChrome testId={testId} filterValue={text} onFilterChange={setText}>
        <div className="import-table" aria-busy="true" data-testid={`${testId}-loading`} style={{ minHeight: ROW * 8 }} />
      </StandardTableChrome>
    )
  }

  return (
    <StandardTableChrome
      testId={testId}
      rowCount={total}
      filterValue={text}
      onFilterChange={setText}
    >
      <div className="import-counters" role="group" aria-label={copy.filterRowsLabel}>
        {FILTERS.map((item) => (
          <Button
            key={item.id}
            type="button"
            variant="ghost"
            className={`meta-chip ${item.tone}${filter === item.id ? ' on' : ''}`}
            aria-pressed={filter === item.id}
            data-testid={`draft-filter-${item.id}`}
            onClick={() => setFilter(item.id)}
          >
            {item.label} {count(item.id)}
          </Button>
        ))}
        {excluded.length > 0 ? <span className="meta-chip neutral">{copy.leftOut.replace('{count}', String(excluded.length))}</span> : null}
        {editable && sessionId ? (
          <label className="import-empty-clears" title={copy.leaveOutInvalidHint}>
            <input
              type="checkbox"
              data-testid="draft-skip-invalid"
              checked={skipInvalid}
              disabled={busy}
              onChange={(event) => void changeSkipInvalid(event.target.checked)}
            />
            {' '}{copy.leaveOutInvalid}
          </label>
        ) : null}
        {error ? <span className="error" role="alert" data-testid="draft-error">{error}</span> : null}
      </div>
      <div className="import-table" ref={parent} style={{ maxHeight: '70vh' }}>
        <div className="import-row head" style={{ display: 'grid', gridTemplateColumns: template, position: 'sticky', top: 0, zIndex: 1, background: 'var(--panel)', height: ROW }}>
          {editable ? <span /> : null}
          <span>#</span>
          <span />
          {columns.map((column) => (
            <strong key={column.col} title={column.header}>{column.label ?? column.header}</strong>
          ))}
        </div>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {visible.map((item) => {
            const row = byIndex.get(item.index)
            if (!row) return null
            const skipped = excluded.includes(row.row_no) || row.status === 'excluded'
            return (
              <div
                key={row.row_no}
                className={rowClass(row.status)}
                data-testid={`import-row-${row.status}`}
                data-row-status={row.status}
                style={{
                  position: 'absolute',
                  top: 0,
                  transform: `translateY(${item.start}px)`,
                  height: ROW,
                  display: 'grid',
                  gridTemplateColumns: template,
                  opacity: skipped ? 0.45 : 1,
                }}
              >
                {editable ? (
                  <span>
                    {row.status === 'new' || row.status === 'changed' || row.status === 'excluded' ? (
                      <input
                        type="checkbox"
                        aria-label={copy.includeRow.replace('{row}', String(row.row_no))}
                        checked={!skipped}
                        onChange={() => toggle(row.row_no)}
                      />
                    ) : null}
                  </span>
                ) : null}
                <span>{row.row_no}</span>
                <span title={[row.status, ...importErrorLines(row.errors)].filter(Boolean).join(' ')}>
                  {row.status === 'failed' ? <CircleAlert size={14} aria-hidden="true" /> : row.status === 'new' ? <Plus size={14} aria-hidden="true" /> : row.status === 'changed' ? <Pencil size={14} aria-hidden="true" /> : null}
                  {importErrorLines(row.errors).length > 0 ? (
                    <span className="error" data-testid={`import-row-error-${row.row_no}`}>{importErrorLines(row.errors).join(' ')}</span>
                  ) : null}
                </span>
                {columns.map((column) => {
                  const cell = row.cells[String(column.col)]
                  const active = editing?.row === row.row_no && editing.col === column.col
                  return (
                    <DiffGridCell
                      key={column.col}
                      cell={cell}
                      testId={`draft-cell-${row.row_no}-${column.col}`}
                      tabIndex={editable ? 0 : undefined}
                      onDoubleClick={() => editable && setEditing({ row: row.row_no, col: column.col, text: importCellText(cell?.value) })}
                      onKeyDown={(event) => {
                        if (editable && (event.key === 'Enter' || event.key === 'F2') && !active) {
                          event.preventDefault()
                          setEditing({ row: row.row_no, col: column.col, text: importCellText(cell?.value) })
                        }
                      }}
                    >
                      {active && column.options ? (
                        <select
                          autoFocus
                          aria-label={copy.editField.replace('{field}', column.label ?? column.header)}
                          data-testid={`draft-select-${row.row_no}-${column.col}`}
                          value={editing.text}
                          onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                          onKeyDown={onEditKey as unknown as (event: KeyboardEvent<HTMLSelectElement>) => void}
                          onBlur={() => void commit()}
                          style={{ width: '100%' }}
                        >
                          {column.options.some((option) => option.value === editing.text) ? null : <option value={editing.text}>{editing.text}</option>}
                          {column.options.map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      ) : active ? (
                        <input
                          autoFocus
                          aria-label={copy.editField.replace('{field}', column.label ?? column.header)}
                          value={editing.text}
                          onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                          onKeyDown={onEditKey}
                          onBlur={() => void commit()}
                          style={{ width: '100%' }}
                        />
                      ) : null}
                    </DiffGridCell>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </StandardTableChrome>
  )
}
