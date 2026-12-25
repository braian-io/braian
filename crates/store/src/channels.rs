//! Publication channels and the last evaluated payload per object.
//!
//! Interactive object writes call [`Store::reevaluate_written_ops`] after
//! commit so the feed stays current without a separate worker. Bulk import
//! skips that hook. A later background evaluator can read `changes` by seq
//! and call [`Store::evaluate_channel`] for every channel in the catalog;
//! the upsert is idempotent. `POST /evaluate` already recomputes one channel
//! on the bulk lane.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use braian_model::{
    DefinitionSet, Memberships, Object, ObjectId, PathPart, TypeId, parse_path_text,
};
use braian_rules::{ChannelSpec, evaluate_channel, project_channel_payload};
use serde_json::{Map, Value, json};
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
        if kind == "dynamic" {
            return self.dynamic_assortment_member_ids(&assortment).await;
        }
        let query = assortment.get("query").cloned().unwrap_or(Value::Null);
        if manual_query_is_live(&query) {
            return self.manual_query_member_ids(&assortment, &query).await;
        }
        self.assortment_member_ids(channel.assortment_id).await
    }

    /// Live objects in a manual group or label selection.
    ///
    /// Seeded selections such as Cheese store `{ "group": ... }` and have no
    /// `assortment_members` rows. Publication matches the same group and label
    /// tokens the object table uses, reading Postgres so a missing index cannot
    /// widen the assortment.
    async fn manual_query_member_ids(
        &self,
        assortment: &Value,
        query: &Value,
    ) -> Result<Vec<Uuid>, Error> {
        let type_id = assortment
            .get("type_id")
            .and_then(Value::as_str)
            .and_then(|value| Uuid::parse_str(value).ok());
        let defs = self.defs().await?.set.clone();
        let wanted_group = query
            .get("group")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .and_then(|token| group_token_key(token, &defs));
        let wanted_labels = query_label_codes(query);
        if query
            .get("group")
            .and_then(Value::as_str)
            .is_some_and(|value| !value.trim().is_empty())
            && wanted_group.is_none()
        {
            return Ok(Vec::new());
        }
        if !wanted_labels.is_empty()
            && !defs
                .attributes
                .iter()
                .any(|attribute| attribute.key == "labels")
        {
            return Ok(Vec::new());
        }
        let scan = ExportScan {
            type_id,
            order: ExportOrder::KeyAsc,
            ..ExportScan::default()
        };
        let mut candidates = Vec::new();
        self.for_each_export_chunk(&scan, |chunk| {
            candidates.extend(chunk);
            async { Ok(()) }
        })
        .await?;
        let ids: Vec<Uuid> = candidates.iter().map(|object| object.id).collect();
        let groups = self.group_tokens_for(&ids, &defs).await?;
        let labels_id = defs
            .attributes
            .iter()
            .find(|attribute| attribute.key == "labels")
            .map(|attribute| attribute.id);
        let mut members = Vec::new();
        for object in candidates {
            if let Some(wanted) = wanted_group.as_deref() {
                let tokens = groups.get(&object.id).cloned().unwrap_or_default();
                if !tokens.contains(wanted) {
                    continue;
                }
            }
            if !wanted_labels.is_empty() {
                let raw = labels_id.and_then(|id| object.values.get(&id));
                if !wanted_labels.iter().all(|code| value_equals(raw, code)) {
                    continue;
                }
            }
            members.push(object.id);
        }
        Ok(members)
    }

    /// Live objects that match a dynamic selection's stored filter and `q`.
    ///
    /// Publication reads Postgres so a missing search index cannot widen the
    /// assortment to every object of the type. A clause this matcher cannot
    /// evaluate fails the channel evaluation instead of publishing extras.
    async fn dynamic_assortment_member_ids(&self, assortment: &Value) -> Result<Vec<Uuid>, Error> {
        let type_id = assortment
            .get("type_id")
            .and_then(Value::as_str)
            .and_then(|value| Uuid::parse_str(value).ok());
        let query = assortment.get("query").cloned().unwrap_or(Value::Null);
        let filter = query
            .get("filter")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_owned();
        let text = query
            .get("q")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_owned();
        if filter.is_empty() && text.is_empty() {
            // Same as GET /assortments/{id}/members: an empty dynamic query matches nothing.
            return Ok(Vec::new());
        }
        let defs = self.defs().await?.set.clone();
        let clauses = parse_filter_clauses(&filter)?;
        let scan = ExportScan {
            type_id,
            order: ExportOrder::KeyAsc,
            ..ExportScan::default()
        };
        let mut candidates = Vec::new();
        self.for_each_export_chunk(&scan, |chunk| {
            candidates.extend(chunk);
            async { Ok(()) }
        })
        .await?;
        let ids: Vec<Uuid> = candidates.iter().map(|object| object.id).collect();
        let groups = self.group_tokens_for(&ids, &defs).await?;
        let mut members = Vec::new();
        for object in candidates {
            let tokens = groups.get(&object.id).cloned().unwrap_or_default();
            if object_matches_dynamic(&defs, &object, &tokens, &clauses, &text)? {
                members.push(object.id);
            }
        }
        Ok(members)
    }

    async fn group_tokens_for(
        &self,
        ids: &[Uuid],
        defs: &DefinitionSet,
    ) -> Result<HashMap<Uuid, BTreeSet<String>>, Error> {
        let mut tokens = HashMap::new();
        if ids.is_empty() {
            return Ok(tokens);
        }
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT object_id, structure_id, group_id
                 FROM object_structures
                 WHERE object_id = ANY($1)",
                &[&ids],
            )
            .await?;
        for row in rows {
            let object_id: Uuid = row.get(0);
            let structure_id: Uuid = row.get(1);
            let group_id: Uuid = row.get(2);
            let Some(structure) = defs
                .structures
                .iter()
                .find(|item| item.id.as_uuid() == structure_id)
            else {
                continue;
            };
            let Some(group) = structure
                .groups
                .iter()
                .find(|item| item.id.as_uuid() == group_id)
            else {
                continue;
            };
            tokens
                .entry(object_id)
                .or_insert_with(BTreeSet::new)
                .insert(format!("{}:{}", structure.key, group.key));
        }
        Ok(tokens)
    }

    /// Recompute every channel that used this assortment. After a soft delete
    /// the assortment is gone, so evaluation marks remaining publications removed.
    pub async fn retire_assortment_channels(&self, assortment_id: Uuid) -> Result<(), Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT id FROM channels
                 WHERE assortment_id = $1 AND catalog_id = braian_catalog()",
                &[&assortment_id],
            )
            .await?;
        drop(client);
        for row in rows {
            let channel_id: Uuid = row.get(0);
            if self.channel(channel_id).await?.is_some() {
                self.evaluate_channel(channel_id).await?;
            } else {
                self.mark_channel_publications_removed(channel_id).await?;
            }
        }
        Ok(())
    }

    async fn mark_channel_publications_removed(&self, channel_id: Uuid) -> Result<(), Error> {
        let existing = self.publication_object_ids(channel_id).await?;
        for object_id in existing {
            self.mark_publication_removed(channel_id, object_id).await?;
        }
        Ok(())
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
        // Keep the last valid payload when a published object becomes incomplete,
        // but drop fields and languages the channel no longer exposes.
        let existing = client
            .query_opt(
                "SELECT payload FROM channel_publications
                 WHERE channel_id = $1 AND object_id = $2",
                &[&channel_id, &exported.id],
            )
            .await?;
        let trimmed = existing
            .and_then(|row| row.get::<_, Option<Value>>(0))
            .map(|payload| trim_feed_payload(&payload, defs, spec));
        client
            .execute(
                "INSERT INTO channel_publications (
                    channel_id, object_id, status, published_version, published_seq,
                    payload, missing, evaluated_at
                 ) VALUES ($1, $2, 'incomplete', NULL, NULL, $4, $3, now())
                 ON CONFLICT (channel_id, object_id) DO UPDATE SET
                    status = 'incomplete',
                    payload = COALESCE(EXCLUDED.payload, channel_publications.payload),
                    missing = EXCLUDED.missing,
                    evaluated_at = now()",
                &[&channel_id, &exported.id, &missing, &trimmed],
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

fn trim_feed_payload(payload: &Value, defs: &DefinitionSet, spec: &ChannelSpec) -> Value {
    let mut trimmed = payload.clone();
    let Some(values) = payload.get("values").and_then(Value::as_object) else {
        return trimmed;
    };
    let mut kept = Map::new();
    for field in &spec.fields {
        let Some(raw) = values.get(field) else {
            continue;
        };
        let projected = defs
            .attributes
            .iter()
            .find(|attribute| attribute.key == *field)
            .map(|attribute| {
                project_stored_value(attribute.language_dependent, raw, &spec.languages)
            })
            .unwrap_or_else(|| raw.clone());
        kept.insert(field.clone(), projected);
    }
    if let Some(object) = trimmed.as_object_mut() {
        object.insert("values".into(), Value::Object(kept));
    }
    trimmed
}

fn project_stored_value(language_dependent: bool, raw: &Value, languages: &[String]) -> Value {
    if !language_dependent {
        return raw.clone();
    }
    let Value::Object(map) = raw else {
        return raw.clone();
    };
    let mut projected = Map::new();
    for language in languages {
        if let Some(value) = map.get(language) {
            projected.insert(language.clone(), value.clone());
        }
    }
    Value::Object(projected)
}

#[derive(Debug, Clone)]
struct FilterClause {
    field: String,
    operator: String,
    value: String,
}

fn parse_filter_clauses(filter: &str) -> Result<Vec<FilterClause>, Error> {
    let mut clauses = Vec::new();
    if filter.trim().is_empty() {
        return Ok(clauses);
    }
    for part in filter.split("&&") {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let Some((field, operator, value)) = split_filter_clause(part) else {
            return Err(Error::Data(format!(
                "dynamic assortment filter cannot be evaluated: {part}"
            )));
        };
        clauses.push(FilterClause {
            field: field.to_owned(),
            operator: operator.to_owned(),
            value: value.to_owned(),
        });
    }
    Ok(clauses)
}

fn split_filter_clause(clause: &str) -> Option<(&str, &str, &str)> {
    const OPERATORS: &[&str] = &[":=", ":>=", ":<=", ":>", ":<", "!=", ":", "="];
    let mut found = None;
    for operator in OPERATORS {
        if let Some(index) = clause.find(operator) {
            let better = found.map(|(at, _)| index < at).unwrap_or(true);
            if better {
                found = Some((index, *operator));
            }
        }
    }
    let (index, operator) = found?;
    let field = clause[..index].trim();
    let value = clause[index + operator.len()..].trim();
    if field.is_empty() {
        return None;
    }
    Some((field, operator, value))
}

fn object_matches_dynamic(
    defs: &DefinitionSet,
    object: &crate::scan::ExportObject,
    groups: &BTreeSet<String>,
    clauses: &[FilterClause],
    text: &str,
) -> Result<bool, Error> {
    if !text.is_empty() && !object_matches_text(object, text) {
        return Ok(false);
    }
    for clause in clauses {
        if !clause_matches(defs, object, groups, clause)? {
            return Ok(false);
        }
    }
    Ok(true)
}

fn object_matches_text(object: &crate::scan::ExportObject, text: &str) -> bool {
    let needle = text.to_lowercase();
    if object.key.to_lowercase().contains(&needle) {
        return true;
    }
    object
        .values
        .values()
        .any(|value| value_contains_text(value, &needle))
}

fn value_contains_text(value: &Value, needle: &str) -> bool {
    match value {
        Value::String(text) => text.to_lowercase().contains(needle),
        Value::Array(items) => items.iter().any(|item| value_contains_text(item, needle)),
        Value::Object(map) => map.values().any(|item| value_contains_text(item, needle)),
        Value::Number(number) => number.to_string().contains(needle),
        Value::Bool(flag) => flag.to_string().contains(needle),
        Value::Null => false,
    }
}

fn clause_matches(
    defs: &DefinitionSet,
    object: &crate::scan::ExportObject,
    groups: &BTreeSet<String>,
    clause: &FilterClause,
) -> Result<bool, Error> {
    let field = clause.field.as_str();
    if field == "type_key" {
        let type_key = defs
            .types
            .iter()
            .find(|item| item.id.as_uuid() == object.type_id)
            .map(|item| item.key.as_str())
            .unwrap_or("");
        return Ok(compare_text(type_key, &clause.operator, &clause.value));
    }
    if field == "groups" {
        return Ok(compare_groups(groups, &clause.operator, &clause.value));
    }
    if field.contains('>') {
        return Err(Error::Data(format!(
            "dynamic assortment filter cannot be evaluated: {field}"
        )));
    }
    let path = parse_path_text(field, defs, None).map_err(|message| {
        Error::Data(format!(
            "dynamic assortment filter cannot be evaluated: {message}"
        ))
    })?;
    if path.via.is_some() || path.part != PathPart::Whole {
        return Err(Error::Data(format!(
            "dynamic assortment filter cannot be evaluated: {field}"
        )));
    }
    let raw = object.values.get(&path.attribute);
    Ok(compare_attribute(
        raw,
        path.language.as_deref(),
        &clause.operator,
        &clause.value,
    ))
}

fn manual_query_is_live(query: &Value) -> bool {
    let group = query
        .get("group")
        .and_then(Value::as_str)
        .is_some_and(|value| !value.trim().is_empty());
    group || !query_label_codes(query).is_empty()
}

fn query_label_codes(query: &Value) -> Vec<String> {
    match query.get("labels") {
        Some(Value::String(code)) if !code.is_empty() => vec![code.clone()],
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .filter(|code| !code.is_empty())
            .map(str::to_owned)
            .collect(),
        _ => Vec::new(),
    }
}

/// Map a stored group token (key, id, or `structure:group`) to `structure:key`.
fn group_token_key(token: &str, defs: &DefinitionSet) -> Option<String> {
    if let Some((structure_token, group_token)) = token.split_once(':') {
        if group_token == "unplaced" {
            return Some(token.to_owned());
        }
        let structure = defs.structures.iter().find(|item| {
            item.id.as_uuid().to_string() == structure_token || item.key == structure_token
        })?;
        let group = structure
            .groups
            .iter()
            .find(|item| item.id.as_uuid().to_string() == group_token || item.key == group_token)?;
        return Some(format!("{}:{}", structure.key, group.key));
    }
    for structure in &defs.structures {
        if let Some(group) = structure
            .groups
            .iter()
            .find(|item| item.id.as_uuid().to_string() == token || item.key == token)
        {
            return Some(format!("{}:{}", structure.key, group.key));
        }
    }
    None
}

fn compare_groups(groups: &BTreeSet<String>, operator: &str, expected: &str) -> bool {
    let wanted = filter_values(expected);
    match operator {
        "!=" => wanted.iter().all(|token| !groups.contains(token)),
        _ => wanted.iter().any(|token| groups.contains(token)),
    }
}

fn compare_attribute(
    raw: Option<&Value>,
    language: Option<&str>,
    operator: &str,
    expected: &str,
) -> bool {
    let Some(raw) = raw else {
        return operator == "!=";
    };
    if let Some(language) = language {
        let value = raw.get(language);
        return compare_value(value, operator, expected);
    }
    if let Value::Object(map) = raw
        && map.keys().any(|key| {
            key.len() <= 16 && key.chars().all(|ch| ch.is_ascii_alphabetic() || ch == '-')
        })
        && map.values().all(|value| !value.is_object())
    {
        return map
            .values()
            .any(|value| compare_value(Some(value), operator, expected));
    }
    compare_value(Some(raw), operator, expected)
}

fn compare_value(raw: Option<&Value>, operator: &str, expected: &str) -> bool {
    let wanted = filter_values(expected);
    match operator {
        "!=" => wanted
            .iter()
            .all(|item| !value_equals(raw, item) && !value_contains_token(raw, item)),
        ":" => wanted.iter().any(|item| value_contains_token(raw, item)),
        ":>" | ":>=" | ":<" | ":<=" => wanted
            .iter()
            .any(|item| compare_ordered(raw, operator, item)),
        _ => wanted.iter().any(|item| value_equals(raw, item)),
    }
}

fn compare_text(actual: &str, operator: &str, expected: &str) -> bool {
    compare_value(Some(&Value::String(actual.to_owned())), operator, expected)
}

fn filter_values(expected: &str) -> Vec<String> {
    let trimmed = expected.trim();
    if let Some(inner) = trimmed
        .strip_prefix('[')
        .and_then(|text| text.strip_suffix(']'))
    {
        return inner
            .split(',')
            .map(|item| unquote(item.trim()))
            .filter(|item| !item.is_empty())
            .collect();
    }
    vec![unquote(trimmed)]
}

fn unquote(value: &str) -> String {
    value
        .trim()
        .trim_matches('`')
        .trim_matches('"')
        .trim_matches('\'')
        .to_owned()
}

fn value_equals(raw: Option<&Value>, expected: &str) -> bool {
    let Some(raw) = raw else {
        return false;
    };
    match raw {
        Value::String(text) => text == expected,
        Value::Bool(flag) => flag.to_string() == expected,
        Value::Number(number) => number.to_string() == expected,
        Value::Array(items) => items.iter().any(|item| value_equals(Some(item), expected)),
        Value::Object(map) => map
            .get("code")
            .is_some_and(|code| value_equals(Some(code), expected)),
        Value::Null => expected.is_empty(),
    }
}

fn value_contains_token(raw: Option<&Value>, expected: &str) -> bool {
    let Some(raw) = raw else {
        return false;
    };
    value_contains_text(raw, &expected.to_lowercase())
}

fn compare_ordered(raw: Option<&Value>, operator: &str, expected: &str) -> bool {
    let Some(actual) = raw.and_then(value_number) else {
        return false;
    };
    let Ok(wanted) = expected.parse::<f64>() else {
        return false;
    };
    match operator {
        ":>" => actual > wanted,
        ":>=" => actual >= wanted,
        ":<" => actual < wanted,
        ":<=" => actual <= wanted,
        _ => false,
    }
}

fn value_number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.parse().ok(),
        Value::Object(map) => map.get("value").and_then(value_number),
        _ => None,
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn defs() -> DefinitionSet {
        serde_json::from_str(include_str!("../../../testdata/rules/definitions.json")).unwrap()
    }

    fn exported(sku: &str, type_id: Uuid) -> crate::scan::ExportObject {
        let defs = defs();
        let sku_id = defs
            .attributes
            .iter()
            .find(|attribute| attribute.key == "sku")
            .unwrap()
            .id;
        let mut values = BTreeMap::new();
        values.insert(sku_id, json!(sku));
        crate::scan::ExportObject {
            id: Uuid::nil(),
            key: sku.to_owned(),
            type_id,
            version: 1,
            created_at: String::new(),
            updated_at: String::new(),
            updated_by: String::new(),
            values,
            links: BTreeMap::new(),
            hops: BTreeMap::new(),
        }
    }

    #[test]
    fn dynamic_sku_filter_keeps_only_the_matching_object() {
        let defs = defs();
        let type_id = defs.types[0].id.as_uuid();
        let clauses = parse_filter_clauses("sku:=CH-IN").unwrap();
        let matched = exported("CH-IN", type_id);
        let other = exported("CH-OUT", type_id);
        assert!(object_matches_dynamic(&defs, &matched, &BTreeSet::new(), &clauses, "").unwrap());
        assert!(!object_matches_dynamic(&defs, &other, &BTreeSet::new(), &clauses, "").unwrap());
    }

    #[test]
    fn hop_filter_fails_instead_of_matching_every_object() {
        let defs = defs();
        let type_id = defs.types[0].id.as_uuid();
        let clauses = parse_filter_clauses("item>sku:=CH-IN").unwrap();
        let object = exported("CH-IN", type_id);
        let error =
            object_matches_dynamic(&defs, &object, &BTreeSet::new(), &clauses, "").unwrap_err();
        assert!(error.to_string().contains("cannot be evaluated"), "{error}");
    }

    #[test]
    fn trimmed_payload_drops_removed_fields_and_languages() {
        let defs = defs();
        let spec = ChannelSpec {
            languages: vec!["en-GB".into()],
            fields: vec!["sku".into()],
            rules: Vec::new(),
        };
        let payload = json!({
            "id": Uuid::nil(),
            "key": "CH-1",
            "type": "item",
            "values": {
                "sku": "CH-1",
                "name": { "sv": "Name", "en-GB": "Chair" }
            }
        });
        let trimmed = trim_feed_payload(&payload, &defs, &spec);
        assert_eq!(trimmed["values"]["sku"], "CH-1");
        assert!(trimmed["values"].get("name").is_none());
    }

    #[test]
    fn trimmed_payload_strips_languages_from_a_kept_field() {
        let defs = defs();
        let spec = ChannelSpec {
            languages: vec!["en-GB".into()],
            fields: vec!["sku".into(), "name".into()],
            rules: Vec::new(),
        };
        let payload = json!({
            "id": Uuid::nil(),
            "key": "CH-1",
            "type": "item",
            "values": {
                "sku": "CH-1",
                "name": { "sv": "Name", "en-GB": "Chair" }
            }
        });
        let trimmed = trim_feed_payload(&payload, &defs, &spec);
        assert_eq!(trimmed["values"]["name"]["en-GB"], "Chair");
        assert!(trimmed["values"]["name"].get("sv").is_none());
    }
}
