//! The signed-in person's writes and proposal decisions.
//!
//! Reads `changes` and closed `proposals`. Other people's rows stay out.
//! Catalog scope is the live catalogs the caller can already list.

use chrono::{DateTime, Utc};
use serde_json::Value;
use uuid::Uuid;

use crate::error::Error;
use crate::session::Store;

/// Default page when the caller omits `limit`.
pub const ACTIVITY_LIMIT_DEFAULT: i64 = 50;
/// Hard cap so a large history cannot pull an unbounded page.
pub const ACTIVITY_LIMIT_MAX: i64 = 200;

/// One page of the caller's activity.
#[derive(Debug, Clone)]
pub struct ActivityQuery {
    pub principal: Uuid,
    pub catalog_key: Option<String>,
    pub kinds: Vec<String>,
    pub q: Option<String>,
    pub from: Option<DateTime<Utc>>,
    pub to: Option<DateTime<Utc>>,
    pub before: Option<ActivityCursor>,
    pub limit: i64,
}

/// Position after the last row of the previous page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActivityCursor {
    pub at: DateTime<Utc>,
    pub sort_id: String,
}

/// One activity row built from a stored change or a closed proposal.
#[derive(Debug, Clone)]
pub struct ActivityEntry {
    pub id: String,
    pub at: DateTime<Utc>,
    pub sort_id: String,
    pub kind: String,
    pub op: String,
    pub actor: Uuid,
    pub actor_handle: Option<String>,
    pub on_behalf_of: Option<Uuid>,
    pub behalf_handle: Option<String>,
    pub catalog_id: Uuid,
    pub catalog_key: String,
    pub catalog_name: String,
    pub object_id: Option<Uuid>,
    pub object_key: Option<String>,
    pub object_name: Option<String>,
    pub object_deleted: bool,
    pub object_gone: bool,
    pub is_link: bool,
    pub proposal_id: Option<Uuid>,
    pub proposal_title: Option<String>,
    pub proposal_status: Option<String>,
    pub diff: Option<Value>,
}

/// A page plus the cursor for the next older page.
#[derive(Debug, Clone)]
pub struct ActivityPage {
    pub items: Vec<ActivityEntry>,
    pub next: Option<ActivityCursor>,
}

impl ActivityCursor {
    /// `at` and `sort_id` joined by `|`. The timestamp is RFC 3339.
    pub fn encode(&self) -> String {
        format!("{}|{}", self.at.to_rfc3339(), self.sort_id)
    }

    pub fn parse(raw: &str) -> Option<Self> {
        let (at, sort_id) = raw.split_once('|')?;
        if sort_id.is_empty() {
            return None;
        }
        let at = DateTime::parse_from_rfc3339(at).ok()?.with_timezone(&Utc);
        Some(Self {
            at,
            sort_id: sort_id.to_owned(),
        })
    }
}

pub fn clamp_limit(limit: Option<i64>) -> i64 {
    limit
        .unwrap_or(ACTIVITY_LIMIT_DEFAULT)
        .clamp(1, ACTIVITY_LIMIT_MAX)
}

fn kind_allowed(kinds: &[String], kind: &str) -> bool {
    kinds.is_empty() || kinds.iter().any(|item| item == kind)
}

impl Store {
    /// Writes and proposal decisions for `principal`, newest first.
    pub async fn list_activity(&self, query: &ActivityQuery) -> Result<ActivityPage, Error> {
        let client = self.checkout().await?;
        let limit = clamp_limit(Some(query.limit));
        let fetch = limit + 1;
        let kinds = query.kinds.clone();
        let q = query
            .q
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| format!("%{value}%"));
        let catalog = query
            .catalog_key
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_owned);
        let before_at = query.before.as_ref().map(|cursor| cursor.at);
        let before_id = query.before.as_ref().map(|cursor| cursor.sort_id.clone());

        let want_changes = kinds.is_empty()
            || kinds.iter().any(|kind| {
                matches!(
                    kind.as_str(),
                    "edit" | "link" | "create" | "delete" | "restore" | "model"
                )
            });
        let want_proposals = kind_allowed(&kinds, "proposal");

        let mut entries = Vec::new();
        if want_changes {
            let rows = client
                .query(
                    r#"SELECT c.seq, c.at, c.op, c.object_id, c.diff, c.actor, c.on_behalf_of,
                            c.catalog_id, cat.key AS catalog_key, cat.name AS catalog_name,
                            o.key AS object_key, o.deleted_at,
                            (o.id IS NULL AND c.object_id IS NOT NULL) AS object_gone,
                            EXISTS (SELECT 1 FROM links l WHERE l.object_id = c.object_id) AS is_link,
                            pa.handle AS actor_handle, pb.handle AS behalf_handle,
                            (
                              SELECT COALESCE(
                                NULLIF(v.values #>> '{name,en}', ''),
                                NULLIF(v.values #>> '{name,sv}', ''),
                                NULLIF(v.values #>> '{name,de}', ''),
                                NULLIF(v.values #>> '{name}', ''),
                                NULLIF(v.values #>> '{number}', ''),
                                ''
                              )
                              FROM object_values v
                              WHERE v.object_id = c.object_id AND v.is_latest
                              LIMIT 1
                            ) AS object_name
                     FROM changes c
                     JOIN catalogs cat ON cat.id = c.catalog_id
                     LEFT JOIN objects o ON o.id = c.object_id
                     LEFT JOIN principals pa ON pa.id = c.actor
                     LEFT JOIN principals pb ON pb.id = c.on_behalf_of
                     WHERE (c.actor = $1 OR c.on_behalf_of = $1)
                       AND ($2::text IS NULL OR cat.key = $2)
                       AND ($3::timestamptz IS NULL OR c.at >= $3)
                       AND ($4::timestamptz IS NULL OR c.at <= $4)
                       AND (
                         $5::timestamptz IS NULL
                         OR (c.at, ('c' || lpad(c.seq::text, 20, '0'))) < ($5, $6)
                       )
                       AND (
                         $7::text IS NULL
                         OR o.key ILIKE $7
                         OR cat.key ILIKE $7
                         OR cat.name ILIKE $7
                         OR EXISTS (
                           SELECT 1 FROM object_values v
                           WHERE v.object_id = c.object_id AND v.is_latest
                             AND (
                               v.values #>> '{name,en}' ILIKE $7
                               OR v.values #>> '{name,sv}' ILIKE $7
                               OR v.values #>> '{name,de}' ILIKE $7
                               OR v.values #>> '{name}' ILIKE $7
                               OR v.values #>> '{number}' ILIKE $7
                             )
                         )
                       )
                       AND (
                         cardinality($9::text[]) = 0
                         OR (
                           ('model' = ANY($9) AND c.op = 'definitions')
                           OR (
                             'link' = ANY($9)
                             AND c.op <> 'definitions'
                             AND (
                               EXISTS (SELECT 1 FROM links l WHERE l.object_id = c.object_id)
                               OR COALESCE(c.diff @> '{"link_removed": true}'::jsonb, false)
                             )
                           )
                           OR (
                             'delete' = ANY($9)
                             AND c.op = 'delete'
                             AND NOT EXISTS (SELECT 1 FROM links l WHERE l.object_id = c.object_id)
                             AND NOT COALESCE(c.diff @> '{"link_removed": true}'::jsonb, false)
                           )
                           OR (
                             'restore' = ANY($9)
                             AND c.op <> 'definitions'
                             AND COALESCE(c.diff @> '{"undeleted": true}'::jsonb, false)
                             AND NOT EXISTS (SELECT 1 FROM links l WHERE l.object_id = c.object_id)
                           )
                           OR (
                             'create' = ANY($9)
                             AND c.op = 'create'
                             AND NOT EXISTS (SELECT 1 FROM links l WHERE l.object_id = c.object_id)
                           )
                           OR (
                             'edit' = ANY($9)
                             AND c.op = 'update'
                             AND NOT COALESCE(c.diff @> '{"undeleted": true}'::jsonb, false)
                             AND NOT EXISTS (SELECT 1 FROM links l WHERE l.object_id = c.object_id)
                           )
                         )
                       )
                     ORDER BY c.at DESC, c.seq DESC
                     LIMIT $8"#,
                    &[
                        &query.principal,
                        &catalog,
                        &query.from,
                        &query.to,
                        &before_at,
                        &before_id,
                        &q,
                        &fetch,
                        &kinds,
                    ],
                )
                .await?;
            for row in rows {
                let seq: i64 = row.get("seq");
                let op: String = row.get("op");
                let is_link: bool = row.get("is_link");
                let diff: Option<Value> = row.get("diff");
                let kind = change_kind(&op, is_link, diff.as_ref());
                let object_name: Option<String> = row.get("object_name");
                let object_key: Option<String> = row.get("object_key");
                let deleted_at: Option<DateTime<Utc>> = row.get("deleted_at");
                entries.push(ActivityEntry {
                    id: format!("change:{seq}"),
                    at: row.get("at"),
                    sort_id: format!("c{seq:020}"),
                    kind,
                    op,
                    actor: row.get("actor"),
                    actor_handle: row.get("actor_handle"),
                    on_behalf_of: row.get("on_behalf_of"),
                    behalf_handle: row.get("behalf_handle"),
                    catalog_id: row.get("catalog_id"),
                    catalog_key: row.get("catalog_key"),
                    catalog_name: row.get("catalog_name"),
                    object_id: row.get("object_id"),
                    object_key: object_key.filter(|value| !value.is_empty()),
                    object_name: object_name.filter(|value| !value.is_empty()),
                    object_deleted: deleted_at.is_some(),
                    object_gone: row.get("object_gone"),
                    is_link,
                    proposal_id: None,
                    proposal_title: None,
                    proposal_status: None,
                    diff,
                });
            }
        }

        if want_proposals {
            let rows = client
                .query(
                    "SELECT p.id, p.resolved_at, p.status, p.title, p.catalog_id,
                            cat.key AS catalog_key, cat.name AS catalog_name,
                            p.resolved_by, pa.handle AS actor_handle
                     FROM proposals p
                     JOIN catalogs cat ON cat.id = p.catalog_id
                     LEFT JOIN principals pa ON pa.id = p.resolved_by
                     WHERE p.resolved_by = $1
                       AND p.status IN ('accepted', 'discarded')
                       AND p.resolved_at IS NOT NULL
                       AND ($2::text IS NULL OR cat.key = $2)
                       AND ($3::timestamptz IS NULL OR p.resolved_at >= $3)
                       AND ($4::timestamptz IS NULL OR p.resolved_at <= $4)
                       AND (
                         $5::timestamptz IS NULL
                         OR (p.resolved_at, ('p' || p.id::text)) < ($5, $6)
                       )
                       AND (
                         $7::text IS NULL
                         OR p.title ILIKE $7
                         OR cat.key ILIKE $7
                         OR cat.name ILIKE $7
                       )
                     ORDER BY p.resolved_at DESC, p.id DESC
                     LIMIT $8",
                    &[
                        &query.principal,
                        &catalog,
                        &query.from,
                        &query.to,
                        &before_at,
                        &before_id,
                        &q,
                        &fetch,
                    ],
                )
                .await?;
            for row in rows {
                let id: Uuid = row.get("id");
                let status: String = row.get("status");
                entries.push(ActivityEntry {
                    id: format!("proposal:{id}"),
                    at: row.get("resolved_at"),
                    sort_id: format!("p{id}"),
                    kind: "proposal".into(),
                    op: status.clone(),
                    actor: row.get("resolved_by"),
                    actor_handle: row.get("actor_handle"),
                    on_behalf_of: None,
                    behalf_handle: None,
                    catalog_id: row.get("catalog_id"),
                    catalog_key: row.get("catalog_key"),
                    catalog_name: row.get("catalog_name"),
                    object_id: None,
                    object_key: None,
                    object_name: None,
                    object_deleted: false,
                    object_gone: false,
                    is_link: false,
                    proposal_id: Some(id),
                    proposal_title: Some(row.get("title")),
                    proposal_status: Some(status),
                    diff: None,
                });
            }
        }

        entries.sort_by(|left, right| {
            right
                .at
                .cmp(&left.at)
                .then_with(|| right.sort_id.cmp(&left.sort_id))
        });
        let next = if entries.len() as i64 > limit {
            entries.truncate(limit as usize);
            entries.last().map(|entry| ActivityCursor {
                at: entry.at,
                sort_id: entry.sort_id.clone(),
            })
        } else {
            None
        };
        self.expand_activity_diffs(&**client, &mut entries).await?;
        Ok(ActivityPage {
            items: entries,
            next,
        })
    }

    async fn expand_activity_diffs(
        &self,
        client: &impl tokio_postgres::GenericClient,
        entries: &mut [ActivityEntry],
    ) -> Result<(), Error> {
        let mut history: Vec<crate::product::HistoryEntry> = entries
            .iter()
            .filter(|entry| entry.id.starts_with("change:"))
            .map(|entry| crate::product::HistoryEntry {
                seq: entry
                    .id
                    .strip_prefix("change:")
                    .and_then(|value| value.parse().ok())
                    .unwrap_or(0),
                at: entry.at,
                batch_id: Uuid::nil(),
                object_id: entry.object_id,
                version: None,
                op: entry.op.clone(),
                source: String::new(),
                kind: String::new(),
                actor: entry.actor,
                on_behalf_of: entry.on_behalf_of,
                actor_handle: entry.actor_handle.clone(),
                behalf_handle: entry.behalf_handle.clone(),
                diff: entry.diff.clone(),
            })
            .collect();
        self.expand_history_diffs(client, &mut history).await?;
        let mut expanded = history.into_iter();
        for entry in entries.iter_mut() {
            if !entry.id.starts_with("change:") {
                continue;
            }
            if let Some(row) = expanded.next() {
                entry.diff = row.diff;
            }
        }
        Ok(())
    }
}

fn change_kind(op: &str, is_link: bool, diff: Option<&Value>) -> String {
    if op == "definitions" {
        return "model".into();
    }
    if is_link || diff.is_some_and(|value| value.get("link_removed").is_some()) {
        return "link".into();
    }
    if op == "delete" {
        return "delete".into();
    }
    if diff.is_some_and(|value| value.get("undeleted").and_then(Value::as_bool) == Some(true)) {
        return "restore".into();
    }
    if op == "create" {
        return "create".into();
    }
    "edit".into()
}

/// Field deltas taken only from stored before/after values.
pub fn activity_delta(diff: Option<&Value>) -> Vec<(String, String, String)> {
    let Some(Value::Object(map)) = diff else {
        return Vec::new();
    };
    let mut lines = Vec::new();
    for (key, change) in map {
        if key == "$groups" {
            let Some(groups) = change.as_object() else {
                continue;
            };
            for (structure, entry) in groups {
                let Some(pair) = entry.as_object() else {
                    continue;
                };
                let before = value_text(pair.get("before"));
                let after = value_text(pair.get("after"));
                if before == after {
                    continue;
                }
                lines.push((format!("$groups:{structure}"), before, after));
            }
            continue;
        }
        if key.starts_with('$') || key == "undeleted" || key == "link_removed" {
            continue;
        }
        let Some(pair) = change.as_object() else {
            continue;
        };
        let before = value_text(pair.get("before"));
        let after = value_text(pair.get("after"));
        if before == after {
            continue;
        }
        lines.push((key.clone(), before, after));
    }
    lines
}

fn value_text(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(number)) => number.to_string(),
        Some(Value::Bool(flag)) => flag.to_string(),
        Some(other) => other.to_string(),
    }
}
