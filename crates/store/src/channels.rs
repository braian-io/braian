//! Publication channels and the last evaluated payload per object.
//!
//! Interactive object writes call [`Store::reevaluate_written_ops`] after
//! commit so the feed stays current without a separate worker. Bulk import
//! skips that hook. A later background evaluator can read `changes` by seq
//! and call [`Store::evaluate_channel`] for every channel in the catalog;
//! the upsert is idempotent. `POST /evaluate` already recomputes one channel
//! on the bulk lane.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use braian_model::{DefinitionSet, Memberships, Object, ObjectId, TypeId};
use braian_rules::{ChannelSpec, evaluate_channel, project_channel_payload};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::error::Error;
use crate::scan::{ExportOrder, ExportScan};
use crate::session::Store;
use crate::types::ObjectOp;

/// One channel row, catalog-scoped.
#[derive(Debug, Clone)]
pub struct ChannelRecord {
    pub id: Uuid,
    pub catalog_id: Uuid,
    pub key: String,
    pub name: String,
    pub assortment_id: Uuid,
    pub languages: Vec<String>,
    pub fields: Value,
    pub rules: Value,
    pub mode: String,
}

impl ChannelRecord {
    pub fn spec(&self) -> Result<ChannelSpec, Error> {
        let fields: Vec<String> = serde_json::from_value(self.fields.clone())
            .map_err(|error| Error::Data(format!("channel fields: {error}")))?;
        let rules = serde_json::from_value(self.rules.clone())
            .map_err(|error| Error::Data(format!("channel rules: {error}")))?;
        Ok(ChannelSpec {
            languages: self.languages.clone(),
            fields,
            rules,
        })
    }

    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "catalog_id": self.catalog_id,
            "key": self.key,
            "name": self.name,
            "assortment_id": self.assortment_id,
            "languages": self.languages,
            "fields": self.fields,
            "rules": self.rules,
            "mode": self.mode,
        })
    }
}

/// Fields accepted when creating or replacing a channel.
#[derive(Debug, Clone)]
pub struct ChannelWrite {
    pub id: Uuid,
    pub key: String,
    pub name: String,
    pub assortment_id: Uuid,
    pub languages: Vec<String>,
    pub fields: Value,
    pub rules: Value,
    pub mode: String,
}

#[derive(Debug, Clone)]
pub struct ChannelStatusCounts {
    pub published: i64,
    pub incomplete: i64,
    pub removed: i64,
    pub total: i64,
}

#[derive(Debug, Clone)]
pub struct ChannelStatusRow {
    pub object_id: Uuid,
    pub key: String,
    pub status: String,
    pub stale: bool,
    pub missing: Value,
    pub published_seq: Option<i64>,
    pub published_version: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct ChannelFeedRow {
    pub object_id: Uuid,
    pub key: String,
    pub status: String,
    pub stale: bool,
    pub missing: i64,
    pub published_seq: i64,
    pub payload: Value,
}

#[derive(Debug, Clone)]
pub struct ObjectChannelStatus {
    pub channel_id: Uuid,
    pub key: String,
    pub name: String,
    pub status: String,
    pub stale: bool,
    pub missing: Value,
    pub published_seq: Option<i64>,
}

impl Store {
    pub async fn list_channels(&self) -> Result<Vec<ChannelRecord>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT id, catalog_id, key, name, assortment_id, languages, fields, rules, mode
                 FROM channels
                 WHERE catalog_id = braian_catalog()
                 ORDER BY name, key",
                &[],
            )
            .await?;
        Ok(rows.iter().map(channel_from_row).collect())
    }

    pub async fn channel(&self, id: Uuid) -> Result<Option<ChannelRecord>, Error> {
        let client = self.checkout().await?;
        let row = client
            .query_opt(
                "SELECT id, catalog_id, key, name, assortment_id, languages, fields, rules, mode
                 FROM channels
                 WHERE id = $1 AND catalog_id = braian_catalog()",
                &[&id],
            )
            .await?;
        Ok(row.as_ref().map(channel_from_row))
    }

    pub async fn channel_by_key(&self, key: &str) -> Result<Option<ChannelRecord>, Error> {
        let client = self.checkout().await?;
        let row = client
            .query_opt(
                "SELECT id, catalog_id, key, name, assortment_id, languages, fields, rules, mode
                 FROM channels
                 WHERE key = $1 AND catalog_id = braian_catalog()",
                &[&key],
            )
            .await?;
        Ok(row.as_ref().map(channel_from_row))
    }

    pub async fn save_channel(&self, write: &ChannelWrite) -> Result<ChannelRecord, Error> {
        self.require_assortment_in_catalog(write.assortment_id)
            .await?;
        if write.mode != "auto" && write.mode != "manual" {
            return Err(Error::Data("mode must be auto or manual".into()));
        }
        if write.key.trim().is_empty() || write.name.trim().is_empty() {
            return Err(Error::Data("channel key and name are required".into()));
        }
        let client = self.checkout().await?;
        let duplicate = client
            .query_opt(
                "SELECT id FROM channels
                 WHERE catalog_id = braian_catalog() AND key = $1 AND id <> $2",
                &[&write.key, &write.id],
            )
            .await?;
        if duplicate.is_some() {
            return Err(Error::Data(format!(
                "channel key {} already exists",
                write.key
            )));
        }
        client
            .execute(
                "INSERT INTO channels (
                    id, catalog_id, key, name, assortment_id, languages, fields, rules, mode
                 ) VALUES ($1, braian_catalog(), $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (id) DO UPDATE SET
                    key = EXCLUDED.key,
                    name = EXCLUDED.name,
                    assortment_id = EXCLUDED.assortment_id,
                    languages = EXCLUDED.languages,
                    fields = EXCLUDED.fields,
                    rules = EXCLUDED.rules,
                    mode = EXCLUDED.mode,
                    updated_at = now()
                 WHERE channels.catalog_id = braian_catalog()",
                &[
                    &write.id,
                    &write.key,
                    &write.name,
                    &write.assortment_id,
                    &write.languages,
                    &write.fields,
                    &write.rules,
                    &write.mode,
                ],
            )
            .await?;
        drop(client);
        self.channel(write.id)
            .await?
            .ok_or_else(|| Error::UnknownEntity("channel not found".into()))
    }

    pub async fn delete_channel(&self, id: Uuid) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let deleted = client
            .execute(
                "DELETE FROM channels WHERE id = $1 AND catalog_id = braian_catalog()",
                &[&id],
            )
            .await?;
        Ok(deleted > 0)
    }

    /// Recompute every live member of the channel assortment.
    ///
    /// Objects that left the assortment, or that are gone, become `removed`.
    /// A previously published object that is now incomplete keeps its last
    /// valid payload so the feed does not drop the SKU.
    pub async fn evaluate_channel(&self, channel_id: Uuid) -> Result<ChannelStatusCounts, Error> {
        let Some(channel) = self.channel(channel_id).await? else {
            return Err(Error::UnknownEntity("channel not found".into()));
        };
        let members = self.channel_member_ids(&channel).await?;
        let member_set: BTreeSet<Uuid> = members.iter().copied().collect();
        let existing = self.publication_object_ids(channel_id).await?;
        for object_id in existing {
            if !member_set.contains(&object_id) {
                self.mark_publication_removed(channel_id, object_id).await?;
            }
        }
        if !members.is_empty() {
            self.evaluate_members(&channel, &members).await?;
        }
        self.channel_status_counts(channel_id).await
    }

    /// Best-effort recompute after a committed object write.
    ///
    /// Interactive saves, deletes, links and accepted proposal rows call this.
    /// Bulk import skips it so a million-row load does not evaluate every
    /// channel; `POST /v1/channels/{id}/evaluate` and a later `changes`-seq
    /// worker recover that lag. The upsert is idempotent.
    pub async fn reevaluate_written_ops(&self, ops: &[ObjectOp]) {
        if self.lane() == crate::session::DbLane::Bulk {
            return;
        }
        let ids = object_ids_from_ops(ops);
        self.reevaluate_written_ids(&ids).await;
    }

    /// Best-effort recompute after objects enter or leave a selection.
    pub async fn reevaluate_written_ids(&self, object_ids: &[Uuid]) {
        if object_ids.is_empty() {
            return;
        }
        match self.list_channels().await {
            Ok(channels) if channels.is_empty() => return,
            Ok(_) => {}
            Err(error) => {
                tracing::warn!(%error, "channel list after write failed");
                return;
            }
        }
        for object_id in object_ids {
            if let Err(error) = self.reevaluate_object_channels(*object_id).await {
                tracing::warn!(%object_id, %error, "channel reevaluation after object write failed");
            }
        }
    }

    /// Recompute one object against every channel in this catalog.
    pub async fn reevaluate_object_channels(&self, object_id: Uuid) -> Result<(), Error> {
        let channels = self.list_channels().await?;
        for channel in channels {
            self.evaluate_channel_object(&channel, object_id).await?;
        }
        Ok(())
    }

    /// Recompute objects after a selection membership change.
    pub async fn reevaluate_assortment_channels(
        &self,
        assortment_id: Uuid,
        object_ids: &[Uuid],
    ) -> Result<(), Error> {
        let channels = self.list_channels().await?;
        for channel in channels {
            if channel.assortment_id != assortment_id {
                continue;
            }
            for object_id in object_ids {
                self.evaluate_channel_object(&channel, *object_id).await?;
            }
        }
        Ok(())
    }

    pub async fn channel_status_counts(
        &self,
        channel_id: Uuid,
    ) -> Result<ChannelStatusCounts, Error> {
        let client = self.checkout().await?;
        let row = client
            .query_one(
                "SELECT
                    count(*) FILTER (WHERE status = 'published')::bigint,
                    count(*) FILTER (WHERE status = 'incomplete')::bigint,
                    count(*) FILTER (WHERE status = 'removed')::bigint,
                    count(*)::bigint
                 FROM channel_publications
                 WHERE channel_id = $1",
                &[&channel_id],
            )
            .await?;
        Ok(ChannelStatusCounts {
            published: row.get(0),
            incomplete: row.get(1),
            removed: row.get(2),
            total: row.get(3),
        })
    }

    pub async fn channel_status_page(
        &self,
        channel_id: Uuid,
        cursor: Option<Uuid>,
        limit: i64,
    ) -> Result<Vec<ChannelStatusRow>, Error> {
        let limit = limit.clamp(1, 200);
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT p.object_id, COALESCE(o.key, ''), p.status, p.missing,
                        p.published_seq, p.published_version
                 FROM channel_publications p
                 JOIN objects o ON o.id = p.object_id
                 WHERE p.channel_id = $1
                   AND ($2::uuid IS NULL OR p.object_id > $2)
                 ORDER BY p.object_id
                 LIMIT $3",
                &[&channel_id, &cursor, &limit],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|row| {
                let status: String = row.get(2);
                ChannelStatusRow {
                    object_id: row.get(0),
                    key: row.get(1),
                    stale: status == "incomplete",
                    status,
                    missing: row.get(3),
                    published_seq: row.get(4),
                    published_version: row.get(5),
                }
            })
            .collect())
    }

    pub async fn list_object_channels(
        &self,
        object_id: Uuid,
    ) -> Result<Vec<ObjectChannelStatus>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT c.id, c.key, c.name,
                        COALESCE(p.status, 'incomplete'),
                        COALESCE(p.missing, '[]'::jsonb),
                        p.published_seq
                 FROM channels c
                 LEFT JOIN channel_publications p
                   ON p.channel_id = c.id AND p.object_id = $1
                 WHERE c.catalog_id = braian_catalog()
                 ORDER BY c.name, c.key",
                &[&object_id],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|row| {
                let status: String = row.get(3);
                ObjectChannelStatus {
                    channel_id: row.get(0),
                    key: row.get(1),
                    name: row.get(2),
                    stale: status == "incomplete",
                    status,
                    missing: row.get(4),
                    published_seq: row.get(5),
                }
            })
            .collect())
    }

    /// Objects with a last valid payload that have not been removed.
    ///
    /// Incomplete objects that never published are absent. Incomplete objects
    /// that were published stay, with `stale = true`.
    pub async fn channel_feed(
        &self,
        channel_id: Uuid,
        since_seq: i64,
        cursor_seq: Option<i64>,
        cursor_id: Option<Uuid>,
        limit: i64,
    ) -> Result<Vec<ChannelFeedRow>, Error> {
        let limit = limit.clamp(1, 200);
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT p.object_id, COALESCE(o.key, ''), p.status, p.missing,
                        COALESCE(p.published_seq, 0), p.payload
                 FROM channel_publications p
                 JOIN objects o ON o.id = p.object_id
                 WHERE p.channel_id = $1
                   AND p.payload IS NOT NULL
                   AND p.status <> 'removed'
                   AND COALESCE(p.published_seq, 0) > $2
                   AND (
                        $3::bigint IS NULL
                        OR (COALESCE(p.published_seq, 0), p.object_id) > ($3, $4)
                   )
                 ORDER BY p.published_seq, p.object_id
                 LIMIT $5",
                &[&channel_id, &since_seq, &cursor_seq, &cursor_id, &limit],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|row| {
                let status: String = row.get(2);
                let missing: Value = row.get(3);
                ChannelFeedRow {
                    object_id: row.get(0),
                    key: row.get(1),
                    stale: status == "incomplete",
                    missing: missing
                        .as_array()
                        .map(|items| items.len() as i64)
                        .unwrap_or(0),
                    status,
                    published_seq: row.get(4),
                    payload: row.get(5),
                }
            })
            .collect())
    }

    async fn require_assortment_in_catalog(&self, assortment_id: Uuid) -> Result<(), Error> {
        let Some(assortment) = self.assortment(assortment_id).await? else {
            return Err(Error::UnknownEntity("assortment not found".into()));
        };
        let type_id = assortment
            .get("type_id")
            .and_then(Value::as_str)
            .and_then(|value| Uuid::parse_str(value).ok())
            .ok_or_else(|| Error::Data("assortment is missing a type".into()))?;
        let defs = self.defs().await?;
        if !defs
            .set
            .types
            .iter()
            .any(|item| item.id.as_uuid() == type_id)
        {
            return Err(Error::Data(
                "assortment belongs to a type that is not in this catalog".into(),
            ));
        }
        Ok(())
    }

    async fn channel_member_ids(&self, channel: &ChannelRecord) -> Result<Vec<Uuid>, Error> {
        let Some(assortment) = self.assortment(channel.assortment_id).await? else {
            return Ok(Vec::new());
        };
        let kind = assortment
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or("manual");
        if kind != "dynamic" {
            return self.assortment_member_ids(channel.assortment_id).await;
        }
        // Dynamic membership is a search filter in the UI. Publication still
        // needs a Postgres snapshot, so this scan takes live objects of the
        // selection type in this catalog. `POST /evaluate` uses the same set.
        let type_id = assortment
            .get("type_id")
            .and_then(Value::as_str)
            .and_then(|value| Uuid::parse_str(value).ok());
        let scan = ExportScan {
            type_id,
            order: ExportOrder::KeyAsc,
            ..ExportScan::default()
        };
        let mut ids = Vec::new();
        self.for_each_export_chunk(&scan, |chunk| {
            ids.extend(chunk.into_iter().map(|object| object.id));
            async { Ok(()) }
        })
        .await?;
        Ok(ids)
    }

    async fn publication_object_ids(&self, channel_id: Uuid) -> Result<Vec<Uuid>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT object_id FROM channel_publications WHERE channel_id = $1",
                &[&channel_id],
            )
            .await?;
        Ok(rows.iter().map(|row| row.get(0)).collect())
    }

    async fn evaluate_members(
        &self,
        channel: &ChannelRecord,
        members: &[Uuid],
    ) -> Result<(), Error> {
        let spec = channel.spec()?;
        let defs = self.defs().await?.set.clone();
        let scan = ExportScan {
            ids: Some(members.to_vec()),
            order: ExportOrder::Selection,
            ..ExportScan::default()
        };
        let type_keys = link_type_keys(&defs);
        self.for_each_export_chunk(&scan, |chunk| {
            let spec = spec.clone();
            let defs = defs.clone();
            let type_keys = type_keys.clone();
            let channel_id = channel.id;
            async move {
                for exported in chunk {
                    let counts = link_counts_from_export(&exported.links, &type_keys);
                    self.upsert_publication(channel_id, &defs, &spec, &exported, &counts)
                        .await?;
                }
                Ok(())
            }
        })
        .await?;
        Ok(())
    }

    async fn evaluate_channel_object(
        &self,
        channel: &ChannelRecord,
        object_id: Uuid,
    ) -> Result<(), Error> {
        let live = {
            let client = self.checkout().await?;
            client
                .query_opt(
                    "SELECT deleted_at IS NULL FROM objects
                     WHERE id = $1 AND catalog_id = braian_catalog()",
                    &[&object_id],
                )
                .await?
                .map(|row| row.get::<_, bool>(0))
                .unwrap_or(false)
        };
        if !live {
            self.mark_publication_removed(channel.id, object_id).await?;
            return Ok(());
        }
        let members = self.channel_member_ids(channel).await?;
        if !members.contains(&object_id) {
            // Only a row that already exists can leave the feed. An object that
            // was never in this assortment stays absent from status.
            self.mark_publication_removed(channel.id, object_id).await?;
            return Ok(());
        }
        self.evaluate_members(channel, &[object_id]).await
    }

    async fn upsert_publication(
        &self,
        channel_id: Uuid,
        defs: &DefinitionSet,
        spec: &ChannelSpec,
        exported: &crate::scan::ExportObject,
        link_counts: &BTreeMap<String, u32>,
    ) -> Result<(), Error> {
        let object = Object {
            id: ObjectId::from_uuid(exported.id),
            type_id: TypeId::from_uuid(exported.type_id),
            model_revision: 0,
            groups: Memberships::new(),
            values: exported.values.clone(),
        };
        let readiness = evaluate_channel(defs, spec, &object, link_counts);
        let missing = serde_json::to_value(&readiness.missing)
            .map_err(|error| Error::Data(error.to_string()))?;
        let seq = self.latest_seq(object.id).await?;
        let client = self.checkout().await?;
        if readiness.ready {
            let payload = project_channel_payload(defs, spec, &object, &exported.key);
            client
                .execute(
                    "INSERT INTO channel_publications (
                        channel_id, object_id, status, published_version, published_seq,
                        payload, missing, evaluated_at
                     ) VALUES ($1, $2, 'published', $3, $4, $5, $6, now())
                     ON CONFLICT (channel_id, object_id) DO UPDATE SET
                        status = 'published',
                        published_version = EXCLUDED.published_version,
                        published_seq = EXCLUDED.published_seq,
                        payload = EXCLUDED.payload,
                        missing = EXCLUDED.missing,
                        evaluated_at = now()",
                    &[
                        &channel_id,
                        &exported.id,
                        &exported.version,
                        &seq,
                        &payload,
                        &missing,
                    ],
                )
                .await?;
            return Ok(());
        }
        // Keep the last valid payload when a published object becomes incomplete.
        client
            .execute(
                "INSERT INTO channel_publications (
                    channel_id, object_id, status, published_version, published_seq,
                    payload, missing, evaluated_at
                 ) VALUES ($1, $2, 'incomplete', NULL, NULL, NULL, $3, now())
                 ON CONFLICT (channel_id, object_id) DO UPDATE SET
                    status = 'incomplete',
                    missing = EXCLUDED.missing,
                    evaluated_at = now()",
                &[&channel_id, &exported.id, &missing],
            )
            .await?;
        Ok(())
    }

    async fn mark_publication_removed(
        &self,
        channel_id: Uuid,
        object_id: Uuid,
    ) -> Result<(), Error> {
        let seq = self
            .latest_seq(ObjectId::from_uuid(object_id))
            .await
            .unwrap_or(0);
        let client = self.checkout().await?;
        client
            .execute(
                "UPDATE channel_publications SET
                    status = 'removed',
                    published_seq = $3,
                    payload = NULL,
                    missing = '[]'::jsonb,
                    evaluated_at = now()
                 WHERE channel_id = $1 AND object_id = $2",
                &[&channel_id, &object_id, &seq],
            )
            .await?;
        Ok(())
    }
}

fn object_ids_from_ops(ops: &[ObjectOp]) -> Vec<Uuid> {
    let mut ids = Vec::new();
    for op in ops {
        match op {
            ObjectOp::Create(object) => ids.push(object.id.as_uuid()),
            ObjectOp::Update { id, .. } | ObjectOp::Delete { id, .. } => {
                ids.push(id.as_uuid());
            }
            ObjectOp::CreateLink {
                object,
                from_id,
                to_id,
            } => {
                ids.push(object.id.as_uuid());
                ids.push(from_id.as_uuid());
                ids.push(to_id.as_uuid());
            }
            ObjectOp::UpdateLink {
                id, from_id, to_id, ..
            } => {
                ids.push(id.as_uuid());
                if let Some(from_id) = from_id {
                    ids.push(from_id.as_uuid());
                }
                if let Some(to_id) = to_id {
                    ids.push(to_id.as_uuid());
                }
            }
        }
    }
    ids.sort_unstable();
    ids.dedup();
    ids
}

fn channel_from_row(row: &tokio_postgres::Row) -> ChannelRecord {
    ChannelRecord {
        id: row.get("id"),
        catalog_id: row.get("catalog_id"),
        key: row.get("key"),
        name: row.get("name"),
        assortment_id: row.get("assortment_id"),
        languages: row.get("languages"),
        fields: row.get("fields"),
        rules: row.get("rules"),
        mode: row.get("mode"),
    }
}

fn link_type_keys(defs: &DefinitionSet) -> HashMap<Uuid, String> {
    defs.types
        .iter()
        .filter(|item| item.is_link())
        .map(|item| (item.id.as_uuid(), item.key.clone()))
        .collect()
}

fn link_counts_from_export(
    links: &BTreeMap<String, Vec<String>>,
    type_keys: &HashMap<Uuid, String>,
) -> BTreeMap<String, u32> {
    let mut counts = BTreeMap::new();
    for (slot, peers) in links {
        let Some((type_id, _)) = slot.split_once(':') else {
            continue;
        };
        let Ok(type_id) = Uuid::parse_str(type_id) else {
            continue;
        };
        let Some(key) = type_keys.get(&type_id) else {
            continue;
        };
        *counts.entry(key.clone()).or_insert(0) += u32::try_from(peers.len()).unwrap_or(u32::MAX);
    }
    counts
}
