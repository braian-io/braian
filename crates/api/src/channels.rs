//! HTTP handlers for publication channels.
//!
//! Reads are catalog-scoped. Writes need an editor who may commit. An agent
//! token cannot delete a channel. Evaluation of a whole channel runs on the
//! bulk pool; object saves recompute that object on the request store.

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use braian_store::{ChannelRecord, ChannelWrite, Error};
use serde::Deserialize;
use serde_json::{Value, json};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

use crate::auth::{Auth, Identity, Role};
use crate::platform::require;
use crate::problem::{Problem, store_status};
use crate::state::AppState;

#[derive(Debug, Deserialize, ToSchema)]
pub struct ChannelBody {
    pub id: Option<Uuid>,
    pub key: String,
    pub name: String,
    pub assortment_id: Uuid,
    #[serde(default = "default_languages")]
    pub languages: Vec<String>,
    #[serde(default)]
    #[schema(value_type = crate::http_schema::JsonValue)]
    pub fields: Value,
    #[serde(default)]
    #[schema(value_type = crate::http_schema::JsonValue)]
    pub rules: Value,
    #[serde(default = "default_mode")]
    pub mode: String,
}

fn default_languages() -> Vec<String> {
    vec!["en".to_owned()]
}

fn default_mode() -> String {
    "auto".to_owned()
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct StatusQuery {
    pub cursor: Option<Uuid>,
    pub limit: Option<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct FeedQuery {
    pub since_seq: Option<i64>,
    pub cursor: Option<String>,
    pub limit: Option<i64>,
}

#[utoipa::path(
    get,
    path = "/v1/channels",
    tag = "channels",
    responses((status = 200, description = "Channels in this catalog")),
    security(("bearer" = []))
)]
pub async fn list_channels(
    State(state): State<AppState>,
    Auth(identity): Auth,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    let channels = state.store.list_channels().await.map_err(store_status)?;
    Ok(Json(json!({
        "channels": channels.iter().map(ChannelRecord::to_json).collect::<Vec<_>>(),
    })))
}

#[utoipa::path(
    post,
    path = "/v1/channels",
    tag = "channels",
    request_body = ChannelBody,
    responses(
        (status = 200, description = "Saved channel"),
        (status = 403, description = "Editor role required, or the caller cannot commit", body = Problem),
        (status = 422, description = "Invalid channel", body = Problem)
    ),
    security(("bearer" = []))
)]
pub async fn post_channel(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Json(body): Json<ChannelBody>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Editor)?;
    crate::auth::require_commit(&identity)?;
    let saved = save_channel_record(&state, body, None).await?;
    Ok(Json(saved))
}

#[utoipa::path(
    get,
    path = "/v1/channels/{id}",
    tag = "channels",
    params(("id" = Uuid, Path, description = "Channel id")),
    responses(
        (status = 200, description = "Channel"),
        (status = 404, description = "Not found", body = Problem)
    ),
    security(("bearer" = []))
)]
pub async fn get_channel(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    let channel = load_channel(&state, id).await?;
    Ok(Json(channel.to_json()))
}

#[utoipa::path(
    put,
    path = "/v1/channels/{id}",
    tag = "channels",
    params(("id" = Uuid, Path, description = "Channel id")),
    request_body = ChannelBody,
    responses(
        (status = 200, description = "Saved channel"),
        (status = 404, description = "Not found", body = Problem)
    ),
    security(("bearer" = []))
)]
pub async fn put_channel(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
    Json(body): Json<ChannelBody>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Editor)?;
    crate::auth::require_commit(&identity)?;
    load_channel(&state, id).await?;
    let saved = save_channel_record(&state, body, Some(id)).await?;
    Ok(Json(saved))
}

#[utoipa::path(
    delete,
    path = "/v1/channels/{id}",
    tag = "channels",
    params(("id" = Uuid, Path, description = "Channel id")),
    responses(
        (status = 204, description = "Deleted"),
        (status = 403, description = "An agent cannot delete", body = Problem),
        (status = 404, description = "Not found", body = Problem)
    ),
    security(("bearer" = []))
)]
pub async fn delete_channel(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, Problem> {
    require(&identity, Role::Editor)?;
    if !identity.may_commit() {
        return Err(crate::auth::delete_forbidden());
    }
    load_channel(&state, id).await?;
    let deleted = state.store.delete_channel(id).await.map_err(store_status)?;
    if deleted {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(Problem::new(
            StatusCode::NOT_FOUND,
            "not_found",
            "channel not found",
        ))
    }
}

#[utoipa::path(
    get,
    path = "/v1/channels/{id}/status",
    tag = "channels",
    params(
        ("id" = Uuid, Path, description = "Channel id"),
        StatusQuery
    ),
    responses((status = 200, description = "Readiness summary and rows")),
    security(("bearer" = []))
)]
pub async fn channel_status(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
    Query(query): Query<StatusQuery>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    load_channel(&state, id).await?;
    status_json(&state, id, query.cursor, query.limit.unwrap_or(50)).await
}

#[utoipa::path(
    get,
    path = "/v1/objects/{id}/channels",
    tag = "channels",
    params(("id" = Uuid, Path, description = "Object id")),
    responses((status = 200, description = "Channel status for one object")),
    security(("bearer" = []))
)]
pub async fn object_channels(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    let rows = state
        .store
        .list_object_channels(id)
        .await
        .map_err(store_status)?;
    Ok(Json(json!({
        "channels": rows.iter().map(|row| json!({
            "channel_id": row.channel_id,
            "key": row.key,
            "name": row.name,
            "status": row.status,
            "stale": row.stale,
            "missing": row.missing,
            "published_seq": row.published_seq,
        })).collect::<Vec<_>>(),
    })))
}

#[utoipa::path(
    get,
    path = "/v1/channels/{key}/feed",
    tag = "channels",
    params(
        ("key" = String, Path, description = "Channel key"),
        FeedQuery
    ),
    responses((status = 200, description = "Published payloads")),
    security(("bearer" = []))
)]
pub async fn channel_feed(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(key): Path<String>,
    Query(query): Query<FeedQuery>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Viewer)?;
    let channel = if let Ok(id) = Uuid::parse_str(&key) {
        state
            .store
            .channel(id)
            .await
            .map_err(store_status)?
            .or(state
                .store
                .channel_by_key(&key)
                .await
                .map_err(store_status)?)
    } else {
        state
            .store
            .channel_by_key(&key)
            .await
            .map_err(store_status)?
    };
    let Some(channel) = channel else {
        return Err(Problem::new(
            StatusCode::NOT_FOUND,
            "not_found",
            "channel not found",
        ));
    };
    let (cursor_seq, cursor_id) = parse_feed_cursor(query.cursor.as_deref())?;
    let limit = query.limit.unwrap_or(50);
    let rows = state
        .store
        .channel_feed(
            channel.id,
            query.since_seq.unwrap_or(0),
            cursor_seq,
            cursor_id,
            limit,
        )
        .await
        .map_err(store_status)?;
    let next = rows
        .last()
        .map(|row| format!("{}:{}", row.published_seq, row.object_id));
    Ok(Json(json!({
        "channel": channel.key,
        "items": rows.iter().map(|row| json!({
            "object_id": row.object_id,
            "key": row.key,
            "status": row.status,
            "stale": row.stale,
            "missing": row.missing,
            "published_seq": row.published_seq,
            "payload": row.payload,
        })).collect::<Vec<_>>(),
        "next_cursor": if rows.len() as i64 >= limit.clamp(1, 200) { next } else { None },
    })))
}

#[utoipa::path(
    post,
    path = "/v1/channels/{id}/evaluate",
    tag = "channels",
    params(("id" = Uuid, Path, description = "Channel id")),
    responses((status = 200, description = "Recomputed status")),
    security(("bearer" = []))
)]
pub async fn evaluate_channel(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, Problem> {
    require(&identity, Role::Editor)?;
    crate::auth::require_commit(&identity)?;
    load_channel(&state, id).await?;
    let bulk = state.store.on_bulk();
    bulk.evaluate_channel(id)
        .await
        .map_err(channel_store_error)?;
    status_json(&state, id, None, 50).await
}

pub async fn list_channels_op(state: &AppState, identity: &Identity) -> Result<Value, Problem> {
    Ok(list_channels(State(state.clone()), Auth(identity.clone()))
        .await?
        .0)
}

pub async fn channel_readiness_op(
    state: &AppState,
    identity: &Identity,
    args: &Value,
) -> Result<Value, Problem> {
    require(identity, Role::Viewer)?;
    if let Some(object_id) = uuid_field(args, "object_id").or_else(|| uuid_field(args, "id"))
        && args.get("channel_id").is_none()
        && args.get("key").is_none()
    {
        return Ok(object_channels(
            State(state.clone()),
            Auth(identity.clone()),
            Path(object_id),
        )
        .await?
        .0);
    }
    let channel = resolve_channel_arg(state, args).await?;
    status_json(state, channel.id, None, 50)
        .await
        .map(|json| json.0)
}

pub async fn propose_channel_save(
    state: &AppState,
    identity: &Identity,
    args: &Value,
) -> Result<Value, Problem> {
    let body: ChannelBody = serde_json::from_value(args.clone()).map_err(|error| {
        Problem::new(StatusCode::BAD_REQUEST, "invalid_body", error.to_string())
    })?;
    state
        .store
        .assortment(body.assortment_id)
        .await
        .map_err(store_status)?
        .ok_or_else(|| {
            Problem::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "assortment_not_found",
                "assortment not found",
            )
        })?;
    let id = body.id.unwrap_or_else(Uuid::now_v7);
    file_channel_proposal(
        state,
        identity,
        format!("Save channel {}", body.name),
        json!({
            "op": "save",
            "id": id,
            "key": body.key,
            "name": body.name,
            "assortment_id": body.assortment_id,
            "languages": body.languages,
            "fields": body.fields,
            "rules": body.rules,
            "mode": body.mode,
        }),
    )
    .await
}

pub async fn propose_channel_delete(
    state: &AppState,
    identity: &Identity,
    args: &Value,
) -> Result<Value, Problem> {
    let id = uuid_field(args, "id").ok_or_else(|| {
        Problem::new(StatusCode::BAD_REQUEST, "missing_id", "name the channel id")
    })?;
    load_channel(state, id).await?;
    file_channel_proposal(
        state,
        identity,
        "Delete channel".to_owned(),
        json!({ "op": "delete", "id": id }),
    )
    .await
}

pub async fn apply_channel_row(
    state: &AppState,
    identity: &Identity,
    proposal_id: Uuid,
    row_id: Uuid,
    row: &Value,
    claim: Uuid,
) -> Result<Option<i64>, Problem> {
    let patch = row.get("patch").cloned().unwrap_or(json!({}));
    let op = patch.get("op").and_then(Value::as_str).unwrap_or("save");
    if op == "delete" {
        if !identity.may_commit() {
            return Err(crate::auth::delete_forbidden());
        }
        let id = uuid_field(&patch, "id").ok_or_else(|| {
            Problem::new(StatusCode::BAD_REQUEST, "missing_id", "name the channel id")
        })?;
        state
            .store
            .delete_channel(id)
            .await
            .map_err(channel_store_error)?;
    } else {
        let body: ChannelBody = serde_json::from_value(patch.clone()).map_err(|error| {
            Problem::new(StatusCode::BAD_REQUEST, "invalid_body", error.to_string())
        })?;
        save_channel_record(state, body, uuid_field(&patch, "id")).await?;
    }
    crate::platform::finish_channel_row(state, identity, proposal_id, row_id, claim).await
}

/// Best-effort recompute after an object write. A channel lag is recovered by
/// `POST /v1/channels/{id}/evaluate`.
pub async fn reevaluate_object(state: &AppState, object_id: Uuid) {
    if let Err(error) = state.store.reevaluate_object_channels(object_id).await {
        tracing::warn!(%object_id, %error, "channel reevaluation after object write failed");
    }
}

pub async fn reevaluate_assortment(state: &AppState, assortment_id: Uuid, object_ids: &[Uuid]) {
    if let Err(error) = state
        .store
        .reevaluate_assortment_channels(assortment_id, object_ids)
        .await
    {
        tracing::warn!(%assortment_id, %error, "channel reevaluation after selection change failed");
    }
}

async fn save_channel_record(
    state: &AppState,
    body: ChannelBody,
    path_id: Option<Uuid>,
) -> Result<Value, Problem> {
    let id = path_id.or(body.id).unwrap_or_else(Uuid::now_v7);
    let fields = if body.fields.is_null() {
        json!([])
    } else {
        body.fields
    };
    let rules = if body.rules.is_null() {
        json!([])
    } else {
        body.rules
    };
    let write = ChannelWrite {
        id,
        key: body.key,
        name: body.name,
        assortment_id: body.assortment_id,
        languages: if body.languages.is_empty() {
            default_languages()
        } else {
            body.languages
        },
        fields,
        rules,
        mode: if body.mode.is_empty() {
            default_mode()
        } else {
            body.mode
        },
    };
    let saved = state
        .store
        .save_channel(&write)
        .await
        .map_err(channel_store_error)?;
    state
        .store
        .on_bulk()
        .evaluate_channel(saved.id)
        .await
        .map_err(channel_store_error)?;
    Ok(saved.to_json())
}

async fn load_channel(state: &AppState, id: Uuid) -> Result<ChannelRecord, Problem> {
    state
        .store
        .channel(id)
        .await
        .map_err(store_status)?
        .ok_or_else(|| Problem::new(StatusCode::NOT_FOUND, "not_found", "channel not found"))
}

async fn resolve_channel_arg(state: &AppState, args: &Value) -> Result<ChannelRecord, Problem> {
    if let Some(id) = uuid_field(args, "channel_id").or_else(|| uuid_field(args, "id")) {
        return load_channel(state, id).await;
    }
    if let Some(key) = args.get("key").and_then(Value::as_str) {
        return state
            .store
            .channel_by_key(key)
            .await
            .map_err(store_status)?
            .ok_or_else(|| Problem::new(StatusCode::NOT_FOUND, "not_found", "channel not found"));
    }
    Err(Problem::new(
        StatusCode::BAD_REQUEST,
        "missing_id",
        "name the channel id or key",
    ))
}

async fn status_json(
    state: &AppState,
    id: Uuid,
    cursor: Option<Uuid>,
    limit: i64,
) -> Result<Json<Value>, Problem> {
    let counts = state
        .store
        .channel_status_counts(id)
        .await
        .map_err(store_status)?;
    let rows = state
        .store
        .channel_status_page(id, cursor, limit)
        .await
        .map_err(store_status)?;
    let next = rows.last().map(|row| row.object_id);
    Ok(Json(json!({
        "published": counts.published,
        "incomplete": counts.incomplete,
        "removed": counts.removed,
        "total": counts.total,
        "objects": rows.iter().map(|row| json!({
            "object_id": row.object_id,
            "key": row.key,
            "status": row.status,
            "stale": row.stale,
            "missing": row.missing,
            "published_seq": row.published_seq,
            "published_version": row.published_version,
        })).collect::<Vec<_>>(),
        "next_cursor": if rows.len() as i64 >= limit.clamp(1, 200) { next } else { None },
    })))
}

async fn file_channel_proposal(
    state: &AppState,
    identity: &Identity,
    title: String,
    patch: Value,
) -> Result<Value, Problem> {
    let proposal_id = Uuid::now_v7();
    let row = braian_store::ProposalRow {
        id: Uuid::now_v7(),
        object_id: None,
        object_key: patch.get("name").and_then(Value::as_str).map(str::to_owned),
        type_key: Some("channel".into()),
        base_version: None,
        patch,
        status: "pending".into(),
        conflict: false,
        position: 0,
    };
    state
        .store
        .create_proposal(
            proposal_id,
            &title,
            crate::auth::suggestion_source(identity.kind),
            identity.actor.actor,
            identity.actor.on_behalf_of,
            false,
            &[row],
        )
        .await
        .map_err(store_status)?;
    Ok(json!({
        "proposal_id": proposal_id,
        "id": proposal_id,
        "needs_approval": true,
        "title": title,
    }))
}

fn parse_feed_cursor(cursor: Option<&str>) -> Result<(Option<i64>, Option<Uuid>), Problem> {
    let Some(cursor) = cursor.filter(|value| !value.is_empty()) else {
        return Ok((None, None));
    };
    let Some((seq, id)) = cursor.split_once(':') else {
        return Err(Problem::new(
            StatusCode::BAD_REQUEST,
            "invalid_cursor",
            "cursor is published_seq:object_id",
        ));
    };
    let seq = seq.parse::<i64>().map_err(|error| {
        Problem::new(StatusCode::BAD_REQUEST, "invalid_cursor", error.to_string())
    })?;
    let id = Uuid::parse_str(id).map_err(|error| {
        Problem::new(StatusCode::BAD_REQUEST, "invalid_cursor", error.to_string())
    })?;
    Ok((Some(seq), Some(id)))
}

fn uuid_field(args: &Value, key: &str) -> Option<Uuid> {
    args.get(key)
        .and_then(Value::as_str)
        .and_then(|value| Uuid::parse_str(value).ok())
}

fn channel_store_error(error: Error) -> Problem {
    match error {
        Error::UnknownEntity(message) if message.contains("assortment") => Problem::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "assortment_not_found",
            message,
        ),
        Error::UnknownEntity(message) => Problem::new(StatusCode::NOT_FOUND, "not_found", message),
        Error::Data(message) if message.contains("already exists") => {
            Problem::new(StatusCode::CONFLICT, "duplicate_key", message)
        }
        Error::Data(message) => Problem::new(StatusCode::UNPROCESSABLE_ENTITY, "channel", message),
        other => store_status(other),
    }
}
