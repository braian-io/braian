//! Agent sessions live in Postgres. A closed tab does not delete the run.

use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::error::Error;
use crate::session::Store;

#[derive(Debug, Clone)]
pub struct AgentRunRow {
    pub id: Uuid,
    pub user_id: Option<Uuid>,
    pub principal_id: Uuid,
    pub workspace_id: Option<Uuid>,
    pub view_id: Option<Uuid>,
    pub title: String,
    pub status: String,
    pub mode: String,
    pub session_kind: String,
    pub hidden: bool,
    pub tab_open: bool,
    pub context: Value,
    pub session: Value,
    pub error: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
    pub proposal_count: i32,
    /// Latest question the agent asked, when the run is waiting.
    pub question: Option<String>,
    /// First user message; used for agent search when the short title differs.
    pub first_message: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AgentMessageRow {
    pub id: Uuid,
    pub kind: String,
    pub body: Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct AgentProposalLink {
    pub id: Uuid,
    pub title: String,
    pub status: String,
    pub stale: bool,
    pub stale_reason: Option<String>,
    pub object_id: Option<Uuid>,
    pub object_key: Option<String>,
    pub patch: Value,
    pub resolved_at: Option<DateTime<Utc>>,
    pub reverted_at: Option<DateTime<Utc>>,
}

/// Default page size for [`Store::list_agent_runs`].
pub const AGENT_RUN_LIST_LIMIT: i64 = 50;
/// Hard cap so a caller cannot ask for an unbounded list.
pub const AGENT_RUN_LIST_LIMIT_MAX: i64 = 200;

const AGENT_RUN_SELECT: &str = "SELECT agent_runs.id, agent_runs.user_id, agent_runs.principal_id,
                        agent_runs.workspace_id, agent_runs.view_id, agent_runs.title, agent_runs.status,
                        agent_runs.mode, agent_runs.session_kind, agent_runs.hidden, agent_runs.tab_open,
                        agent_runs.context, agent_runs.error, agent_runs.created_at, agent_runs.updated_at,
                        agent_runs.finished_at,
                        COALESCE(proposal_count.n, 0),
                        latest_question.text,
                        first_user.text,
                        agent_runs.session
                 FROM agent_runs
                 LEFT JOIN LATERAL (
                    SELECT COUNT(*)::int AS n FROM proposals p WHERE p.agent_run_id = agent_runs.id
                 ) proposal_count ON true
                 LEFT JOIN LATERAL (
                    SELECT m.body->>'text' AS text FROM agent_messages m
                    WHERE m.run_id = agent_runs.id AND m.kind = 'question'
                    ORDER BY m.created_at DESC LIMIT 1
                 ) latest_question ON true
                 LEFT JOIN LATERAL (
                    SELECT m.body->>'text' AS text FROM agent_messages m
                    WHERE m.run_id = agent_runs.id AND m.kind = 'user'
                    ORDER BY m.position ASC LIMIT 1
                 ) first_user ON true";

/// Proposals marked stale by a later object edit, and the agent runs that own them.
pub struct StaleMark {
    pub proposal_ids: Vec<Uuid>,
    pub run_ids: Vec<Uuid>,
}

/// What a person wrote, so a pending agent proposal can say which field changed.
pub struct StaleEdit {
    pub who: String,
    pub at: DateTime<Utc>,
    pub fields: Vec<(String, String)>,
}

#[derive(Debug, Clone)]
pub struct NewAgentRun {
    pub id: Uuid,
    pub user_id: Option<Uuid>,
    pub principal_id: Uuid,
    pub workspace_id: Option<Uuid>,
    pub title: String,
    pub context: Value,
}

/// Optional fields for a later UI (background mode, hidden sessions, own vs user).
pub struct AgentRunUpdate<'a> {
    pub tab_open: Option<bool>,
    pub view_id: Option<Uuid>,
    pub set_view: bool,
    pub mode: Option<&'a str>,
    pub hidden: Option<bool>,
    pub session_kind: Option<&'a str>,
}

impl Store {
    pub async fn set_agent_session_title(&self, id: Uuid, title: &str) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let changed = client
            .execute(
                "UPDATE agent_runs SET title = $2, session_title_ready = true, updated_at = now()
                 WHERE id = $1 AND NOT session_title_ready",
                &[&id, &title],
            )
            .await?;
        Ok(changed > 0)
    }

    pub async fn insert_agent_run(&self, run: &NewAgentRun) -> Result<(), Error> {
        let client = self.checkout().await?;
        client
            .execute(
                "INSERT INTO agent_runs
                    (id, user_id, principal_id, workspace_id, title, status, context)
                 VALUES ($1, $2, $3, $4, $5, 'working', $6)",
                &[
                    &run.id,
                    &run.user_id,
                    &run.principal_id,
                    &run.workspace_id,
                    &run.title,
                    &run.context,
                ],
            )
            .await?;
        Ok(())
    }

    /// Empty compose pane: waiting for the first message, no model task yet.
    pub async fn insert_agent_run_compose(&self, run: &NewAgentRun) -> Result<(), Error> {
        let client = self.checkout().await?;
        client
            .execute(
                "INSERT INTO agent_runs
                    (id, user_id, principal_id, workspace_id, title, status, context,
                     hidden, session_kind, finished_at)
                 VALUES ($1, $2, $3, $4, $5, 'waiting', $6, false, 'own', NULL)",
                &[
                    &run.id,
                    &run.user_id,
                    &run.principal_id,
                    &run.workspace_id,
                    &run.title,
                    &run.context,
                ],
            )
            .await?;
        Ok(())
    }

    pub async fn agent_run_for(
        &self,
        id: Uuid,
        principal_id: Uuid,
        user_id: Option<Uuid>,
    ) -> Result<Option<AgentRunRow>, Error> {
        let client = self.checkout().await?;
        let sql = format!(
            "{AGENT_RUN_SELECT}
                 WHERE agent_runs.id = $1
                   AND (agent_runs.principal_id = $2 OR ($3::uuid IS NOT NULL AND agent_runs.user_id = $3))"
        );
        let row = client
            .query_opt(&sql, &[&id, &principal_id, &user_id])
            .await?;
        Ok(row.as_ref().map(read_run))
    }

    pub async fn list_agent_runs(
        &self,
        principal_id: Uuid,
        user_id: Option<Uuid>,
        limit: i64,
        before: Option<DateTime<Utc>>,
    ) -> Result<Vec<AgentRunRow>, Error> {
        let client = self.checkout().await?;
        let limit = limit.clamp(1, AGENT_RUN_LIST_LIMIT_MAX);
        let sql = format!(
            "{AGENT_RUN_SELECT}
                 WHERE (agent_runs.principal_id = $1 OR ($2::uuid IS NOT NULL AND agent_runs.user_id = $2))
                   AND ($3::timestamptz IS NULL OR agent_runs.created_at < $3)
                 ORDER BY agent_runs.created_at DESC
                 LIMIT $4"
        );
        let rows = client
            .query(&sql, &[&principal_id, &user_id, &before, &limit])
            .await?;
        Ok(rows.iter().map(read_run).collect())
    }

    pub async fn agent_messages(&self, run_id: Uuid) -> Result<Vec<AgentMessageRow>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT id, kind, body, created_at
                 FROM agent_messages WHERE run_id = $1 ORDER BY position",
                &[&run_id],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|row| AgentMessageRow {
                id: row.get(0),
                kind: row.get(1),
                body: row.get(2),
                created_at: row.get(3),
            })
            .collect())
    }

    pub async fn agent_run_proposals(&self, run_id: Uuid) -> Result<Vec<AgentProposalLink>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                "SELECT p.id, p.title, p.status, p.stale, p.stale_reason, p.resolved_at, p.reverted_at,
                        first_row.object_id,
                        COALESCE(first_row.object_key, o.key),
                        first_row.patch
                 FROM proposals p
                 LEFT JOIN LATERAL (
                    SELECT r.object_id, r.object_key, r.patch
                    FROM proposal_rows r
                    WHERE r.proposal_id = p.id
                    ORDER BY r.position
                    LIMIT 1
                 ) first_row ON true
                 LEFT JOIN objects o ON o.id = first_row.object_id
                 WHERE p.agent_run_id = $1
                 ORDER BY p.created_at",
                &[&run_id],
            )
            .await?;
        Ok(rows
            .iter()
            .map(|row| AgentProposalLink {
                id: row.get(0),
                title: row.get(1),
                status: row.get(2),
                stale: row.get(3),
                stale_reason: row.get(4),
                resolved_at: row.get(5),
                reverted_at: row.get(6),
                object_id: row.get(7),
                object_key: row.get(8),
                patch: row.get::<_, Option<Value>>(9).unwrap_or_else(|| json!({})),
            })
            .collect())
    }

    /// Append one transcript line. Position is taken under a lock on the run.
    pub async fn append_agent_message(
        &self,
        run_id: Uuid,
        kind: &str,
        body: &Value,
    ) -> Result<Uuid, Error> {
        let id = Uuid::now_v7();
        let mut client = self.checkout().await?;
        let tx = client.transaction().await?;
        tx.execute(
            "SELECT id FROM agent_runs WHERE id = $1 FOR UPDATE",
            &[&run_id],
        )
        .await?;
        let position: i32 = tx
            .query_one(
                "SELECT COALESCE(MAX(position), -1)::int + 1 FROM agent_messages WHERE run_id = $1",
                &[&run_id],
            )
            .await?
            .get(0);
        tx.execute(
            "INSERT INTO agent_messages (id, run_id, position, kind, body) VALUES ($1, $2, $3, $4, $5)",
            &[&id, &run_id, &position, &kind, body],
        )
        .await?;
        tx.execute(
            "UPDATE agent_runs SET updated_at = now() WHERE id = $1",
            &[&run_id],
        )
        .await?;
        tx.commit().await?;
        Ok(id)
    }

    pub async fn attach_proposal_to_run(
        &self,
        proposal_id: Uuid,
        run_id: Uuid,
    ) -> Result<(), Error> {
        let client = self.checkout().await?;
        client
            .execute(
                "UPDATE proposals SET agent_run_id = $2 WHERE id = $1",
                &[&proposal_id, &run_id],
            )
            .await?;
        Ok(())
    }

    pub async fn patch_agent_run(
        &self,
        id: Uuid,
        principal_id: Uuid,
        user_id: Option<Uuid>,
        update: &AgentRunUpdate<'_>,
    ) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let changed = client
            .execute(
                "UPDATE agent_runs SET
                    tab_open = COALESCE($4, tab_open),
                    view_id = CASE WHEN $5 THEN $6 ELSE view_id END,
                    mode = COALESCE($7, mode),
                    hidden = COALESCE($8, hidden),
                    session_kind = COALESCE($9, session_kind),
                    updated_at = now()
                 WHERE id = $1
                   AND (principal_id = $2 OR ($3::uuid IS NOT NULL AND user_id = $3))",
                &[
                    &id,
                    &principal_id,
                    &user_id,
                    &update.tab_open,
                    &update.set_view,
                    &update.view_id,
                    &update.mode,
                    &update.hidden,
                    &update.session_kind,
                ],
            )
            .await?;
        Ok(changed > 0)
    }

    /// Record which session the run chose. A second call leaves a stored
    /// session in place, so Show is not undone when the task starts.
    pub async fn ensure_agent_session(
        &self,
        id: Uuid,
        session_kind: &str,
        hidden: bool,
        session: &Value,
    ) -> Result<bool, Error> {
        let client = self.checkout().await?;
        client
            .execute(
                "UPDATE agent_runs
                 SET session_kind = $2, hidden = $3, session = $4, updated_at = now()
                 WHERE id = $1 AND status = 'working' AND session = '{}'::jsonb",
                &[&id, &session_kind, &hidden, session],
            )
            .await?;
        let status: Option<String> = client
            .query_opt("SELECT status FROM agent_runs WHERE id = $1", &[&id])
            .await?
            .map(|row| row.get(0));
        Ok(status.as_deref() == Some("working"))
    }

    pub async fn agent_run_is_working(&self, id: Uuid) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let status: Option<String> = client
            .query_opt("SELECT status FROM agent_runs WHERE id = $1", &[&id])
            .await?
            .map(|row| row.get(0));
        Ok(status.as_deref() == Some("working"))
    }

    /// Stop a run that is using the person's session. A run that already
    /// finished is left as it is.
    pub async fn take_over_agent_run(
        &self,
        id: Uuid,
        principal_id: Uuid,
        user_id: Option<Uuid>,
    ) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let changed = client
            .execute(
                "UPDATE agent_runs
                 SET status = 'paused', updated_at = now()
                 WHERE id = $1
                   AND status = 'working'
                   AND session_kind = 'user'
                   AND (principal_id = $2 OR ($3::uuid IS NOT NULL AND user_id = $3))",
                &[&id, &principal_id, &user_id],
            )
            .await?;
        Ok(changed > 0)
    }

    /// Move a working run to `done`, `waiting`, or `failed`. A paused run stays paused.
    pub async fn finish_agent_run_if_working(
        &self,
        id: Uuid,
        status: &str,
        error: Option<&str>,
    ) -> Result<bool, Error> {
        let client = self.checkout().await?;
        let finished = matches!(status, "done" | "failed");
        let changed = client
            .execute(
                "UPDATE agent_runs SET
                    status = $2,
                    error = $3,
                    finished_at = CASE WHEN $4 THEN now() ELSE NULL END,
                    updated_at = now()
                 WHERE id = $1 AND status = 'working'",
                &[&id, &status, &error, &finished],
            )
            .await?;
        Ok(changed > 0)
    }

    pub async fn set_agent_run_status(
        &self,
        id: Uuid,
        status: &str,
        error: Option<&str>,
    ) -> Result<(), Error> {
        let client = self.checkout().await?;
        let finished = matches!(status, "done" | "failed");
        client
            .execute(
                "UPDATE agent_runs SET
                    status = $2,
                    error = $3,
                    finished_at = CASE WHEN $4 THEN now() ELSE NULL END,
                    updated_at = now()
                 WHERE id = $1",
                &[&id, &status, &error, &finished],
            )
            .await?;
        Ok(())
    }

    /// Mark open agent proposals on this object stale and append a notice
    /// on each run. `except` is the proposal currently being accepted.
    /// Runs left `working` when the process stopped cannot still be running.
    pub async fn fail_abandoned_agent_runs(&self) -> Result<u64, Error> {
        let client = self.checkout().await?;
        let updated = client
            .execute(
                "UPDATE agent_runs
                 SET status = 'failed',
                     error = 'The agent stopped when the server restarted.',
                     finished_at = now(),
                     updated_at = now()
                 WHERE status = 'working'",
                &[],
            )
            .await?;
        Ok(updated)
    }

    pub async fn mark_agent_proposals_stale(
        &self,
        object_id: Uuid,
        except: Option<Uuid>,
        edit: &StaleEdit,
    ) -> Result<StaleMark, Error> {
        let mut client = self.checkout().await?;
        let tx = client.transaction().await?;
        let rows = tx
            .query(
                "SELECT DISTINCT p.id, p.agent_run_id, r.patch
                 FROM proposals p
                 JOIN proposal_rows r ON r.proposal_id = p.id
                 WHERE p.status = 'open'
                   AND p.stale = false
                   AND p.source = 'agent'
                   AND r.status = 'pending'
                   AND r.object_id = $1
                   AND ($2::uuid IS NULL OR p.id <> $2)",
                &[&object_id, &except],
            )
            .await?;
        let mut proposal_ids = Vec::new();
        let mut run_ids = Vec::new();
        for row in &rows {
            let proposal_id: Uuid = row.get(0);
            let run_id: Option<Uuid> = row.get(1);
            let patch: Value = row.get(2);
            if !edit_overlaps_patch(edit, &patch) {
                continue;
            }
            let reason = stale_text(edit);
            tx.execute(
                "UPDATE proposals
                 SET stale = true, stale_at = now(), stale_reason = $2, conflict = true
                 WHERE id = $1 AND stale = false",
                &[&proposal_id, &reason],
            )
            .await?;
            tx.execute(
                "UPDATE proposal_rows SET conflict = true
                 WHERE proposal_id = $1 AND object_id = $2 AND status = 'pending'",
                &[&proposal_id, &object_id],
            )
            .await?;
            if let Some(run_id) = run_id {
                if !run_ids.contains(&run_id) {
                    run_ids.push(run_id);
                }
                tx.execute(
                    "SELECT id FROM agent_runs WHERE id = $1 FOR UPDATE",
                    &[&run_id],
                )
                .await?;
                let position: i32 = tx
                    .query_one(
                        "SELECT COALESCE(MAX(position), -1)::int + 1 FROM agent_messages WHERE run_id = $1",
                        &[&run_id],
                    )
                    .await?
                    .get(0);
                let body = json!({
                    "kind": "notice",
                    "text": reason,
                    "proposal_id": proposal_id,
                    "object_id": object_id,
                });
                let message_id = Uuid::now_v7();
                tx.execute(
                    "INSERT INTO agent_messages (id, run_id, position, kind, body)
                     VALUES ($1, $2, $3, 'notice', $4)",
                    &[&message_id, &run_id, &position, &body],
                )
                .await?;
                tx.execute(
                    "UPDATE agent_runs SET updated_at = now() WHERE id = $1",
                    &[&run_id],
                )
                .await?;
            }
            proposal_ids.push(proposal_id);
        }
        tx.commit().await?;
        Ok(StaleMark {
            proposal_ids,
            run_ids,
        })
    }
}

fn edit_field_key(field: &str) -> &str {
    field.split(" (").next().unwrap_or(field).trim()
}

fn patch_value_field_keys(values: &serde_json::Map<String, Value>) -> Vec<String> {
    if let Some(attrs) = values.get("attributes").and_then(Value::as_object) {
        return attrs.keys().cloned().collect();
    }
    values.keys().cloned().collect()
}

fn edit_overlaps_patch(edit: &StaleEdit, patch: &Value) -> bool {
    let Some(values) = patch.get("values").and_then(Value::as_object) else {
        return !edit.fields.is_empty();
    };
    let keys = patch_value_field_keys(values);
    if keys.is_empty() {
        return false;
    }
    edit.fields.iter().any(|(field, _)| {
        let key = edit_field_key(field);
        keys.iter()
            .any(|patch_key| patch_key == key || patch_key == field)
    })
}

fn stale_text(edit: &StaleEdit) -> String {
    let who = if edit.who.trim().is_empty() {
        "Someone"
    } else {
        edit.who.trim()
    };
    let changes = if edit.fields.is_empty() {
        "the object".to_owned()
    } else {
        edit.fields
            .iter()
            .map(|(field, value)| format!("{field} to {value}"))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let when = edit.at.format("%Y-%m-%d %H:%M");
    format!("{who} changed {changes} at {when}. The proposal is stale and was not applied.")
}

fn read_run(row: &tokio_postgres::Row) -> AgentRunRow {
    AgentRunRow {
        id: row.get(0),
        user_id: row.get(1),
        principal_id: row.get(2),
        workspace_id: row.get(3),
        view_id: row.get(4),
        title: row.get(5),
        status: row.get(6),
        mode: row.get(7),
        session_kind: row.get(8),
        hidden: row.get(9),
        tab_open: row.get(10),
        context: row.get(11),
        error: row.get(12),
        created_at: row.get(13),
        updated_at: row.get(14),
        finished_at: row.get(15),
        proposal_count: row.get(16),
        question: row.get(17),
        first_message: row.get(18),
        session: row.get(19),
    }
}
