use std::collections::{BTreeMap, HashMap};

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use braian_model::{Object, ObjectId, Uuid, ValidationError};
use braian_store::{
    Conflict, Error, ObjectOp, ObjectProjection, PrincipalId, PrincipalKind, ProposalRow,
    StoredObject, WriteReceipt,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use crate::auth::{Auth, Identity};
use crate::headers::{etag, if_match, require_if_match};
use crate::problem::{ConflictBody, Problem, store_status};
use crate::state::{AppState, CachedModel};
use crate::wire::{
    WireGroupPatch, WireGroupSet, create_values, groups_to_wire, object_id, patch_from_wire,
    resolve_group, resolve_structure, resolve_type, type_key, values_to_wire,
};

#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateObject {
    pub id: Option<Uuid>,
    #[serde(rename = "type")]
    pub object_type: String,
    #[serde(default)]
    pub groups: BTreeMap<String, WireGroupSet>,
    #[serde(default)]
    #[schema(value_type = crate::http_schema::FreeObject)]
    pub values: BTreeMap<String, Value>,
}

/// How many ids one batch read accepts.
pub const BATCH_GET_LIMIT: usize = 200;

#[derive(Debug, Deserialize, ToSchema)]
pub struct BatchGetRequest {
    pub ids: Vec<Uuid>,
    /// Defaults to loading groups. They are small and decide which values apply.
    #[serde(default)]
    pub groups: Option<bool>,
    /// Defaults to false. `fields` or `parts` load those value documents anyway.
    #[serde(default)]
    pub values: Option<bool>,
    /// Storage part names, such as `sv#0`.
    #[serde(default)]
    pub parts: Option<Vec<String>>,
    /// Attribute keys. The server maps them to the parts that store them.
    #[serde(default)]
    pub fields: Option<Vec<String>>,
    /// Limits localized `fields` to these language tags.
    #[serde(default)]
    pub languages: Option<Vec<String>>,
    #[serde(default)]
    pub include: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct BatchGetResponse {
    pub objects: Vec<ObjectResponse>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PatchObject {
    #[serde(default)]
    #[schema(value_type = crate::http_schema::FreeObject)]
    pub values: BTreeMap<String, Value>,
    #[serde(default)]
    pub groups: BTreeMap<String, WireGroupPatch>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ObjectResponse {
    pub id: Uuid,
    #[serde(rename = "type")]
    pub object_type: String,
    pub groups: BTreeMap<String, WireGroupSet>,
    #[schema(value_type = crate::http_schema::FreeObject)]
    pub values: BTreeMap<String, Value>,
    pub version: u64,
    pub seq: i64,
    pub model_revision: u64,
    pub warnings: Vec<ValidationError>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_by: Option<UpdatedBy>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub links: Vec<crate::links::LinkSide>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<crate::http_schema::FreeObject>)]
    pub owners: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<crate::http_schema::FreeObject>)]
    pub origin: Option<Value>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct UpdatedBy {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct DeletedResponse {
    pub version: u64,
    pub seq: i64,
}

/// A write that was filed for a person to accept. Nothing was saved.
#[derive(Debug, Serialize, ToSchema)]
pub struct Suggestion {
    pub proposal_id: Uuid,
    pub needs_approval: bool,
    pub source: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ChangeResponse {
    pub seq: i64,
    pub at: String,
    pub version: Option<u64>,
    pub op: String,
    pub actor: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on_behalf_of: Option<String>,
    /// `agent` when the actor wrote for a person, `import` for an integration.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub via: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = crate::http_schema::FreeObject)]
    pub diff: Option<Value>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct IncludeQuery {
    pub(crate) include: Option<String>,
    pub(crate) allow_deleted: Option<bool>,
}

#[utoipa::path(
    post,
    path = "/v1/objects",
    tag = "objects",
    request_body(content = CreateObject),
    responses(
        (status = 200, description = "Created object", body = ObjectResponse),
        (status = 202, description = "Filed as a suggestion. An agent or import does not save.", body = Suggestion),
        (status = 409, description = "Duplicate key", body = crate::problem::Problem),
        (status = 422, description = "Validation failed", body = crate::problem::Problem)
    ),
    security(("bearer" = []))
)]
pub async fn create_object(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Json(body): Json<CreateObject>,
) -> Result<Response, Problem> {
    let cached = state.models.get(&state.store).await?;
    let type_id = resolve_type(&cached.model, &body.object_type)?;
    let mut groups = braian_model::Memberships::new();
    for (structure, group) in &body.groups {
        let structure = resolve_structure(&cached.model, &cached.defs, structure)?;
        for key in group.keys() {
            groups.insert(structure, resolve_group(&cached.defs, structure, &key)?);
        }
    }
    let mut values = create_values(&cached.model, &body.values)?;
    braian_model::apply_defaults(&cached.defs, type_id, &mut values);
    let object = Object {
        id: object_id(body.id)?,
        type_id,
        model_revision: cached.revision,
        groups,
        values,
    };
    let errors = cached.model.validate(&object);
    if !errors.is_empty() && !source_accepts_invalid(&state).await {
        return Err(Problem::validation(errors, Vec::new()));
    }
    catalog_is_editable(&state, &identity).await?;
    if !identity.may_commit() {
        return file_suggestion(
            &state,
            &identity,
            SuggestionDraft {
                title: "Create object",
                object_id: None,
                object_key: wire_key(&cached.model, &body.object_type, &body.values),
                type_key: Some(body.object_type.clone()),
                base_version: None,
                patch: serde_json::json!({ "values": body.values, "groups": body.groups }),
            },
        )
        .await;
    }
    let receipt = state
        .store
        .write_batch(&identity.actor, vec![ObjectOp::Create(object.clone())])
        .await
        .map_err(store_status)?;
    let stored = StoredObject {
        key: String::new(),
        version: version_of(&receipt, object.id),
        deleted_at: None,
        object,
    };
    note_write(
        &state,
        "create",
        stored.object.id.as_uuid(),
        stored.version,
        receipt.last_seq,
        &body.object_type,
    );
    Ok(object_response(
        &state,
        &cached,
        &stored,
        receipt.last_seq,
        false,
        true,
        None,
    )
    .await)
}

#[utoipa::path(
    get,
    path = "/v1/objects/{id}",
    tag = "objects",
    params(
        ("id" = Uuid, Path, description = "Object id"),
        ("include" = Option<String>, Query, description = "Pass `inapplicable` to include values that no longer apply"),
        ("allow_deleted" = Option<bool>, Query, description = "When true, returns a soft-deleted object for Trash detail")
    ),
    responses(
        (status = 200, description = "Object", body = ObjectResponse),
        (status = 404, description = "Not found", body = crate::problem::Problem),
        (status = 410, description = "Deleted", body = crate::problem::Problem)
    ),
    security(("bearer" = []))
)]
pub async fn get_object(
    State(state): State<AppState>,
    Auth(_): Auth,
    Path(id): Path<Uuid>,
    Query(query): Query<IncludeQuery>,
) -> Result<Response, Problem> {
    let cached = state.models.get(&state.store).await?;
    let id = ObjectId::from_uuid(id);
    let stored = load_object(&state, id, query.allow_deleted == Some(true)).await?;
    let seq = state.store.latest_seq(id).await.map_err(store_status)?;
    Ok(object_response(
        &state,
        &cached,
        &stored,
        seq,
        includes_inapplicable(&query),
        true,
        query.include.as_deref(),
    )
    .await)
}

#[utoipa::path(
    post,
    path = "/v1/objects:batchGet",
    tag = "objects",
    request_body(content = BatchGetRequest),
    responses(
        (status = 200, description = "Objects in request order. Missing and deleted ids are omitted.", body = BatchGetResponse),
        (status = 400, description = "Too many ids", body = crate::problem::Problem),
        (status = 422, description = "Unknown field", body = crate::problem::Problem)
    ),
    security(("bearer" = []))
)]
pub async fn batch_get(
    State(state): State<AppState>,
    Auth(_): Auth,
    Json(body): Json<BatchGetRequest>,
) -> Result<Json<BatchGetResponse>, Problem> {
    if body.ids.len() > BATCH_GET_LIMIT {
        return Err(Problem::new(
            StatusCode::BAD_REQUEST,
            "batch_too_large",
            format!("batch get accepts at most {BATCH_GET_LIMIT} ids"),
        ));
    }
    let cached = state.models.get(&state.store).await?;
    let projection = projection_for(&state, &cached, &body).await?;
    let full_values = projection.values && projection.parts.is_none();
    let ids: Vec<ObjectId> = body.ids.iter().copied().map(ObjectId::from_uuid).collect();
    let loaded = state
        .store
        .get_objects_projected(&ids, &projection)
        .await
        .map_err(store_status)?;
    let seqs = state.store.latest_seqs(&ids).await.map_err(store_status)?;
    let audits = state
        .store
        .object_audits(&ids)
        .await
        .map_err(store_status)?;
    let audits: HashMap<_, _> = audits.into_iter().map(|audit| (audit.id, audit)).collect();
    let include = includes_inapplicable_text(body.include.as_deref());
    let mut objects = Vec::with_capacity(loaded.len());
    for stored in loaded {
        if stored.deleted_at.is_some() {
            continue;
        }
        let seq = seqs.get(&stored.object.id).copied().unwrap_or(0);
        objects.push(object_body(ObjectBody {
            cached: &cached,
            stored: &stored,
            seq,
            include_inapplicable: include,
            validate: full_values,
            audit: audits.get(&stored.object.id),
            links: Vec::new(),
            owners: None,
            origin: None,
        }));
    }
    Ok(Json(BatchGetResponse { objects }))
}

#[utoipa::path(
    patch,
    path = "/v1/objects/{id}",
    tag = "objects",
    params(
        ("id" = Uuid, Path, description = "Object id"),
        ("If-Match" = u64, Header, description = "Object version the edit started from")
    ),
    request_body(content = PatchObject),
    responses(
        (status = 200, description = "Updated object", body = ObjectResponse),
        (status = 202, description = "Filed as a suggestion. An agent or import does not save.", body = Suggestion),
        (status = 409, description = "Conflict", body = crate::problem::Problem),
        (status = 412, description = "If-Match does not match the stored version", body = crate::problem::Problem),
        (status = 422, description = "Validation failed", body = crate::problem::Problem),
        (status = 428, description = "If-Match is required", body = crate::problem::Problem)
    ),
    security(("bearer" = []))
)]
pub async fn patch_object(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(body): Json<PatchObject>,
) -> Result<Response, Problem> {
    let base = require_if_match(&headers)?;
    let id = ObjectId::from_uuid(id);
    for _ in 0..3 {
        let cached = state.models.get(&state.store).await?;
        let stored = load_object(&state, id, false).await?;
        let patch = patch_from_wire(&cached.model, &cached.defs, &body.values, &body.groups)?;
        let report = cached.model.validate_patch(&stored.object, &patch);
        if !report.errors.is_empty() && !source_accepts_invalid(&state).await {
            return Err(Problem::validation(report.errors, report.warnings));
        }
        catalog_is_editable(&state, &identity).await?;
        reject_owned_fields(&state, &identity, id, &body.values).await?;
        if !identity.may_commit() {
            return file_suggestion(
                &state,
                &identity,
                SuggestionDraft {
                    title: "Edit object",
                    object_id: Some(id.as_uuid()),
                    object_key: Some(stored.key.clone()),
                    type_key: Some(type_key(&cached.defs, stored.object.type_id)),
                    base_version: Some(i64::try_from(base).unwrap_or(i64::MAX)),
                    patch: serde_json::json!({ "values": body.values, "groups": body.groups }),
                },
            )
            .await;
        }
        match state
            .store
            .write_batch(
                &identity.actor,
                vec![ObjectOp::Update {
                    id,
                    patch: patch.clone(),
                    base_version: base,
                    read_version: stored.version,
                }],
            )
            .await
        {
            Ok(receipt) => {
                let mut object = stored.object;
                braian_model::apply_object_patch(&mut object, &patch);
                let stored = StoredObject {
                    key: String::new(),
                    version: version_of(&receipt, id),
                    deleted_at: None,
                    object,
                };
                note_write(
                    &state,
                    "update",
                    id.as_uuid(),
                    stored.version,
                    receipt.last_seq,
                    &type_key(&cached.defs, stored.object.type_id),
                );
                crate::agent_runs::note_object_edited(&state, &identity, id, &body.values, None)
                    .await;
                return Ok(object_response(
                    &state,
                    &cached,
                    &stored,
                    receipt.last_seq,
                    false,
                    true,
                    None,
                )
                .await);
            }
            Err(Error::StaleRead { .. }) => continue,
            Err(Error::Conflict {
                current_version,
                conflicts,
            }) => {
                let mut problem =
                    conflict_problem(&state, &cached, current_version, conflicts).await;
                // If-Match failed: the caller named a version that is no longer current.
                problem.status = StatusCode::PRECONDITION_FAILED.as_u16();
                problem.title = StatusCode::PRECONDITION_FAILED
                    .canonical_reason()
                    .unwrap_or("Precondition Failed")
                    .to_owned();
                return Err(problem);
            }
            Err(error) => return Err(store_status(error)),
        }
    }
    Err(Problem::new(
        StatusCode::CONFLICT,
        "stale_read",
        "the object changed while the write was being checked",
    ))
}

#[utoipa::path(
    delete,
    path = "/v1/objects/{id}",
    tag = "objects",
    params(
        ("id" = Uuid, Path, description = "Object id"),
        ("dry_run" = Option<bool>, Query, description = "Return the consequence analysis and change nothing"),
        ("If-Match" = Option<u64>, Header, description = "When set, any newer change is a conflict")
    ),
    responses(
        (status = 200, description = "Deleted, or the consequence analysis when dry_run is set", body = DeletedResponse),
        (status = 403, description = "An agent or import cannot delete", body = crate::problem::Problem),
        (status = 409, description = "Conflict", body = crate::problem::Problem),
        (status = 410, description = "Already deleted", body = crate::problem::Problem)
    ),
    security(("bearer" = []))
)]
pub async fn delete_object(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Path(id): Path<Uuid>,
    Query(query): Query<crate::deletes::DryRun>,
    headers: HeaderMap,
) -> Result<Response, Problem> {
    if !identity.may_commit() {
        return Err(crate::auth::delete_forbidden());
    }
    let id = ObjectId::from_uuid(id);
    if query.dry_run {
        let stored = load_object(&state, id, false).await?;
        // A cascade-deleted link is a link, not another object: count the
        // object itself and the live link rows it takes with it.
        let (links, _link_objects) = state
            .store
            .link_delete_counts(id)
            .await
            .map_err(store_status)?;
        let objects = 1;
        let sentence = format!(
            "Removes {objects} {} and {links} {}",
            plural(objects, "object"),
            plural(links, "link")
        );
        let report = crate::deletes::ConsequenceReport {
            objects,
            links,
            values: 0,
            selections: 0,
            destructive: true,
            confirm_name: stored.key,
            sentence,
            detail: Vec::new(),
        };
        return Ok(Json(report).into_response());
    }
    let base = if_match(&headers)?;
    let receipt = match state
        .store
        .write_batch(
            &identity.actor,
            vec![ObjectOp::Delete {
                id,
                base_version: base,
            }],
        )
        .await
    {
        Ok(receipt) => receipt,
        Err(Error::Conflict {
            current_version,
            conflicts,
        }) => {
            let cached = state.models.get(&state.store).await?;
            return Err(conflict_problem(&state, &cached, current_version, conflicts).await);
        }
        Err(error) => return Err(store_status(error)),
    };
    let version = version_of(&receipt, id);
    note_write(
        &state,
        "delete",
        id.as_uuid(),
        version,
        receipt.last_seq,
        "",
    );
    Ok(Json(DeletedResponse {
        version,
        seq: receipt.last_seq,
    })
    .into_response())
}

fn plural(count: i64, noun: &str) -> String {
    if count == 1 {
        noun.to_owned()
    } else {
        format!("{noun}s")
    }
}

/// Business key shown on a create suggestion.
///
/// The name comes from the type's key attribute. `number` is only used when
/// that type is not in the model.
fn wire_key(
    model: &braian_rules::CompiledModel,
    type_key: &str,
    values: &BTreeMap<String, Value>,
) -> Option<String> {
    match model.type_id(type_key) {
        Some(type_id) => {
            let attribute_id = model.key_attribute(type_id)?;
            let name = model.attribute(attribute_id)?.key.as_str();
            values.get(name).and_then(Value::as_str).map(str::to_owned)
        }
        None => values
            .get("number")
            .and_then(Value::as_str)
            .map(str::to_owned),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suggestion_key_follows_the_type_key_attribute() {
        let defs: braian_model::DefinitionSet =
            serde_json::from_str(include_str!("../../server/demo/definitions.json"))
                .expect("demo definitions");
        let model = braian_rules::CompiledModel::compile(&defs).expect("compile");
        let values = BTreeMap::from([
            ("number".into(), Value::String("ART-1".into())),
            ("sku".into(), Value::String("OLD".into())),
        ]);
        assert_eq!(
            wire_key(&model, "article", &values).as_deref(),
            Some("ART-1")
        );
        let only_old = BTreeMap::from([("sku".into(), Value::String("OLD".into()))]);
        assert_eq!(wire_key(&model, "article", &only_old), None);
        assert_eq!(wire_key(&model, "missing", &only_old), None);
        let numbered = BTreeMap::from([("number".into(), Value::String("ART-9".into()))]);
        assert_eq!(
            wire_key(&model, "missing", &numbered).as_deref(),
            Some("ART-9")
        );
    }
}

pub(crate) struct SuggestionDraft {
    pub(crate) title: &'static str,
    pub(crate) object_id: Option<Uuid>,
    pub(crate) object_key: Option<String>,
    pub(crate) type_key: Option<String>,
    pub(crate) base_version: Option<i64>,
    pub(crate) patch: Value,
}

pub(crate) async fn file_suggestion(
    state: &AppState,
    identity: &Identity,
    draft: SuggestionDraft,
) -> Result<Response, Problem> {
    let id = Uuid::now_v7();
    let source = crate::auth::suggestion_source(identity.kind);
    let row = ProposalRow {
        id: Uuid::now_v7(),
        object_id: draft.object_id,
        object_key: draft.object_key,
        type_key: draft.type_key,
        base_version: draft.base_version,
        patch: draft.patch,
        status: "pending".into(),
        conflict: false,
        position: 0,
    };
    state
        .store
        .create_proposal(
            id,
            draft.title,
            source,
            identity.actor.actor,
            identity.actor.on_behalf_of,
            false,
            &[row],
        )
        .await
        .map_err(store_status)?;
    Ok((
        StatusCode::ACCEPTED,
        Json(Suggestion {
            proposal_id: id,
            needs_approval: true,
            source: source.to_owned(),
        }),
    )
        .into_response())
}

pub(crate) fn note_write(
    state: &AppState,
    op: &str,
    id: Uuid,
    version: u64,
    seq: i64,
    type_key: &str,
) {
    state.emit(serde_json::json!({
        "seq": seq,
        "op": op,
        "object_id": id,
        "version": version,
        "type": type_key,
    }));
    state.index_after_commit(id, seq);
}

#[utoipa::path(
    get,
    path = "/v1/objects/{id}/changes",
    tag = "objects",
    params(("id" = Uuid, Path, description = "Object id")),
    responses((status = 200, description = "Change log", body = Vec<ChangeResponse>)),
    security(("bearer" = []))
)]
pub async fn object_changes(
    State(state): State<AppState>,
    Auth(_): Auth,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<ChangeResponse>>, Problem> {
    let id = ObjectId::from_uuid(id);
    let stored = state.store.get_object(id).await.map_err(store_status)?;
    if stored.is_none() {
        return Err(store_status(Error::NotFound(id)));
    }
    let rows = state.store.changes_for(id).await.map_err(store_status)?;
    let mut ids = Vec::new();
    for row in &rows {
        ids.push(row.actor);
        if let Some(id) = row.on_behalf_of {
            ids.push(id);
        }
    }
    ids.sort_by_key(|id| id.as_uuid());
    ids.dedup();
    let names = principal_labels(&state, &ids).await?;
    let mut changes = Vec::with_capacity(rows.len());
    for row in rows {
        let actor_face = names.get(&row.actor);
        let behalf = row.on_behalf_of.and_then(|id| names.get(&id));
        let via = if behalf.is_some() {
            Some("agent".to_owned())
        } else if actor_face.is_some_and(|face| face.kind == PrincipalKind::Integration) {
            Some("import".to_owned())
        } else {
            None
        };
        changes.push(ChangeResponse {
            seq: row.seq,
            at: row.at.to_rfc3339(),
            version: row.version,
            op: row.op.as_str().to_owned(),
            actor: principal_label(&names, row.actor),
            on_behalf_of: behalf.map(|face| face.label.clone()),
            via,
            diff: row.diff,
        });
    }
    Ok(Json(changes))
}

pub(crate) async fn object_response(
    state: &AppState,
    cached: &CachedModel,
    stored: &StoredObject,
    seq: i64,
    include_inapplicable: bool,
    validate: bool,
    include: Option<&str>,
) -> Response {
    let audit = state
        .store
        .object_audits(&[stored.object.id])
        .await
        .ok()
        .and_then(|rows| rows.into_iter().next());
    let links = crate::links::load_sides(state, &cached.defs, stored.object.id)
        .await
        .unwrap_or_else(|_| Vec::new());
    let owners = if include_has(include, "owners") {
        owner_map(state, stored.object.id).await.ok()
    } else {
        None
    };
    let origin = if include_has(include, "origin") {
        state
            .store
            .latest_origin(stored.object.id.as_uuid())
            .await
            .ok()
            .flatten()
    } else {
        None
    };
    let body = object_body(ObjectBody {
        cached,
        stored,
        seq,
        include_inapplicable,
        validate,
        audit: audit.as_ref(),
        links,
        owners,
        origin,
    });
    (
        StatusCode::OK,
        [(header::ETAG, etag(stored.version))],
        Json(body),
    )
        .into_response()
}

/// Source catalogs keep the row the upstream sent. Rule failures become warnings.
async fn source_accepts_invalid(state: &AppState) -> bool {
    let Ok(Some(catalog)) = state.store.catalog_by_id(state.store.catalog_id()).await else {
        return false;
    };
    catalog.kind == braian_store::CatalogKind::Source
}

/// A person cannot change an attribute a linked profile owns. Merge can.
async fn reject_owned_fields(
    state: &AppState,
    identity: &Identity,
    id: ObjectId,
    values: &BTreeMap<String, Value>,
) -> Result<(), Problem> {
    if values.is_empty() || identity.actor.source == "merge" {
        return Ok(());
    }
    let rules = state.store.ownership_rules().await.map_err(store_status)?;
    let Some(list) = rules.as_array() else {
        return Ok(());
    };
    let linked = state
        .store
        .linked_profile_keys(id.as_uuid())
        .await
        .map_err(store_status)?;
    let linked_ref: Vec<&str> = linked.iter().map(String::as_str).collect();
    for attribute in values.keys() {
        for rule in list {
            let Ok(parsed) = serde_json::from_value::<braian_merge::OwnershipRule>(rule.clone())
            else {
                continue;
            };
            if &parsed.attribute != attribute {
                continue;
            }
            if let Some(owner) = braian_merge::owner(&parsed, &linked_ref) {
                return Err(Problem::new(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "owned_by_source",
                    format!("{attribute} is owned by {owner}"),
                ));
            }
        }
    }
    Ok(())
}

/// A catalog that is not editable rejects a person's manual edit.
/// Import and merge set their own actor source and are allowed through.
async fn catalog_is_editable(
    state: &AppState,
    identity: &crate::auth::Identity,
) -> Result<(), Problem> {
    let Ok(Some(catalog)) = state.store.catalog_by_id(state.store.catalog_id()).await else {
        return Ok(());
    };
    if catalog.editable {
        return Ok(());
    }
    let source = identity.actor.source.as_str();
    if source == "import" || source == "merge" {
        return Ok(());
    }
    Err(Problem::new(
        StatusCode::UNPROCESSABLE_ENTITY,
        "catalog_locked",
        format!("catalog {} is not editable", catalog.key),
    ))
}

pub(crate) async fn load_object(
    state: &AppState,
    id: ObjectId,
    allow_deleted: bool,
) -> Result<StoredObject, Problem> {
    match state.store.get_object(id).await.map_err(store_status)? {
        Some(stored) if stored.deleted_at.is_some() && !allow_deleted => {
            Err(store_status(Error::Deleted(id)))
        }
        Some(stored) => Ok(stored),
        None => Err(store_status(Error::NotFound(id))),
    }
}

struct ObjectBody<'a> {
    cached: &'a CachedModel,
    stored: &'a StoredObject,
    seq: i64,
    include_inapplicable: bool,
    validate: bool,
    audit: Option<&'a braian_store::ObjectAudit>,
    links: Vec<crate::links::LinkSide>,
    owners: Option<Value>,
    origin: Option<Value>,
}

fn object_body(body: ObjectBody<'_>) -> ObjectResponse {
    let ObjectBody {
        cached,
        stored,
        seq,
        include_inapplicable,
        validate,
        audit,
        links,
        owners,
        origin,
    } = body;
    let applicable = cached
        .model
        .applicable_ids(stored.object.type_id, &stored.object.groups)
        .unwrap_or_default();
    // A partial projection is missing attributes on purpose. Validating it
    // would report those gaps as if the stored object were incomplete.
    let warnings = if validate {
        cached.model.validate(&stored.object)
    } else {
        Vec::new()
    };
    ObjectResponse {
        id: stored.object.id.as_uuid(),
        object_type: type_key(&cached.defs, stored.object.type_id),
        groups: groups_to_wire(&cached.defs, &stored.object.groups),
        values: values_to_wire(
            &cached.model,
            &applicable,
            &stored.object.values,
            include_inapplicable,
        ),
        version: stored.version,
        seq,
        model_revision: stored.object.model_revision,
        warnings,
        created_at: audit.map(|audit| audit.created_at.to_rfc3339()),
        updated_at: audit.map(|audit| audit.updated_at.to_rfc3339()),
        updated_by: audit.and_then(|audit| {
            Some(UpdatedBy {
                id: audit.updated_by?.as_uuid(),
                name: audit.updated_by_name.clone()?,
                kind: audit.updated_by_kind?.as_str().to_owned(),
            })
        }),
        links,
        owners,
        origin,
    }
}

fn include_has(include: Option<&str>, name: &str) -> bool {
    include.is_some_and(|value| value.split(',').any(|item| item.trim() == name))
}

async fn owner_map(state: &AppState, id: ObjectId) -> Result<Value, Problem> {
    let rules = state.store.ownership_rules().await.map_err(store_status)?;
    let linked = state
        .store
        .linked_profile_keys(id.as_uuid())
        .await
        .map_err(store_status)?;
    let linked_ref: Vec<&str> = linked.iter().map(String::as_str).collect();
    let mut owners = serde_json::Map::new();
    if let Some(list) = rules.as_array() {
        for rule in list {
            let Ok(parsed) = serde_json::from_value::<braian_merge::OwnershipRule>(rule.clone())
            else {
                continue;
            };
            let attribute = parsed.attribute.clone();
            if let Some(owner) = braian_merge::owner(&parsed, &linked_ref) {
                owners.insert(attribute, Value::String(owner.to_owned()));
            }
        }
    }
    Ok(Value::Object(owners))
}

async fn projection_for(
    state: &AppState,
    cached: &CachedModel,
    body: &BatchGetRequest,
) -> Result<ObjectProjection, Problem> {
    let groups = body.groups.unwrap_or(true);
    if let Some(parts) = &body.parts {
        return Ok(ObjectProjection {
            groups,
            values: true,
            parts: Some(parts.clone()),
        });
    }
    if let Some(fields) = &body.fields
        && !fields.is_empty()
    {
        let mut ids = Vec::with_capacity(fields.len());
        for field in fields {
            ids.push(crate::wire::resolve_attribute(&cached.model, field)?);
        }
        let parts = state
            .store
            .parts_for_attributes(&ids, body.languages.as_deref())
            .await
            .map_err(store_status)?;
        return Ok(ObjectProjection {
            groups,
            values: true,
            parts: Some(parts),
        });
    }
    Ok(ObjectProjection {
        groups,
        values: body.values.unwrap_or(false),
        parts: None,
    })
}

pub(crate) fn version_of(receipt: &WriteReceipt, id: ObjectId) -> u64 {
    receipt
        .versions
        .iter()
        .find(|(object, _)| *object == id)
        .map(|(_, version)| *version)
        .unwrap_or(0)
}

fn includes_inapplicable(query: &IncludeQuery) -> bool {
    includes_inapplicable_text(query.include.as_deref())
}

fn includes_inapplicable_text(include: Option<&str>) -> bool {
    include.is_some_and(|value| value.split(',').any(|item| item.trim() == "inapplicable"))
}

pub(crate) async fn conflict_problem(
    state: &AppState,
    cached: &CachedModel,
    current_version: u64,
    conflicts: Vec<Conflict>,
) -> Problem {
    let mut ids = Vec::new();
    for conflict in &conflicts {
        ids.push(conflict.actor);
        if let Some(id) = conflict.on_behalf_of {
            ids.push(id);
        }
    }
    ids.sort_by_key(|id| id.as_uuid());
    ids.dedup();
    let names = principal_labels(state, &ids).await.unwrap_or_default();
    let mut body = Vec::with_capacity(conflicts.len());
    for conflict in conflicts {
        let actor = principal_label(&names, conflict.actor);
        let on_behalf_of = conflict.on_behalf_of.map(|id| principal_label(&names, id));
        body.push(ConflictBody {
            attribute: conflict.attribute.map(|id| {
                cached
                    .model
                    .attribute(id)
                    .map(|attribute| attribute.key.clone())
                    .unwrap_or_else(|| id.as_uuid().to_string())
            }),
            language: conflict.language.map(|tag| tag.to_string()),
            structure: conflict.structure.map(|id| {
                cached
                    .defs
                    .structures
                    .iter()
                    .find(|structure| structure.id == id)
                    .map(|structure| structure.key.clone())
                    .unwrap_or_else(|| id.as_uuid().to_string())
            }),
            version: conflict.version,
            actor,
            on_behalf_of,
            current: conflict.current,
        });
    }
    let mut problem = Problem::new(
        StatusCode::CONFLICT,
        "conflict",
        "the edit overlaps a newer change",
    );
    problem.current_version = Some(current_version);
    problem.conflicts = body;
    problem
}

struct PrincipalFace {
    label: String,
    kind: PrincipalKind,
}

async fn principal_labels(
    state: &AppState,
    ids: &[PrincipalId],
) -> Result<HashMap<PrincipalId, PrincipalFace>, Problem> {
    let mut names = HashMap::new();
    for record in state.store.principals(ids).await.map_err(store_status)? {
        let id = record.id;
        names.insert(
            id,
            PrincipalFace {
                label: record.handle.clone().unwrap_or_else(|| id.to_string()),
                kind: record.kind,
            },
        );
    }
    Ok(names)
}

fn principal_label(names: &HashMap<PrincipalId, PrincipalFace>, id: PrincipalId) -> String {
    names
        .get(&id)
        .map(|face| face.label.clone())
        .unwrap_or_else(|| id.to_string())
}
