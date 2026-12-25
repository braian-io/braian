//! Share, open, and copy saved views.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use braian_store::ViewAccess;
use serde::Deserialize;
use serde_json::{Value, json};
use utoipa::ToSchema;
use uuid::Uuid;

use crate::auth::{Auth, Identity, Role};
use crate::platform::{membership_user_id, require, require_workspace_member};
use crate::problem::{Problem, store_status};
use crate::state::AppState;

#[derive(Deserialize, ToSchema)]
pub struct ShareViewBody {
    /// `true` shares the view with every signed-in user. `false` makes it private.
    pub shared: bool,
}

#[derive(Deserialize, ToSchema)]
pub struct CopyViewBody {
    /// Workspace that receives the independent copy.
    pub workspace_id: Uuid,
}

pub(crate) fn view_not_found() -> Problem {
    Problem::new(StatusCode::NOT_FOUND, "not_found", "view")
}

pub(crate) fn view_forbidden() -> Problem {
    Problem::new(
        StatusCode::FORBIDDEN,
        "view_forbidden",
        "only the view owner or an admin can change this view",
    )
}

pub(crate) async fn load_view_access(
    state: &AppState,
    view_id: Uuid,
) -> Result<ViewAccess, Problem> {
    state
        .store
        .view_access(view_id)
        .await
        .map_err(store_status)?
        .ok_or_else(view_not_found)
}

/// Caller may read the view: owner, admin, or a shared view.
pub(crate) async fn require_view_read(
    state: &AppState,
    identity: &Identity,
    view_id: Uuid,
) -> Result<ViewAccess, Problem> {
    let user_id = membership_user_id(identity).map_err(|_| view_not_found())?;
    let access = load_view_access(state, view_id).await?;
    let admin = identity.role == Role::Admin;
    let member = state
        .store
        .workspace_is_member(access.workspace_id, user_id)
        .await
        .map_err(store_status)?;
    if access.can_read(user_id, admin, member) {
        Ok(access)
    } else {
        Err(view_not_found())
    }
}

/// Caller may change the view: owner or admin.
pub(crate) async fn require_view_write(
    state: &AppState,
    identity: &Identity,
    view_id: Uuid,
) -> Result<ViewAccess, Problem> {
    let user_id = membership_user_id(identity).map_err(|_| view_not_found())?;
    let access = load_view_access(state, view_id).await?;
    let admin = identity.role == Role::Admin;
    let member = state
        .store
        .workspace_is_member(access.workspace_id, user_id)
        .await
        .map_err(store_status)?;
    if !access.can_read(user_id, admin, member) {
        return Err(view_not_found());
    }
    if access.can_write(user_id, admin, member) {
        Ok(access)
    } else {
        Err(view_forbidden())
    }
}

fn is_admin(identity: &Identity) -> bool {
    identity.role == Role::Admin
}

#[utoipa::path(
    get,
    path = "/v1/views/{view_id}",
    tag = "platform",
    params(("view_id" = Uuid, Path, description = "View id")),
    responses(
        (status = 200, description = "View the caller may open", body = crate::http_schema::WorkspaceView),
        (status = 401, description = "Missing or unknown token", body = crate::problem::Problem, content_type = "application/problem+json"),
        (status = 404, description = "Missing view, or a private view the caller does not own", body = crate::problem::Problem, content_type = "application/problem+json"),
    ),
    security(("bearer" = []))
)]
pub async fn get_view(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(view_id): Path<Uuid>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    require_view_read(&state, &identity, view_id).await?;
    let user_id = membership_user_id(&identity).map_err(|_| view_not_found())?;
    let view = state
        .store
        .get_view_for(view_id, user_id, is_admin(&identity))
        .await
        .map_err(store_status)?
        .ok_or_else(view_not_found)?;
    Ok(Json(view))
}

#[utoipa::path(
    get,
    path = "/v1/shared-views",
    tag = "platform",
    responses(
        (status = 200, description = "Shared views in this installation"),
        (status = 401, description = "Missing or unknown token", body = crate::problem::Problem, content_type = "application/problem+json"),
    ),
    security(("bearer" = []))
)]
pub async fn list_shared_views(
    State(state): State<AppState>,
    Auth(identity): Auth,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    let user_id = membership_user_id(&identity).map_err(|_| view_not_found())?;
    let views = state
        .store
        .list_shared_views(user_id, is_admin(&identity))
        .await
        .map_err(store_status)?;
    Ok(Json(json!({ "views": views })))
}

#[utoipa::path(
    post,
    path = "/v1/views/{view_id}/share",
    tag = "platform",
    params(("view_id" = Uuid, Path, description = "View id")),
    request_body = ShareViewBody,
    responses(
        (status = 200, description = "Updated visibility and share token", body = crate::http_schema::WorkspaceView),
        (status = 401, description = "Missing or unknown token", body = crate::problem::Problem, content_type = "application/problem+json"),
        (status = 403, description = "Caller is not the owner or an admin", body = crate::problem::Problem, content_type = "application/problem+json"),
        (status = 404, description = "Missing view", body = crate::problem::Problem, content_type = "application/problem+json"),
    ),
    security(("bearer" = []))
)]
pub async fn share_view(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(view_id): Path<Uuid>,
    Json(body): Json<ShareViewBody>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Editor)?;
    let access = require_view_write(&state, &identity, view_id).await?;
    let user_id = membership_user_id(&identity).map_err(|_| view_not_found())?;
    if identity.role != Role::Admin && access.owner_id != user_id {
        return Err(view_forbidden());
    }
    let view = state
        .store
        .set_view_shared(view_id, body.shared)
        .await
        .map_err(store_status)?
        .ok_or_else(view_not_found)?;
    Ok(Json(view))
}

#[utoipa::path(
    post,
    path = "/v1/views/{view_id}/copy",
    tag = "platform",
    params(("view_id" = Uuid, Path, description = "View id")),
    request_body = CopyViewBody,
    responses(
        (status = 200, description = "New private view owned by the caller", body = crate::http_schema::CopyViewResponse),
        (status = 401, description = "Missing or unknown token", body = crate::problem::Problem, content_type = "application/problem+json"),
        (status = 404, description = "Missing view or workspace", body = crate::problem::Problem, content_type = "application/problem+json"),
    ),
    security(("bearer" = []))
)]
pub async fn copy_view(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(view_id): Path<Uuid>,
    Json(body): Json<CopyViewBody>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Editor)?;
    require_view_read(&state, &identity, view_id).await?;
    let user_id = membership_user_id(&identity)?;
    require_workspace_member(&state, body.workspace_id, user_id).await?;
    let (id, updated_at) = state
        .store
        .copy_view(view_id, body.workspace_id, user_id)
        .await
        .map_err(store_status)?
        .ok_or_else(view_not_found)?;
    let view = state
        .store
        .get_view_for(id, user_id, is_admin(&identity))
        .await
        .map_err(store_status)?
        .ok_or_else(view_not_found)?;
    Ok(Json(json!({
        "id": id,
        "updated_at": updated_at.to_rfc3339(),
        "view": view,
    })))
}

#[utoipa::path(
    post,
    path = "/v1/share/views/{token}",
    tag = "platform",
    params(("token" = String, Path, description = "View share token")),
    responses(
        (status = 200, description = "Shared view for this token", body = crate::http_schema::WorkspaceView),
        (status = 401, description = "Missing or unknown token", body = crate::problem::Problem, content_type = "application/problem+json"),
        (status = 404, description = "Unknown or unshared token", body = crate::problem::Problem, content_type = "application/problem+json"),
    ),
    security(("bearer" = []))
)]
pub async fn open_view_share(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(token): Path<String>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    let view_id = state
        .store
        .view_by_share_token(&token)
        .await
        .map_err(store_status)?
        .ok_or_else(|| Problem::new(StatusCode::NOT_FOUND, "not_found", "share"))?;
    require_view_read(&state, &identity, view_id).await?;
    let user_id = membership_user_id(&identity).map_err(|_| view_not_found())?;
    let view = state
        .store
        .get_view_for(view_id, user_id, is_admin(&identity))
        .await
        .map_err(store_status)?
        .ok_or_else(view_not_found)?;
    Ok(Json(view))
}

pub async fn get_view_op(
    state: &AppState,
    identity: &Identity,
    args: &Value,
) -> Result<Value, Problem> {
    let id = parse_view_id(args)?;
    Ok(
        get_view(State(state.clone()), Auth(identity.clone()), Path(id))
            .await?
            .0,
    )
}

pub async fn list_shared_views_op(
    state: &AppState,
    identity: &Identity,
    _args: &Value,
) -> Result<Value, Problem> {
    Ok(
        list_shared_views(State(state.clone()), Auth(identity.clone()))
            .await?
            .0,
    )
}

pub async fn share_view_op(
    state: &AppState,
    identity: &Identity,
    args: &Value,
) -> Result<Value, Problem> {
    let id = parse_view_id(args)?;
    let shared = args.get("shared").and_then(Value::as_bool).unwrap_or(true);
    Ok(share_view(
        State(state.clone()),
        Auth(identity.clone()),
        Path(id),
        Json(ShareViewBody { shared }),
    )
    .await?
    .0)
}

pub async fn copy_view_op(
    state: &AppState,
    identity: &Identity,
    args: &Value,
) -> Result<Value, Problem> {
    let id = parse_view_id(args)?;
    let workspace_id = args
        .get("workspace_id")
        .and_then(Value::as_str)
        .and_then(|id| Uuid::parse_str(id).ok())
        .ok_or_else(|| {
            Problem::new(
                StatusCode::BAD_REQUEST,
                "workspace_id",
                "workspace_id is required",
            )
        })?;
    Ok(copy_view(
        State(state.clone()),
        Auth(identity.clone()),
        Path(id),
        Json(CopyViewBody { workspace_id }),
    )
    .await?
    .0)
}

fn parse_view_id(args: &Value) -> Result<Uuid, Problem> {
    args.get("id")
        .or_else(|| args.get("view_id"))
        .and_then(Value::as_str)
        .and_then(|id| Uuid::parse_str(id).ok())
        .ok_or_else(|| Problem::new(StatusCode::BAD_REQUEST, "id", "id is required"))
}
