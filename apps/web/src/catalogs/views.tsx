import { CatalogsTable } from './catalogs-table'

export function CatalogsView() {
  return (
    <div className="catalog-admin" data-testid="catalogs-view">
      <CatalogsTable />
    </div>
  )
}
