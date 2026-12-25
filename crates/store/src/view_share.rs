//! Ownership and sharing for saved views.
//!
//! A private view is visible to its owner and to an admin. A shared view is a
//! live link: every signed-in user reads the owner's current state. Only the
//! owner or an admin may change, unshare, or delete it. Copying writes a new
//! private view owned by the recipient.

use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use tokio_postgres::Row;
use uuid::Uuid;

use crate::error::Error;
use crate::session::Store;

/// Access decision for one live view.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ViewAccess {
    pub workspace_id: Uuid,
    pub owner_id: Uuid,
    pub shared: bool,
}

impl ViewAccess {
    pub fn can_read(self, user_id: Uuid, admin: bool, member: bool) -> bool {
        admin || self.owner_id == user_id || self.shared || member
    }

    /// Shared views are a live link: only the owner or an admin edits them.
    /// Private views keep workspace-member writes.
    pub fn can_write(self, user_id: Uuid, admin: bool, member: bool) -> bool {
        admin || self.owner_id == user_id || (!self.shared && member)
    }
}

fn view_json(row: &Row, viewer_id: Uuid, admin: bool, member: bool) -> Value {
    let owner_id: Uuid = row.get("owner_id");
    let visibility: String = row.get("visibility");
    let shared = visibility == "shared";
    let access = ViewAccess {
        workspace_id: row.get("workspace_id"),
        owner_id,
        shared,
    };
    let can_edit = access.can_write(viewer_id, admin, member);
    let share_token: Option<String> = if shared || admin || owner_id == viewer_id {
        row.get("share_token")
    } else {
        None
    };
    json!({
        "id": row.get::<_, Uuid>("id"),
        "type": row.get::<_, String>("type_key"),
        "title": row.get::<_, String>("title"),
        "pane": row.get::<_, String>("pane"),
        "position": row.get::<_, i32>("position"),
        "state": row.get::<_, Value>("state"),
        "updated_at": row.get::<_, DateTime<Utc>>("updated_at").to_rfc3339(),
        "workspace_id": row.get::<_, Uuid>("workspace_id"),
        "owner_id": owner_id,
        "owner_name": row.get::<_, String>("owner_name"),
        "visibility": visibility,
        "shared": shared,
        "can_edit": can_edit,
        "share_token": share_token,
    })
}

const VIEW_SELECT: &str = "SELECT v.id, v.workspace_id, v.type_key, v.title, v.pane, v.position,
        v.state, v.updated_at, v.owner_id, v.visibility, v.share_token,
        u.display_name AS owner_name
     FROM views v
     JOIN users u ON u.id = v.owner_id";

impl Store {
    /// Live view access row, or `None` when the view is missing or deleted.
    pub async fn view_access(&self, id: Uuid) -> Result<Option<ViewAccess>, Error> {
        let client = self.checkout().await?;
        let row = client
            .query_opt(
                "SELECT workspace_id, owner_id, visibility
                 FROM views WHERE id = $1 AND deleted_at IS NULL",
                &[&id],
            )
            .await?;
        Ok(row.map(|row| ViewAccess {
            workspace_id: row.get("workspace_id"),
            owner_id: row.get("owner_id"),
            shared: row.get::<_, String>("visibility") == "shared",
        }))
    }

    /// Views of `workspace_id` plus every shared view the caller may open.
    ///
    /// Workspace members still see private views of that workspace. Shared
    /// views from other workspaces are appended so Open view can resolve them.
    pub async fn workspace_views_for(
        &self,
        workspace_id: Uuid,
        user_id: Uuid,
        admin: bool,
    ) -> Result<Vec<Value>, Error> {
        let client = self.checkout().await?;
        let member = self.workspace_is_member(workspace_id, user_id).await?;
        let rows = if admin || member {
            client
                .query(
                    &format!(
                        "{VIEW_SELECT}
                         WHERE v.deleted_at IS NULL
                           AND (v.workspace_id = $1 OR v.visibility = 'shared')
                         ORDER BY v.workspace_id = $1 DESC, v.pane, v.position, v.title, v.id"
                    ),
                    &[&workspace_id],
                )
                .await?
        } else {
            client
                .query(
                    &format!(
                        "{VIEW_SELECT}
                         WHERE v.deleted_at IS NULL
                           AND (
                             (v.workspace_id = $1 AND (v.owner_id = $2 OR v.visibility = 'shared'))
                             OR (v.visibility = 'shared' AND v.workspace_id <> $1)
                           )
                         ORDER BY v.workspace_id = $1 DESC, v.pane, v.position, v.title, v.id"
                    ),
                    &[&workspace_id, &user_id],
                )
                .await?
        };
        let mut views = Vec::with_capacity(rows.len());
        for row in &rows {
            let view_ws: Uuid = row.get("workspace_id");
            let row_member = if view_ws == workspace_id {
                member
            } else {
                self.workspace_is_member(view_ws, user_id).await?
            };
            views.push(view_json(row, user_id, admin, row_member));
        }
        Ok(views)
    }

    /// Unfiltered view documents for internal workspace reads (seed, repair).
    pub async fn workspace_views_all(&self, workspace_id: Uuid) -> Result<Vec<Value>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                &format!(
                    "{VIEW_SELECT}
                     WHERE v.workspace_id = $1 AND v.deleted_at IS NULL
                     ORDER BY v.pane, v.position"
                ),
                &[&workspace_id],
            )
            .await?;
        // Internal callers are treated as the owner of each row for `can_edit`.
        Ok(rows
            .iter()
            .map(|row| {
                let owner_id: Uuid = row.get("owner_id");
                view_json(row, owner_id, true, true)
            })
            .collect())
    }

    pub async fn get_view_for(
        &self,
        id: Uuid,
        user_id: Uuid,
        admin: bool,
    ) -> Result<Option<Value>, Error> {
        let Some(access) = self.view_access(id).await? else {
            return Ok(None);
        };
        let member = self
            .workspace_is_member(access.workspace_id, user_id)
            .await?;
        if !access.can_read(user_id, admin, member) {
            return Ok(None);
        }
        let client = self.checkout().await?;
        let row = client
            .query_opt(
                &format!("{VIEW_SELECT} WHERE v.id = $1 AND v.deleted_at IS NULL"),
                &[&id],
            )
            .await?;
        let Some(row) = row else {
            return Ok(None);
        };
        let view_ws: Uuid = row.get("workspace_id");
        let member = self.workspace_is_member(view_ws, user_id).await?;
        Ok(Some(view_json(&row, user_id, admin, member)))
    }

    pub async fn list_shared_views(&self, user_id: Uuid, admin: bool) -> Result<Vec<Value>, Error> {
        let client = self.checkout().await?;
        let rows = client
            .query(
                &format!(
                    "{VIEW_SELECT}
                     WHERE v.deleted_at IS NULL AND v.visibility = 'shared'
                     ORDER BY u.display_name, v.title, v.id"
                ),
                &[],
            )
            .await?;
        let mut views = Vec::with_capacity(rows.len());
        for row in &rows {
            let view_ws: Uuid = row.get("workspace_id");
            let member = self.workspace_is_member(view_ws, user_id).await?;
            views.push(view_json(row, user_id, admin, member));
        }
        Ok(views)
    }

    /// Share or stop sharing. Sharing mints a token when the view has none.
    pub async fn set_view_shared(&self, id: Uuid, shared: bool) -> Result<Option<Value>, Error> {
        let client = self.checkout().await?;
        let token = if shared {
            Some(Uuid::now_v7().simple().to_string())
        } else {
            None
        };
        let updated = client
            .execute(
                "UPDATE views
                 SET visibility = CASE WHEN $2 THEN 'shared' ELSE 'private' END,
                     share_token = CASE
                       WHEN $2 THEN COALESCE(share_token, $3)
                       ELSE NULL
                     END,
                     updated_at = updated_at
                 WHERE id = $1 AND deleted_at IS NULL",
                &[&id, &shared, &token],
            )
            .await?;
        if updated == 0 {
            return Ok(None);
        }
        let row = client
            .query_one(
                &format!("{VIEW_SELECT} WHERE v.id = $1 AND v.deleted_at IS NULL"),
                &[&id],
            )
            .await?;
        let owner_id: Uuid = row.get("owner_id");
        Ok(Some(view_json(&row, owner_id, true, true)))
    }

    pub async fn view_by_share_token(&self, token: &str) -> Result<Option<Uuid>, Error> {
        let client = self.checkout().await?;
        let row = client
            .query_opt(
                "SELECT id FROM views
                 WHERE share_token = $1 AND visibility = 'shared' AND deleted_at IS NULL",
                &[&token],
            )
            .await?;
        Ok(row.map(|row| row.get(0)))
    }

    /// Independent private copy owned by `owner_id` in `workspace_id`.
    pub async fn copy_view(
        &self,
        source_id: Uuid,
        workspace_id: Uuid,
        owner_id: Uuid,
    ) -> Result<Option<(Uuid, DateTime<Utc>)>, Error> {
        let client = self.checkout().await?;
        let Some(source) = client
            .query_opt(
                "SELECT type_key, title, pane, state FROM views
                 WHERE id = $1 AND deleted_at IS NULL",
                &[&source_id],
            )
            .await?
        else {
            return Ok(None);
        };
        let id = Uuid::now_v7();
        let position: i32 = client
            .query_one(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM views
                 WHERE workspace_id = $1 AND deleted_at IS NULL",
                &[&workspace_id],
            )
            .await?
            .get(0);
        let row = client
            .query_one(
                "INSERT INTO views (
                     id, workspace_id, type_key, title, pane, position, state,
                     updated_at, owner_id, visibility
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8, 'private')
                 RETURNING updated_at",
                &[
                    &id,
                    &workspace_id,
                    &source.get::<_, String>("type_key"),
                    &source.get::<_, String>("title"),
                    &source.get::<_, String>("pane"),
                    &position,
                    &source.get::<_, Value>("state"),
                    &owner_id,
                ],
            )
            .await?;
        Ok(Some((id, row.get(0))))
    }

    /// Column prefs owner for a live shared view: the view owner, so a
    /// recipient follows the owner's saved columns. Private views keep the
    /// caller's own prefs.
    pub async fn column_prefs_user_for_view(
        &self,
        view_id: Uuid,
        caller_id: Uuid,
    ) -> Result<Uuid, Error> {
        let Some(access) = self.view_access(view_id).await? else {
            return Ok(caller_id);
        };
        if access.shared && access.owner_id != caller_id {
            Ok(access.owner_id)
        } else {
            Ok(caller_id)
        }
    }
}
