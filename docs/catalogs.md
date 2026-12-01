# Catalogs

One master catalog and any number of source catalogs share Postgres. They do
not share a definition chain, an object key or a search collection.

The master catalog uses the reserved id
`018f1000-0000-7000-8000-000000000001` and the key `master`. Existing `/v1`
routes read and write that catalog. A source catalog is
`/v1/catalogs/{key}/...`. The same path with no further slash is the catalog
record, not a rewrite. An object route that names an id uses the catalog stored
on that object.

Search keeps the current alias for the master. A source catalog is indexed at
`{alias}_{key}`, so a test alias such as `braian_e2e` becomes `braian_e2e_sap`.

Merge profiles, matching, survivorship, per-attribute ownership and merge runs
are not part of the core. Several catalogs stay. `changes.origin` and the
`braian_stamp_origin` trigger stay as history. Nothing in the core writes
`braian.origin` now.

The header `x-import-snapshot: true` marks an import session as a snapshot.
On save, keys of that type that are missing from the file are soft-deleted in
the same catalog. The default is a delta.

`POST /v1/catalogs` stages a catalog on the caller's model draft (or files a
proposal when the caller is not a person). The catalog row is written when
that draft is saved or the proposal is approved. A catalog key is set on
create. Changing it later, including the master key, is rejected with
`catalog_key_locked`.

A catalog with `editable = false` rejects a person's edit with `catalog_locked`.
An import, whose actor source is `import`, is allowed through.

`POST /v1/catalogs/{key}/infer` files a proposal of attributes that are not
already in the catalog. `POST /v1/catalogs/{key}/cleanup` files a proposal
that soft-deletes every object in a source catalog. It does not write until
the proposal is approved. `catalog.cleanup` rejects an agent with
`human_required`.

## Demo

Seed creates `sap` (SAP ERP), `supplier-nordic` and `supplier-alpine`, copies
the master definitions into each, and loads `crates/server/demo/sap.json`,
`supplier-nordic.json` and `supplier-alpine.json`. Values stay in the catalog
the file belongs to. The Sources workspace opens Catalogs and the SAP table.
