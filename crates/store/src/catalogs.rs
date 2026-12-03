//! Catalogs. Each catalog has its own definition chain, object key space and
//! search collection, and (when `type_key` is set) one object type.
//!
//! A null `type_key` is a legacy catalog that still holds several types. New
//! catalogs set the type and receive a definition revision that contains that
//! type, taken from the model of the catalog the caller is already in.

use std::collections::HashSet;

use serde_json::Value;
use uuid::Uuid;

use crate::error::Error;
use crate::ids::{Actor, CatalogId};
use crate::session::Store;

/// Rows that name a catalog id without a foreign key keeping them alive.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CatalogUsage {
    pub objects: i64,
    pub values: i64,
    pub links: i64,
    /// Import sessions that have not finished yet. These block a delete.
    pub import_sessions: i64,
    /// Open proposals, minus the proposal being accepted. These block a delete.
    pub proposals: i64,
    pub workspaces: i64,
    pub model_drafts: i64,
    /// Accepted or discarded proposals. Deleted together with the catalog.
    pub closed_proposals: i64,
    /// Saved, cancelled or failed import sessions. Deleted with the catalog.
    pub finished_import_sessions: i64,
}

impl CatalogUsage {
    pub fn has_dependents(&self) -> bool {
        self.objects > 0
            || self.import_sessions > 0
            || self.proposals > 0
            || self.workspaces > 0
            || self.model_drafts > 0
    }

    /// Counts phrase used in the 422 body, singular where it reads better.
    pub fn detail(&self) -> String {
        format!(
            "{}, {}, {}, {}, {}",
            count(self.objects, "object", "objects"),
            count(self.import_sessions, "import session", "import sessions"),
            count(self.proposals, "proposal", "proposals"),
            count(self.workspaces, "workspace", "workspaces"),
            count(self.model_drafts, "model draft", "model drafts"),
        )
    }
}

fn count(value: i64, singular: &str, plural: &str) -> String {
    if value == 1 {
        format!("1 {singular}")
    } else {
        format!("{value} {plural}")
    }
}

const USAGE_SQL: &str = "SELECT
       (SELECT count(*)::bigint FROM objects
         WHERE catalog_id = $1 AND deleted_at IS NULL) AS objects,
       (SELECT coalesce(sum((SELECT count(*) FROM jsonb_object_keys(v.\"values\"))), 0)::bigint
         FROM object_values v
         JOIN objects o ON o.id = v.object_id
         WHERE v.is_latest AND o.catalog_id = $1 AND o.deleted_at IS NULL) AS \"values\",
       (SELECT count(*)::bigint FROM links l
         JOIN objects o ON o.id = l.object_id
         WHERE o.catalog_id = $1 AND o.deleted_at IS NULL) AS links,
       (SELECT count(*)::bigint FROM import_sessions
         WHERE catalog_id = $1 AND status NOT IN ('saved', 'cancelled', 'failed')) AS import_sessions,
       (SELECT count(*)::bigint FROM proposals
         WHERE catalog_id = $1 AND status = 'open'
           AND ($2::uuid IS NULL OR id <> $2)) AS proposals,
       (SELECT count(*)::bigint FROM workspaces
         WHERE catalog_id = $1 AND deleted_at IS NULL) AS workspaces,
       (SELECT count(*)::bigint FROM model_drafts WHERE catalog_id = $1) AS model_drafts,
       (SELECT count(*)::bigint FROM proposals
         WHERE catalog_id = $1 AND status <> 'open'
           AND ($2::uuid IS NULL OR id <> $2)) AS closed_proposals,
       (SELECT count(*)::bigint FROM import_sessions
         WHERE catalog_id = $1 AND status IN ('saved', 'cancelled', 'failed')) AS finished_import_sessions";

fn usage_from_row(row: &tokio_postgres::Row) -> CatalogUsage {
    CatalogUsage {
        objects: row.get("objects"),
        values: row.get("values"),
        links: row.get("links"),
        import_sessions: row.get("import_sessions"),
        proposals: row.get("proposals"),
        workspaces: row.get("workspaces"),
        model_drafts: row.get("model_drafts"),
        closed_proposals: row.get("closed_proposals"),
        finished_import_sessions: row.get("finished_import_sessions"),
    }
}

pub(crate) async fn usage_in(
    tx: &tokio_postgres::Transaction<'_>,
    id: Uuid,
    accepting: Option<Uuid>,
) -> Result<CatalogUsage, Error> {
    let row = tx.query_one(USAGE_SQL, &[&id, &accepting]).await?;
    Ok(usage_from_row(&row))
}

async fn usage_with(
    client: &impl deadpool_postgres::GenericClient,
    id: Uuid,
) -> Result<CatalogUsage, Error> {
    let accepting: Option<Uuid> = None;
    let row = client.query_one(USAGE_SQL, &[&id, &accepting]).await?;
    Ok(usage_from_row(&row))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogRecord {
    pub id: CatalogId,
    pub key: String,
    pub name: String,
    /// `None` is a legacy catalog. Object writes are not limited to one type.
    pub type_key: Option<String>,
    pub editable: bool,
}

impl CatalogRecord {
    pub fn to_json(&self) -> Value {
        serde_json::json!({
            "id": self.id.as_uuid(),
            "key": &self.key,
            "name": &self.name,
            "type_key": self.type_key,
            "editable": self.editable,
        })
    }
}

fn record_from_row(row: &tokio_postgres::Row) -> Result<CatalogRecord, Error> {
    Ok(CatalogRecord {
        id: CatalogId::from_uuid(row.get("id")),
        key: row.get("key"),
        name: row.get("name"),
        type_key: row.get("type_key"),
        editable: row.get("editable"),
    })
}

const CATALOG_COLUMNS: &str = "id, key, name, type_key, editable";

/// Definition set for a new catalog: the named type, the attributes and
/// structures it uses, and link types that start from it.
///
/// Link types are not a second primary type. They are included so a link
/// object can be stored in the from-catalog.
pub fn project_bound_type(
    source: &braian_model::DefinitionSet,
    type_key: &str,
) -> Result<braian_model::DefinitionSet, Error> {
    let bound = source
        .types
        .iter()
        .find(|ty| ty.key == type_key)
        .ok_or_else(|| Error::UnknownTypeKey(type_key.to_owned()))?;
    let mut type_ids = HashSet::new();
    type_ids.insert(bound.id);
    // Outbound links live here. Inbound links live in the other catalog, but
    // this catalog still has to know them so an object can offer that relation.
    for ty in &source.types {
        if ty.is_link()
            && ty.link.as_ref().is_some_and(|link| {
                link.from_types.contains(&bound.id) || link.to_types.contains(&bound.id)
            })
        {
            type_ids.insert(ty.id);
        }
    }
    let mut types: Vec<_> = source
        .types
        .iter()
        .filter(|ty| type_ids.contains(&ty.id))
        .cloned()
        .collect();
    // The target entity is not copied. Its key stays on the link type so a
    // later check does not need that type row in this catalog.
    for ty in &mut types {
        if let Some(link) = ty.link.as_mut() {
            braian_model::fill_link_type_keys(source, link);
        }
    }
    let mut attribute_ids = HashSet::new();
    let mut structure_ids = HashSet::new();
    let mut any_structure = false;
    for ty in &types {
        attribute_ids.insert(ty.key_attribute);
        attribute_ids.extend(ty.attributes.iter().copied());
        match &ty.structures {
            Some(ids) => structure_ids.extend(ids.iter().copied()),
            None => any_structure = true,
        }
    }
    let structures: Vec<_> = source
        .structures
        .iter()
        .filter(|structure| any_structure || structure_ids.contains(&structure.id))
        .cloned()
        .collect();
    for structure in &structures {
        for group in &structure.groups {
            attribute_ids.extend(group.attributes.iter().copied());
        }
        for class in &structure.classes {
            attribute_ids.extend(class.attributes.iter().copied());
        }
    }
    let attributes: Vec<_> = source
        .attributes
        .iter()
        .filter(|attribute| attribute_ids.contains(&attribute.id))
        .cloned()
        .collect();
    let mut list_keys = HashSet::new();
    let mut family_ids = HashSet::new();
    for attribute in &attributes {
        match &attribute.kind {
            braian_model::AttributeKind::ValueList {
                list: Some(key), ..
            } => {
                list_keys.insert(key.clone());
            }
            braian_model::AttributeKind::Number {
                unit_family: Some(id),
                ..
            }
            | braian_model::AttributeKind::Range {
                unit_family: Some(id),
                ..
            } => {
                family_ids.insert(*id);
            }
            _ => {}
        }
    }
    Ok(braian_model::DefinitionSet {
        model_revision: 1,
        languages: source.languages.clone(),
        unit_families: source
            .unit_families
            .iter()
            .filter(|family| family_ids.contains(&family.id))
            .cloned()
            .collect(),
        value_lists: source
            .value_lists
            .iter()
            .filter(|list| list_keys.contains(&list.key))
            .cloned()
            .collect(),
        attributes,
        types,
        structures,
    })
}

impl Store {
    /// Catalog stamped on this store, ignoring a request override.
    pub fn bound_catalog(&self) -> CatalogId {
        self.catalog
    }

    /// Request catalog when a handler has scoped one, otherwise this store's catalog.
    pub fn catalog_id(&self) -> CatalogId {
        crate::session::request_catalog().unwrap_or(self.catalog)
    }

    /// Runs `future` so every checkout on this task uses `catalog`.
    pub async fn scope_catalog<F>(catalog: CatalogId, future: F) -> F::Output
    where
        F: std::future::Future,
    {
        crate::session::scope_catalog(catalog, future).await
    }

    /// A clone whose catalog field matches the active request, for spawned tasks.
    pub fn scoped(&self) -> Self {
        self.with_catalog(self.catalog_id())
    }

    /// Same pool and definition cache, scoped to another catalog.
    ///
    /// Reads and writes use this catalog until the caller switches again.
    pub fn with_catalog(&self, catalog: CatalogId) -> Self {
        let mut store = self.clone();
        store.catalog = catalog;
        store
    }

    pub async fn catalogs(&self) -> Result<Vec<CatalogRecord>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                &format!(
                    "SELECT {CATALOG_COLUMNS} FROM catalogs
                     WHERE deleted_at IS NULL ORDER BY key"
                ),
                &[],
            )
            .await?;
        rows.iter().map(record_from_row).collect()
    }

    pub async fn catalog_by_key(&self, key: &str) -> Result<Option<CatalogRecord>, Error> {
        let client = self.checkout().await?;
        let row = client
            .query_opt(
                &format!(
                    "SELECT {CATALOG_COLUMNS} FROM catalogs
                     WHERE key = $1 AND deleted_at IS NULL"
                ),
                &[&key],
            )
            .await?;
        row.as_ref().map(record_from_row).transpose()
    }

    pub async fn catalog_by_id(&self, id: CatalogId) -> Result<Option<CatalogRecord>, Error> {
        let client = self.checkout().await?;
        let uuid = id.as_uuid();
        let row = client
            .query_opt(
                &format!(
                    "SELECT {CATALOG_COLUMNS} FROM catalogs
                     WHERE id = $1 AND deleted_at IS NULL"
                ),
                &[&uuid],
            )
            .await?;
        row.as_ref().map(record_from_row).transpose()
    }

    /// Live objects and the rows that would be left dangling by a catalog delete.
    pub async fn catalog_usage(&self, id: CatalogId) -> Result<CatalogUsage, Error> {
        let client = self.checkout().await?;
        usage_with(&client, id.as_uuid()).await
    }

    /// Catalog key for each object id. Missing ids are omitted.
    pub async fn object_catalog_keys(
        &self,
        ids: &[uuid::Uuid],
    ) -> Result<std::collections::HashMap<uuid::Uuid, (CatalogId, String)>, Error> {
        if ids.is_empty() {
            return Ok(std::collections::HashMap::new());
        }
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT o.id, c.id AS catalog_id, c.key
                 FROM objects o
                 JOIN catalogs c ON c.id = o.catalog_id
                 WHERE o.id = ANY($1)",
                &[&ids],
            )
            .await?;
        let mut found = std::collections::HashMap::with_capacity(rows.len());
        for row in rows {
            let id: uuid::Uuid = row.get("id");
            let catalog = CatalogId::from_uuid(row.get("catalog_id"));
            let key: String = row.get("key");
            found.insert(id, (catalog, key));
        }
        Ok(found)
    }

    pub async fn batch_catalog_keys(
        &self,
        ids: &[uuid::Uuid],
    ) -> Result<std::collections::HashMap<uuid::Uuid, (CatalogId, String)>, Error> {
        if ids.is_empty() {
            return Ok(std::collections::HashMap::new());
        }
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT b.id, c.id AS catalog_id, c.key
                 FROM batches b
                 JOIN catalogs c ON c.id = b.catalog_id
                 WHERE b.id = ANY($1)",
                &[&ids],
            )
            .await?;
        let mut found = std::collections::HashMap::with_capacity(rows.len());
        for row in rows {
            let id: uuid::Uuid = row.get("id");
            found.insert(
                id,
                (CatalogId::from_uuid(row.get("catalog_id")), row.get("key")),
            );
        }
        Ok(found)
    }

    pub async fn object_catalog(&self, id: uuid::Uuid) -> Result<Option<CatalogId>, Error> {
        let client = self.checkout().await?;
        let row = client
            .query_opt("SELECT catalog_id FROM objects WHERE id = $1", &[&id])
            .await?;
        Ok(row.map(|row| CatalogId::from_uuid(row.get(0))))
    }

    pub async fn require_catalog(&self, key: &str) -> Result<CatalogRecord, Error> {
        self.catalog_by_key(key)
            .await?
            .ok_or_else(|| Error::CatalogNotFound(key.to_owned()))
    }

    /// One-time rename of the installation catalog from `master` to `product`.
    ///
    /// The API rejects a key change. This update is the exception used by the
    /// demo split. A row that is already `product`, or that is not the
    /// installation id, is left alone. Returns whether this call renamed it.
    pub async fn rename_installation_catalog(&self) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let renamed = client
            .execute(
                "UPDATE catalogs
                 SET key = 'product',
                     name = CASE WHEN name = 'Master catalog' THEN 'Product' ELSE name END
                 WHERE id = $1 AND key = 'master' AND deleted_at IS NULL",
                &[&crate::ids::MASTER_CATALOG_ID.as_uuid()],
            )
            .await?;
        Ok(renamed > 0)
    }

    /// Sets `type_key` without going through the catalog-key lock.
    ///
    /// The demo split uses this after objects of other types have moved out.
    pub async fn set_catalog_type_key(&self, id: CatalogId, type_key: &str) -> Result<(), Error> {
        let client = self.checkout().await?;
        client
            .execute(
                "UPDATE catalogs SET type_key = $2 WHERE id = $1 AND deleted_at IS NULL",
                &[&id.as_uuid(), &type_key],
            )
            .await?;
        Ok(())
    }

    /// Moves objects of `type_ids` into `to`, with their change rows.
    ///
    /// Soft-deleted rows move too so type-bound catalogs stay consistent after
    /// a demo split. A proposal moves only when every object it names now lives
    /// in `to`.
    pub async fn move_objects(
        &self,
        from: CatalogId,
        to: CatalogId,
        type_ids: &[Uuid],
    ) -> Result<u64, Error> {
        if type_ids.is_empty() || from == to {
            return Ok(0);
        }
        let mut client = self.checkout().await?;
        let tx = client.transaction().await?;
        let from_id = from.as_uuid();
        let to_id = to.as_uuid();
        let moved: i64 = tx
            .query_one(
                "WITH moved AS (
                    UPDATE objects SET catalog_id = $2
                    WHERE catalog_id = $1 AND type_id = ANY($3::uuid[])
                    RETURNING id
                )
                SELECT count(*)::bigint FROM moved",
                &[&from_id, &to_id, &type_ids],
            )
            .await?
            .get(0);
        tx.execute(
            "UPDATE changes c SET catalog_id = o.catalog_id
             FROM objects o
             WHERE c.object_id = o.id
               AND o.catalog_id = $2
               AND c.catalog_id = $1
               AND o.type_id = ANY($3::uuid[])",
            &[&from_id, &to_id, &type_ids],
        )
        .await?;
        tx.execute(
            "UPDATE proposals p SET catalog_id = $2
             WHERE p.catalog_id = $1
               AND EXISTS (
                   SELECT 1 FROM proposal_rows r
                   WHERE r.proposal_id = p.id AND r.object_id IS NOT NULL
               )
               AND NOT EXISTS (
                   SELECT 1 FROM proposal_rows r
                   JOIN objects o ON o.id = r.object_id
                   WHERE r.proposal_id = p.id
                     AND r.object_id IS NOT NULL
                     AND o.catalog_id <> $2
               )",
            &[&from_id, &to_id],
        )
        .await?;
        tx.commit().await?;
        Ok(u64::try_from(moved).unwrap_or(0))
    }

    /// Soft-deletes a catalog and the objects that still belong to it.
    ///
    /// Workspaces that pointed here fall back to the installation catalog.
    /// Returns false when the catalog is already gone.
    pub async fn retire_catalog(&self, id: CatalogId) -> Result<bool, Error> {
        let mut client = self.checkout().await?;
        let tx = client.transaction().await?;
        let catalog = id.as_uuid();
        let live: i64 = tx
            .query_one(
                "SELECT count(*)::bigint FROM catalogs WHERE id = $1 AND deleted_at IS NULL",
                &[&catalog],
            )
            .await?
            .get(0);
        if live == 0 {
            tx.commit().await?;
            return Ok(false);
        }
        tx.execute(
            "UPDATE objects SET deleted_at = COALESCE(deleted_at, now()) WHERE catalog_id = $1",
            &[&catalog],
        )
        .await?;
        tx.execute(
            "DELETE FROM model_drafts WHERE catalog_id = $1",
            &[&catalog],
        )
        .await?;
        tx.execute(
            "UPDATE import_sessions SET status = 'cancelled'
             WHERE catalog_id = $1 AND status NOT IN ('saved', 'cancelled', 'failed')",
            &[&catalog],
        )
        .await?;
        tx.execute(
            "UPDATE workspaces SET catalog_id = $2 WHERE catalog_id = $1 AND deleted_at IS NULL",
            &[&catalog, &crate::ids::MASTER_CATALOG_ID.as_uuid()],
        )
        .await?;
        tx.execute(
            "UPDATE proposals SET status = 'discarded'
             WHERE catalog_id = $1 AND status = 'open'",
            &[&catalog],
        )
        .await?;
        tx.execute(
            "UPDATE catalogs SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL",
            &[&catalog],
        )
        .await?;
        tx.commit().await?;
        Ok(true)
    }

    /// Updates catalog, name, and layout when the workspace still exists.
    pub async fn touch_workspace(
        &self,
        id: Uuid,
        catalog: Option<CatalogId>,
        name: Option<&str>,
        layout: Option<&serde_json::Value>,
    ) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let live: i64 = client
            .query_one(
                "SELECT count(*)::bigint FROM workspaces WHERE id = $1 AND deleted_at IS NULL",
                &[&id],
            )
            .await?
            .get(0);
        if live == 0 {
            return Ok(false);
        }
        if let Some(catalog) = catalog {
            client
                .execute(
                    "UPDATE workspaces SET catalog_id = $2 WHERE id = $1",
                    &[&id, &catalog.as_uuid()],
                )
                .await?;
        }
        if let Some(name) = name {
            client
                .execute(
                    "UPDATE workspaces SET name = $2 WHERE id = $1",
                    &[&id, &name],
                )
                .await?;
        }
        if let Some(layout) = layout {
            client
                .execute(
                    "UPDATE workspaces SET layout = $2 WHERE id = $1",
                    &[&id, layout],
                )
                .await?;
        }
        Ok(true)
    }

    /// Creates a catalog of `type_key` and a definition revision for that type.
    ///
    /// The type is taken from the model of the catalog this store is already
    /// scoped to. The new catalog gets its own indexer cursor at sequence 0.
    pub async fn create_catalog(
        &self,
        actor: &Actor,
        id: CatalogId,
        key: &str,
        name: &str,
        type_key: &str,
        editable: bool,
    ) -> Result<CatalogRecord, Error> {
        let type_key = type_key.trim();
        if type_key.is_empty() {
            return Err(Error::Data("a catalog requires an object type".into()));
        }
        crate::ops::insert_catalog(self, actor, id, key, name, type_key, editable).await?;
        Ok(CatalogRecord {
            id,
            key: key.to_owned(),
            name: name.to_owned(),
            type_key: Some(type_key.to_owned()),
            editable,
        })
    }
}

pub(crate) fn map_catalog_unique(error: tokio_postgres::Error, key: &str) -> Error {
    if let Some(db) = error.as_db_error()
        && db.code().code() == "23505"
    {
        return Error::CatalogExists(key.to_owned());
    }
    Error::Db(error)
}
