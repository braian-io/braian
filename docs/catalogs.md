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
the bound type, and link types that point at it, are included so an object
can offer that relation. The other end is stored as a type key. They are
not a second primary type.

List, create, search, import and definition routes are
`/v1/catalogs/{key}/...`. `/v1/catalogs` with no further slash, and
`/v1/catalogs/{key}` with no further slash, are the catalog records. An
object route that names an id stays unscoped and uses the catalog stored on
that object. An unscoped data route returns `catalog_required`. It does not
pick a reserved catalog.

Search keeps one collection per catalog. The installation catalog (`master`,
and `product` after the demo split) keeps the unprefixed alias. Every other
catalog is indexed at `{alias}_{key}`.

The food demo stays one mixed installation catalog until someone asks for the
split. `braian split-demo-catalogs` renames that row to `product`, creates
Item and Supplier, moves articles, suppliers and their from-side link objects,
retires `sap`, `supplier-nordic` and `supplier-alpine`, and retargets
workspaces. `braian seed` does the same only when `BRAIAN_DEMO_CATALOG_SPLIT=on`.
API startup does not. `V53__demo_catalog_key.sql` is the same rename, and it
updates a row only when the session setting `braian.demo_catalog_split` is
`on` at migrate time. The command applies the rename itself, because a
migration that already ran does not run again.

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

## References across catalogs

A link is a reference. It does not merge catalogs and it does not copy the
peer. The link object is stored in the catalog of the source object (the
`from` side). The target object may live in another catalog. Several catalogs
may use the same type, so the peer is the object id on the link, together
with the catalog stored on that object. Nothing looks up "the" catalog for a
type.

A link type names each end by a stable type key (`from_type_keys` and
`to_type_keys` on the link spec). Those keys are the type's `key`, such as
`article`, not a type UUID and not a catalog. When a new catalog is projected
from the caller's model, a link type that starts from the bound type is
copied and the end keys are filled from the source model. The target entity
type itself is not copied into the from-catalog. Checks compare the peer's
type key, read from the definition set of the catalog that stores the peer,
with those end keys. They do not require the target type UUID to exist in
the from-catalog's `definition_revisions`.

Creating a link type may name a type key that is not in the current catalog.
The key is stored as the stable name. Same-catalog links keep working: an
older link spec that only has type ids still resolves those ids when the
entity types are in that catalog's definition set. Existing link rows are
not rewritten.

`GET /v1/objects/{id}` stays unscoped and returns `catalog`, the key of the
object's catalog. Link lists include `peer_catalog`. A peer view reads links
in the source view's catalog and searches the linked rows in its own catalog.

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
