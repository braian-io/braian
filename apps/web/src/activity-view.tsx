import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { ApiError, api, freeObject, type Json } from './api'
import {
  activityActionLabel,
  activityChangeText,
  activityEntityLabel,
  activityFiltersFromState,
  activityFiltersToState,
  activityQuery,
  activityRowOpensObject,
  ACTIVITY_KINDS,
  type ActivityFilters,
  type ActivityItem,
  type ActivityPage,
} from './activity-model'
import { useCatalogsQuery } from './catalog-list'
import { Button } from './components/ui/button'
import { formatTimestamp } from './format'
import { copy, uiLanguage } from './i18n'
import { StateNote } from './states'
import { saveViewChange, viewStateRecord } from './view-state-save'
import { writeErrorMessage } from './write-error'

type ActivityViewProps = {
  view: { id: string; type: string; title: string; pane?: string; position?: number; state: Json; updated_at?: string | null }
  workspaceId: string
  catalogKey: string
  onOpenObject: (input: { id: string; deleted: boolean }) => void
  onOpenProposal: (id: string) => void
}

function actionLabels() {
  return {
    edit: copy.activityEdited,
    link: copy.activityLinked,
    proposal: copy.activityAccepted,
    create: copy.activityCreated,
    delete: copy.activityDeleted,
    restore: copy.activityRestored,
    model: copy.activityChangedModel,
    accepted: copy.activityAccepted,
    discarded: copy.activityDiscarded,
  }
}

function kindLabel(kind: string) {
  if (kind === 'edit') return copy.activityKindEdit
  if (kind === 'link') return copy.activityKindLink
  if (kind === 'proposal') return copy.activityKindProposal
  if (kind === 'create') return copy.activityKindCreate
  if (kind === 'delete') return copy.activityKindDelete
  if (kind === 'restore') return copy.activityKindRestore
  if (kind === 'model') return copy.activityKindModel
  return copy.activityKindAll
}

async function fetchActivity(filters: ActivityFilters, before?: string | null): Promise<ActivityPage> {
  const body = await api.get('/v1/activity', { params: { query: activityQuery(filters, before) } })
  return {
    items: (body.items ?? []) as ActivityItem[],
    next: body.next ?? null,
  }
}

export function ActivityView({ view, workspaceId, catalogKey, onOpenObject, onOpenProposal }: ActivityViewProps) {
  const queryClient = useQueryClient()
  const catalogs = useCatalogsQuery()
  const [filters, setFilters] = useState<ActivityFilters>(() => activityFiltersFromState(view.state))
  const [activeId, setActiveId] = useState<string | null>(null)
  const [goneNotice, setGoneNotice] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const saveTimer = useRef<number | null>(null)

  useEffect(() => {
    setFilters(activityFiltersFromState(view.state))
  }, [view.id])

  const listed = useInfiniteQuery({
    queryKey: ['activity', filters],
    queryFn: ({ pageParam }) => fetchActivity(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
  })

  const rows = useMemo(
    () => listed.data?.pages.flatMap((page) => page.items) ?? [],
    [listed.data],
  )

  const persist = useCallback((next: ActivityFilters) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      const nextState = { ...viewStateRecord(view.state), ...activityFiltersToState(next) }
      for (const key of ['kind', 'catalog', 'q', 'from', 'to'] as const) {
        if (!next[key]) delete nextState[key]
      }
      void saveViewChange({
        id: view.id,
        workspaceId,
        type: view.type,
        title: view.title,
        pane: view.pane ?? 'center',
        position: view.position ?? 0,
        baseState: viewStateRecord(view.state),
        nextState,
        updatedAt: view.updated_at,
        post: (body) => api.post('/v1/views', {
          body: {
            id: body.id,
            workspace_id: body.workspace_id,
            type: body.type,
            title: body.title,
            pane: body.pane,
            position: body.position,
            state: freeObject(body.state),
            ...(body.expected_updated_at !== undefined ? { expected_updated_at: body.expected_updated_at } : {}),
          },
        }),
        refetch: async () => {
          const surface = await api.get('/v1/workspaces/{id}', { params: { path: { id: workspaceId } } })
          const found = (surface.views ?? []).find((item) => String(item.id) === view.id)
          return {
            state: viewStateRecord(found?.state),
            updated_at: found?.updated_at ?? null,
          }
        },
        isConflict: (error) => error instanceof ApiError && error.status === 409,
      }).then(() => {
        void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] })
      }).catch(() => undefined)
    }, 250)
  }, [queryClient, view, workspaceId])

  const updateFilters = (patch: Partial<ActivityFilters>) => {
    setFilters((current) => {
      const next = { ...current, ...patch }
      persist(next)
      return next
    })
    setActiveId(null)
    setGoneNotice('')
  }

  const openRow = (item: ActivityItem) => {
    setActiveId(item.id)
    if (item.entity.gone) {
      setGoneNotice(copy.activityGone)
      return
    }
    setGoneNotice('')
    if (item.proposal_id) {
      onOpenProposal(item.proposal_id)
      return
    }
    if (activityRowOpensObject(item) && item.entity.id) {
      const rowCatalog = item.catalog.key || catalogKey
      if (rowCatalog && rowCatalog !== catalogKey) {
        const catalogId = (catalogs.data ?? []).find((row) => row.key === rowCatalog)?.id
        if (catalogId) {
          window.dispatchEvent(new CustomEvent('braian-set-catalog', {
            detail: { scope: 'workspace', catalogId },
          }))
        }
      }
      onOpenObject({ id: item.entity.id, deleted: item.entity.deleted })
    }
  }

  const moveActive = (delta: number) => {
    if (rows.length === 0) return
    const index = Math.max(0, rows.findIndex((row) => row.id === activeId))
    const next = rows[Math.min(rows.length - 1, Math.max(0, (activeId ? index : 0) + (activeId ? delta : 0)))]
    if (!next) return
    setActiveId(next.id)
    listRef.current?.querySelector(`[data-row-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  const onListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveActive(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveActive(-1)
    } else if (event.key === 'Enter') {
      const row = rows.find((item) => item.id === activeId) ?? rows[0]
      if (row) {
        event.preventDefault()
        openRow(row)
      }
    } else if (event.key === '/' && event.target === event.currentTarget) {
      event.preventDefault()
      searchRef.current?.focus()
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (!listRef.current?.closest('[data-testid="activity-view"]')) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const labels = actionLabels()
  const loading = listed.isPending
  const error = listed.isError ? writeErrorMessage(listed.error) : ''

  return (
    <div className="activity-view table-wrap" data-testid="activity-view">
      <div className="toolbar standard-table-bar activity-filters" data-testid="activity-filters">
        <label className="search-field">
          <input
            ref={searchRef}
            data-testid="activity-search"
            placeholder={copy.activitySearch}
            value={filters.q}
            onChange={(event) => updateFilters({ q: event.target.value })}
          />
        </label>
        <select
          data-testid="activity-kind"
          aria-label={copy.activityKind}
          value={filters.kind}
          onChange={(event) => updateFilters({ kind: event.target.value })}
        >
          <option value="">{copy.activityKindAll}</option>
          {ACTIVITY_KINDS.map((kind) => (
            <option key={kind} value={kind}>{kindLabel(kind)}</option>
          ))}
        </select>
        <select
          data-testid="activity-catalog"
          aria-label={copy.catalog}
          value={filters.catalog}
          onChange={(event) => updateFilters({ catalog: event.target.value })}
        >
          <option value="">{copy.activityCatalogAll}</option>
          {(catalogs.data ?? []).map((row) => (
            <option key={row.key} value={row.key ?? ''}>{row.name || row.key}</option>
          ))}
        </select>
        <label className="activity-date">
          <span>{copy.activityFrom}</span>
          <input
            type="date"
            data-testid="activity-from"
            value={filters.from}
            onChange={(event) => updateFilters({ from: event.target.value })}
          />
        </label>
        <label className="activity-date">
          <span>{copy.activityTo}</span>
          <input
            type="date"
            data-testid="activity-to"
            value={filters.to}
            onChange={(event) => updateFilters({ to: event.target.value })}
          />
        </label>
      </div>
      {goneNotice ? (
        <p className="inline-hint" role="status" data-testid="activity-gone">{goneNotice}</p>
      ) : null}
      {error ? (
        <StateNote tone="error" title={copy.activityLoadFailed} detail={error} testId="activity-error" />
      ) : null}
      <div
        ref={listRef}
        className="standard-grid activity-grid"
        data-testid="activity-list"
        tabIndex={0}
        onKeyDown={onListKeyDown}
      >
        <div className="standard-grid-head activity-grid-head">
          <span className="standard-grid-cell">{copy.activityWhen}</span>
          <span className="standard-grid-cell">{copy.activityAction}</span>
          <span className="standard-grid-cell">{copy.activityEntity}</span>
          <span className="standard-grid-cell">{copy.catalog}</span>
          <span className="standard-grid-cell">{copy.activityChange}</span>
          <span className="activity-chevron-head" aria-hidden="true" />
        </div>
        {loading ? (
          <div className="activity-skeleton" data-testid="activity-skeleton" aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="standard-grid-row activity-grid-row">
                <span className="standard-grid-cell"><i /></span>
                <span className="standard-grid-cell"><i /></span>
                <span className="standard-grid-cell"><i /></span>
                <span className="standard-grid-cell"><i /></span>
                <span className="standard-grid-cell"><i /></span>
                <span className="activity-chevron-head" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 && !error ? (
          <StateNote tone="empty" title={copy.activityEmpty} testId="activity-empty" />
        ) : (
          rows.map((item) => {
            const when = formatTimestamp(item.at)
            const action = activityActionLabel(item, labels)
            const entity = activityEntityLabel(item)
            const delta = activityChangeText(
              item,
              copy.activityDeltaTo,
              copy.activityUpdatedField,
              copy.activityMultipleFields,
              copy.activityChangeNone,
              uiLanguage,
            )
            return (
              <button
                key={item.id}
                type="button"
                className={`standard-grid-row activity-grid-row${activeId === item.id ? ' on' : ''}`}
                data-testid="activity-row"
                data-row-id={item.id}
                data-kind={item.kind}
                onClick={() => openRow(item)}
              >
                <span className="standard-grid-cell activity-when" data-testid="activity-when">{when}</span>
                <span className="standard-grid-cell">{action}</span>
                <span className="standard-grid-cell" data-testid="activity-item">
                  {entity}
                  {item.entity.key ? <span className="activity-key">{item.entity.key}</span> : null}
                  {item.entity.deleted ? <span className="activity-flag">{copy.activityDeletedFlag}</span> : null}
                  {item.proposal_status === 'discarded' ? <span className="activity-flag">{copy.activityDiscarded}</span> : null}
                </span>
                <span className="standard-grid-cell">{item.catalog.name}</span>
                <span className="standard-grid-cell truncate" data-testid="activity-change" title={delta}>{delta}</span>
                <ChevronRight className="activity-chevron" size={14} aria-hidden="true" />
              </button>
            )
          })
        )}
      </div>
      {listed.hasNextPage ? (
        <div className="activity-more">
          <Button
            type="button"
            data-testid="activity-load-more"
            disabled={listed.isFetchingNextPage}
            onClick={() => { void listed.fetchNextPage() }}
          >
            {copy.activityLoadMore}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
