# Catalogs

A catalog stores objects of one type. The type is a type key such as
`product`, `article` or `supplier`. Several catalogs may use the same type.
Nothing in the core treats Product, Item or Supplier as special: a supplier
catalog is a catalog whose type is `supplier`. Which catalogs exist is
configuration and demo data. There is no default catalog.

`type_key` may be null on a catalog that already existed when the column was
added. That includes the installation row
`018f1000-0000-7000-8000-000000000001` (key `master`), which still holds more
than one type. A null type is not enforced. New catalogs require a type. A
new catalog receives a definition revision for that type, taken from the
model of the catalog the caller is already in. Link types that start from
the bound type are included so a link object can be stored here. They are
not a second primary type.

List, create, search, import and definition routes are
`/v1/catalogs/{key}/...`. `/v1/catalogs` with no further slash, and
`/v1/catalogs/{key}` with no further slash, are the catalog records. An
object route that names an id stays unscoped and uses the catalog stored on
that object. An unscoped data route returns `catalog_required`. It does not
pick a reserved catalog.

Search keeps one collection per catalog. A catalog other than the one whose
key is `master` is indexed at `{alias}_{key}`.

Merge profiles, matching, survivorship, per-attribute ownership and merge runs
are not part of the core. Several catalogs stay. `changes.origin` and the
`braian_stamp_origin` trigger stay as history. Nothing in the core writes
`braian.origin` now.

The header `x-import-snapshot: true` marks an import session as a snapshot.
On save, keys of that type that are missing from the file are soft-deleted in
the same catalog. The default is a delta.

`POST /v1/catalogs` stages a catalog on the caller's model draft (or files a
proposal when the caller is not a person). The body includes `type_key`. The
catalog row is written when that draft is saved or the proposal is approved.
A catalog key is set on create. Changing it later is rejected with
`catalog_key_locked`. A catalog is not undeletable because of its id. Delete
still fails with `catalog_in_use` while objects, workspaces or other rows
depend on it.

Writing an object whose type is not the catalog's type returns `catalog_type`.
A link object is accepted in the from-catalog.

A catalog with `editable = false` rejects a person's edit with `catalog_locked`.
An import, whose actor source is `import`, is allowed through.

`POST /v1/catalogs/{key}/infer` files a proposal of attributes that are not
already in the catalog. Nothing is added until the proposal is approved.

## Demo

Seed creates `sap` (SAP ERP), `supplier-nordic` and `supplier-alpine`, each
bound to `product` because the demo files are products, copies the full model
into each so existing screens keep every type, and loads
`crates/server/demo/sap.json`, `supplier-nordic.json` and
`supplier-alpine.json`. Values stay in the catalog the file belongs to. The
Sources workspace opens Catalogs and the SAP table. Splitting the mixed
installation catalog is a later change.
