//! HTTP API in front of the store.
//!
//! `Problem` is the response body, so handlers return it by value.
#![allow(clippy::result_large_err)]
//!
//! Definitions can be written one entity at a time or imported as a whole set.
//! Objects are created, patched, read and deleted with validation always on.

mod activity;
mod agent_runs;
mod attribute_catalog;
mod auth;
mod bulk_gate;
mod catalogs;
mod channels;
mod column_prefs;
mod config;
mod definitions;
mod deletes;
mod export;
mod feedback;
mod headers;
mod http_schema;
pub mod import;
mod keys;
mod link_type_validate;
mod links;
mod model_draft;
mod model_proposal;
mod objects;
mod openapi_paths;
mod path_values;
mod platform;
mod problem;
mod review;
mod state;
mod structures;
mod trash;
mod view_share;
mod wire;
mod workspace_templates;

use axum::Json;
use axum::extract::{DefaultBodyLimit, Request, State};
use axum::http::{StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post, put};
use braian_store::Store;
use serde::Serialize;
use utoipa::ToSchema;

use crate::auth::{Auth, Identity, identities_from};

pub use crate::auth::{
    IdentitySpec, hash_password, parse_dev_tokens, random_token, token_hash, verify_password,
};
pub use crate::feedback::check_feedback_config;
#[doc(hidden)]
pub use crate::platform::stored_principal_cannot_approve_discard_or_delete;
pub use crate::state::AppState;

const BODY_LIMIT: usize = 32 * 1024 * 1024;

/// Router for one process. `identities` come from [`identities_from`].
pub fn router(store: Store, identities: Vec<Identity>) -> axum::Router {
    into_router(AppState::new(store, identities, None))
}

pub fn into_router(state: AppState) -> axum::Router {
    let scoped = state.clone();
    let inner = build_router(state);
    axum::Router::new()
        .fallback_service(inner)
        .layer(middleware::from_fn_with_state(scoped, scope_catalog))
}

fn build_router(state: AppState) -> axum::Router {
    import::spawn_janitor(state.clone());
    let limited = axum::Router::new()
        .route("/healthz", get(health))
        .route("/v1/me", get(me))
        .route("/v1/openapi.json", get(openapi_json))
        .route("/v1/definitions", get(definitions::get_definitions))
        .route("/v1/config/export", get(config::export_config))
        .route("/v1/config/schema", get(config::get_config_schema))
        .route("/v1/config/plan", post(config::plan_config))
        .route("/v1/config/apply", post(config::apply_config))
        .route("/v1/attributes", post(definitions::post_attribute))
        .route(
            "/v1/attributes/{id}",
            get(definitions::get_attribute)
                .put(definitions::put_attribute)
                .delete(definitions::delete_attribute_route),
        )
        .route("/v1/types", post(definitions::post_type))
        .route(
            "/v1/types/{id}",
            get(definitions::get_type)
                .put(definitions::put_type)
                .delete(definitions::delete_type_route),
        )
        .route(
            "/v1/types/{id}/structures",
            put(definitions::put_type_structures),
        )
        .route("/v1/types/{id}/unplaced", get(definitions::unplaced_count))
        .route(
            "/v1/types/{id}/attribute-paths",
            get(definitions::attribute_paths),
        )
        .route("/v1/structures", post(definitions::post_structure))
        .route(
            "/v1/structures:create",
            post(structures::create_structure_route),
        )
        .route(
            "/v1/structures/{id}",
            get(definitions::get_structure)
                .put(definitions::put_structure)
                .patch(structures::rename_structure_route)
                .delete(definitions::delete_structure_route),
        )
        .route(
            "/v1/structures/{id}/usage",
            get(structures::structure_usage),
        )
        .route("/v1/structures/{id}/groups", post(structures::post_group))
        .route(
            "/v1/structures/{id}/groups/{group}",
            patch(structures::rename_group_route).delete(structures::delete_group_route),
        )
        .route(
            "/v1/structures/{id}/groups/{group}/parent",
            post(structures::move_group_route),
        )
        .route(
            "/v1/structures/{id}/groups/{group}/usage",
            get(structures::group_usage),
        )
        .route("/v1/unit-families", post(definitions::post_unit_family))
        .route(
            "/v1/unit-families/{id}",
            get(definitions::get_unit_family)
                .put(definitions::put_unit_family)
                .delete(definitions::delete_unit_family_route),
        )
        .route("/v1/languages", put(definitions::put_languages))
        .route(
            "/v1/workspace-templates",
            get(workspace_templates::list_workspace_templates),
        )
        .route(
            "/v1/catalogs",
            get(catalogs::list_catalogs).post(catalogs::post_catalog),
        )
        .route("/v1/catalogs/{key}", get(catalogs::get_catalog))
        .route("/v1/infer", post(catalogs::infer_model))
        .route("/v1/resolve/{kind}/{id_or_key}", get(keys::resolve_ref))
        .route("/v1/model/keys", post(keys::rename_key))
        .route("/v1/links", get(links::list_links).post(links::post_link))
        .route(
            "/v1/links/{id}",
            patch(links::patch_link).delete(links::delete_link),
        )
        .route("/v1/link-types", post(links::post_link_type))
        .route(
            "/v1/link-types/{key}",
            patch(links::patch_link_type).delete(links::delete_link_type),
        )
        .route("/v1/objects", post(objects::create_object))
        .route("/v1/objects:batchGet", post(objects::batch_get))
        .route("/v1/objects:pathValues", post(path_values::path_values))
        .route(
            "/v1/objects/{id}",
            get(objects::get_object)
                .patch(objects::patch_object)
                .delete(objects::delete_object),
        )
        .route("/v1/objects/{id}/changes", get(objects::object_changes))
        .route("/v1/objects/{id}/channels", get(channels::object_channels))
        .route(
            "/v1/channels",
            get(channels::list_channels).post(channels::post_channel),
        )
        .route(
            "/v1/channels/{id}",
            get(channels::get_channel)
                .put(channels::put_channel)
                .delete(channels::delete_channel),
        )
        .route("/v1/channels/{id}/status", get(channels::channel_status))
        .route(
            "/v1/channels/{id}/evaluate",
            post(channels::evaluate_channel),
        )
        .route("/v1/channels/{key}/feed", get(channels::channel_feed))
        .route("/v1/activity", get(activity::list_activity))
        .route("/v1/trash", get(trash::list_trash))
        .route("/v1/trash/{kind}/{id}/undelete", post(trash::undelete))
        .route("/v1/trash/{kind}/{id}/purge", post(trash::purge))
        .merge(model_draft::routes())
        .merge(feedback::routes())
        .merge(platform::routes())
        .merge(agent_runs::routes())
        .merge(import::routes())
        .layer(DefaultBodyLimit::max(BODY_LIMIT));
    let upload = axum::Router::new()
        .route("/v1/imports", post(import::upload))
        .layer(DefaultBodyLimit::max(1024 * 1024 * 1024));
    upload
        .merge(limited)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            track_interactive,
        ))
        .with_state(state)
}

/// Routes that read or write catalog data count as interactive.
///
/// Health checks, the OpenAPI document, the long-lived SSE stream and the
/// bulk submission itself do not. Counting the stream would pause every
/// import for as long as a browser tab stayed open.
pub(crate) fn counts_as_interactive(path: &str) -> bool {
    if matches!(
        path,
        "/healthz" | "/v1/openapi.json" | "/v1/stream" | "/v1/bulk"
    ) {
        return false;
    }
    // Queuing an import save only reserves the bulk gate. The job runs on the
    // bulk lane and must not look like an interactive request while it waits.
    if let Some(rest) = path.strip_prefix("/v1/imports/")
        && rest.ends_with("/save")
    {
        return false;
    }
    true
}

/// `/v1/catalogs/{key}/...` rewrites to `/v1/...` and scopes the request.
/// An object route without a catalog prefix uses the object's own catalog.
async fn scope_catalog(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Response {
    let path = request.uri().path().to_owned();
    if let Some((key, tail)) = catalog_prefix(&path) {
        let catalog = match state.store.catalog_by_key(&key).await {
            Ok(Some(catalog)) => catalog,
            Ok(None) => {
                return crate::problem::Problem::new(
                    StatusCode::NOT_FOUND,
                    "catalog_not_found",
                    key,
                )
                .into_response();
            }
            Err(error) => return crate::problem::store_status(error).into_response(),
        };
        let rewritten = if tail.is_empty() {
            "/v1".to_owned()
        } else {
            format!("/v1/{tail}")
        };
        *request.uri_mut() = rewrite_uri(request.uri(), &rewritten);
        return braian_store::Store::scope_catalog(catalog.id, next.run(request)).await;
    }
    if let Some(id) = object_id_in(&path)
        && let Ok(Some(catalog)) = state.store.object_catalog(id).await
    {
        return braian_store::Store::scope_catalog(catalog, next.run(request)).await;
    }
    // A proposal id follows the catalog stamped at insert. A `/v1/catalogs/{key}`
    // prefix is resolved above, so naming another catalog still cannot reach it.
    if let Some(id) = proposal_id_in(&path)
        && let Ok(Some(catalog)) = state.store.proposal_catalog(id).await
    {
        return braian_store::Store::scope_catalog(catalog, next.run(request)).await;
    }
    if data_route_needs_catalog(&path) {
        return crate::problem::Problem::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "catalog_required",
            "name a catalog with /v1/catalogs/{key}/... . Object routes that name an id stay unscoped and use that object's catalog.",
        )
        .into_response();
    }
    next.run(request).await
}

/// List, create, search, import and definition routes have no reserved catalog.
///
/// `/v1/catalogs` itself is catalog administration. `/v1/objects/{id}` follows
/// the object. Everything else in this list must be `/v1/catalogs/{key}/...`.
pub fn data_route_needs_catalog(path: &str) -> bool {
    if path.starts_with("/v1/catalogs") {
        return false;
    }
    if object_id_in(path).is_some() {
        return false;
    }
    const PREFIXES: &[&str] = &[
        "/v1/objects",
        "/v1/definitions",
        "/v1/attributes",
        "/v1/types",
        "/v1/structures",
        "/v1/unit-families",
        "/v1/languages",
        "/v1/value-lists",
        "/v1/links",
        "/v1/link-types",
        "/v1/imports",
        "/v1/import-mappings",
        "/v1/search",
        "/v1/infer",
        "/v1/export",
        "/v1/exports",
        "/v1/bulk",
        "/v1/model",
        "/v1/trash",
        "/v1/channels",
    ];
    PREFIXES.iter().any(|prefix| {
        path == *prefix
            || path.starts_with(&format!("{prefix}/"))
            || path.starts_with(&format!("{prefix}:"))
    })
}

/// Test and CLI helper: prefix a data path with the installation catalog key.
pub fn scoped_data_path(path: &str) -> String {
    let (path_only, query) = match path.split_once('?') {
        Some((path_only, query)) => (path_only, Some(query)),
        None => (path, None),
    };
    let scoped = if data_route_needs_catalog(path_only) {
        format!("/v1/catalogs/master{}", path_only.trim_start_matches("/v1"))
    } else {
        path_only.to_owned()
    };
    match query {
        Some(query) => format!("{scoped}?{query}"),
        None => scoped,
    }
}

fn catalog_prefix(path: &str) -> Option<(String, String)> {
    let rest = path.strip_prefix("/v1/catalogs/")?;
    let (key, tail) = rest.split_once('/')?;
    if key.is_empty()
        || !key
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return None;
    }
    Some((key.to_owned(), tail.to_owned()))
}

fn object_id_in(path: &str) -> Option<uuid::Uuid> {
    let rest = path.strip_prefix("/v1/objects/")?;
    let id = rest.split('/').next()?;
    uuid::Uuid::parse_str(id).ok()
}

fn proposal_id_in(path: &str) -> Option<uuid::Uuid> {
    let rest = path.strip_prefix("/v1/proposals/")?;
    let id = rest.split('/').next()?;
    uuid::Uuid::parse_str(id).ok()
}

fn rewrite_uri(uri: &Uri, path: &str) -> Uri {
    let mut parts = uri.clone().into_parts();
    let query = uri
        .query()
        .map(|query| format!("?{query}"))
        .unwrap_or_default();
    parts.path_and_query = Some(
        format!("{path}{query}")
            .parse()
            .unwrap_or_else(|_| path.parse().expect("path")),
    );
    Uri::from_parts(parts).unwrap_or_else(|_| uri.clone())
}

async fn track_interactive(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> Response {
    if !counts_as_interactive(request.uri().path()) {
        return next.run(request).await;
    }
    let _guard = state.store.enter_interactive();
    next.run(request).await
}

pub async fn identities(store: &Store, raw: &str) -> Result<Vec<Identity>, braian_store::Error> {
    identities_from(store, raw).await
}

#[utoipa::path(
    get,
    path = "/healthz",
    tag = "meta",
    responses((status = 204, description = "The process is up"))
)]
async fn health() -> StatusCode {
    StatusCode::NO_CONTENT
}

#[derive(Serialize, ToSchema)]
struct Me {
    handle: String,
    /// Login email when known; otherwise the same as handle.
    email: String,
    /// Display name when known; otherwise the same as handle.
    display_name: String,
    kind: String,
    role: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    on_behalf_of: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    user_id: Option<uuid::Uuid>,
    feedback: bool,
}

#[utoipa::path(
    get,
    path = "/v1/me",
    tag = "meta",
    responses(
        (status = 200, description = "The token's principal", body = Me),
        (status = 401, description = "Missing or unknown token", body = crate::problem::Problem)
    ),
    security(("bearer" = []))
)]
async fn me(Auth(identity): Auth) -> Json<Me> {
    let email = identity
        .email
        .clone()
        .unwrap_or_else(|| identity.handle.clone());
    let display_name = identity
        .display_name
        .clone()
        .unwrap_or_else(|| identity.handle.clone());
    Json(Me {
        handle: identity.handle,
        email,
        display_name,
        kind: identity.kind.as_str().to_owned(),
        role: identity.role.as_str().to_owned(),
        on_behalf_of: identity.behalf_handle,
        user_id: identity.user_id,
        feedback: crate::feedback::available_for(identity.role),
    })
}

#[utoipa::path(
    get,
    path = "/v1/openapi.json",
    tag = "meta",
    responses((status = 200, description = "This OpenAPI document"))
)]
async fn openapi_json(State(_state): State<AppState>) -> impl IntoResponse {
    Json(crate::openapi::spec())
}

pub fn openapi_spec() -> utoipa::openapi::OpenApi {
    crate::openapi::spec()
}

#[cfg(test)]
mod tests {
    use super::counts_as_interactive;

    #[test]
    fn catalog_routes_count_and_long_lived_ones_do_not() {
        assert!(counts_as_interactive("/v1/objects/abc"));
        assert!(counts_as_interactive("/v1/search"));
        assert!(!counts_as_interactive("/healthz"));
        assert!(!counts_as_interactive("/v1/openapi.json"));
        assert!(!counts_as_interactive("/v1/stream"));
        assert!(!counts_as_interactive("/v1/bulk"));
        assert!(!counts_as_interactive(
            "/v1/imports/00000000-0000-0000-0000-000000000000/save"
        ));
        assert!(counts_as_interactive(
            "/v1/imports/00000000-0000-0000-0000-000000000000"
        ));
        assert!(counts_as_interactive(
            "/v1/imports/00000000-0000-0000-0000-000000000000/approve"
        ));
    }
}

mod openapi;
