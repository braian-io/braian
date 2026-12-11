import { CatalogDetail } from './catalog-detail'
import { CatalogsTable } from './catalogs-table'

export function CatalogsView() {
  return (
    <div className="catalog-admin catalog-admin-layout" data-testid="catalogs-view">
      <CatalogsTable />
      <CatalogDetail />
    </div>
  )
}
