import { useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { catalogSelection, subscribeCatalogSelection } from '../catalog-selection'
import { inCatalog } from '../catalog-scope'
import { useCatalogsQuery } from '../catalog-list'
import { formatCount } from '../format'
import { copy } from '../i18n'
import { StateNote } from '../states'

export function CatalogDetail() {
  const pick = useSyncExternalStore(subscribeCatalogSelection, catalogSelection, catalogSelection)
  const catalogs = useCatalogsQuery()
  const row = (catalogs.data ?? []).find((item) => item.key === pick?.key)
  const key = row?.key ?? ''
  const count = useQuery({
    queryKey: ['catalog-object-count', key],
    queryFn: () =>
      inCatalog(key, () =>
        api.get('/v1/search', { params: { query: { q: '*', per_page: 0 } } })),
    enabled: Boolean(key),
    staleTime: 30_000,
  })
  if (!row?.key) {
    return (
      <aside className="catalog-detail" data-testid="catalog-detail">
        <StateNote tone="empty" title={copy.catalogDetailPick} />
      </aside>
    )
  }
  const total = Number(count.data?.found ?? 0)
  return (
    <aside className="catalog-detail" data-testid="catalog-detail">
      <dl className="catalog-detail-list">
        <div>
          <dt>{copy.catalogName}</dt>
          <dd>{row.name || row.key}</dd>
        </div>
        <div>
          <dt>{copy.catalogKey}</dt>
          <dd><code>{row.key}</code></dd>
        </div>
        <div>
          <dt>{copy.catalogType}</dt>
          <dd>{row.type_key || '—'}</dd>
        </div>
        <div>
          <dt>{copy.catalogEditable}</dt>
          <dd>{row.editable === false ? copy.no : copy.yes}</dd>
        </div>
        <div>
          <dt>{copy.catalogObjectCount}</dt>
          <dd data-testid="catalog-detail-count" aria-busy={count.isPending || undefined}>
            {count.isPending ? '\u00a0' : count.isError ? '—' : formatCount(total)}
          </dd>
        </div>
      </dl>
    </aside>
  )
}