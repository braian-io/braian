//! The signed-in person's activity across catalogs they can already list.

use std::collections::HashMap;

use axum::Json;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use braian_model::DefinitionSet;
use braian_store::{
    ActivityCursor, ActivityQuery, CatalogId, PrincipalId, activity_delta, clamp_limit,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

use crate::auth::{Auth, Identity, Role};
use crate::platform::require;
use crate::problem::{Problem, store_status};
use crate::state::AppState;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ActivityParams {
    /// Opaque cursor from the previous page's `next`.
    pub before: Option<String>,
    pub limit: Option<i64>,
    /// Comma-separated kinds: edit, link, proposal, create, delete, restore, model.
    pub kind: Option<String>,
    pub catalog: Option<String>,
    pub q: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub struct ActivityList {
    pub items: Vec<ActivityItem>,
    pub next: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub struct ActivityItem {
    pub id: String,
    pub at: String,
    pub kind: String,
    pub op: String,
    pub actor: String,
    pub on_behalf_of: Option<String>,
    pub catalog: ActivityCatalog,
    pub entity: ActivityEntity,
    pub delta: Vec<ActivityDelta>,
    pub proposal_id: Option<Uuid>,
    pub proposal_title: Option<String>,
    pub proposal_status: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub struct ActivityCatalog {
    pub id: Uuid,
    pub key: String,
    pub name: String,
}

#[derive(Serialize, ToSchema)]
pub struct ActivityEntity {
    pub kind: String,
    pub id: Option<Uuid>,
    pub key: Option<String>,
    pub name: Option<String>,
    pub deleted: bool,
    pub gone: bool,
}

#[derive(Serialize, ToSchema)]
pub struct ActivityDelta {
    pub field: String,
    pub before: String,
    pub after: String,
}

fn parse_time(raw: Option<&str>, field: &str) -> Result<Option<DateTime<Utc>>, Problem> {
    let Some(raw) = raw.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    DateTime::parse_from_rfc3339(raw)
        .map(|value| Some(value.with_timezone(&Utc)))
        .map_err(|_| {
            Problem::new(
                StatusCode::BAD_REQUEST,
                "invalid_time",
                format!("{field} must be an RFC 3339 timestamp"),
            )
        })
}

fn parse_kinds(raw: Option<&str>) -> Result<Vec<String>, Problem> {
    let Some(raw) = raw.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(Vec::new());
    };
    let mut kinds = Vec::new();
    for part in raw.split(',') {
        let kind = part.trim();
        if kind.is_empty() {
            continue;
        }
        if !matches!(
            kind,
            "edit" | "link" | "proposal" | "create" | "delete" | "restore" | "model"
        ) {
            return Err(Problem::new(
                StatusCode::BAD_REQUEST,
                "invalid_kind",
                "kind must be edit, link, proposal, create, delete, restore, or model",
            ));
        }
        if !kinds.iter().any(|item| item == kind) {
            kinds.push(kind.to_owned());
        }
    }
    Ok(kinds)
}

/// The person this request acts for. An agent token reads that person's activity.
pub fn activity_principal(identity: &Identity) -> PrincipalId {
    identity.actor.on_behalf_of.unwrap_or(identity.actor.actor)
}

pub fn activity_query(
    identity: &Identity,
    params: &ActivityParams,
) -> Result<ActivityQuery, Problem> {
    let before = match params
        .before
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        Some(raw) => Some(ActivityCursor::parse(raw).ok_or_else(|| {
            Problem::new(
                StatusCode::BAD_REQUEST,
                "invalid_cursor",
                "before must be a cursor from a previous activity page",
            )
        })?),
        None => None,
    };
    Ok(ActivityQuery {
        principal: activity_principal(identity).as_uuid(),
        catalog_key: params.catalog.clone(),
        kinds: parse_kinds(params.kind.as_deref())?,
        q: params.q.clone(),
        from: parse_time(params.from.as_deref(), "from")?,
        to: parse_time(params.to.as_deref(), "to")?,
        before,
        limit: clamp_limit(params.limit),
    })
}

pub fn activity_list(page: braian_store::ActivityPage) -> ActivityList {
    ActivityList {
        items: page.items.into_iter().map(item_view).collect(),
        next: page.next.map(|cursor| cursor.encode()),
    }
}

fn item_view(entry: braian_store::ActivityEntry) -> ActivityItem {
    let actor = entry
        .actor_handle
        .clone()
        .unwrap_or_else(|| entry.actor.to_string());
    let entity_kind = if entry.proposal_id.is_some() {
        "proposal"
    } else if entry.op == "definitions" {
        "model"
    } else if entry.is_link {
        "link"
    } else if entry.object_id.is_some() {
        "object"
    } else {
        "model"
    };
    ActivityItem {
        id: entry.id,
        at: entry.at.to_rfc3339(),
        kind: entry.kind,
        op: entry.op,
        actor,
        on_behalf_of: entry.behalf_handle,
        catalog: ActivityCatalog {
            id: entry.catalog_id,
            key: entry.catalog_key,
            name: entry.catalog_name,
        },
        entity: ActivityEntity {
            kind: entity_kind.into(),
            id: entry.object_id.or(entry.proposal_id),
            key: entry.object_key,
            name: entry.object_name.or(entry.proposal_title.clone()),
            deleted: entry.object_deleted,
            gone: entry.object_gone,
        },
        delta: activity_delta(entry.diff.as_ref())
            .into_iter()
            .map(|(field, before, after)| ActivityDelta {
                field,
                before,
                after,
            })
            .collect(),
        proposal_id: entry.proposal_id,
        proposal_title: entry.proposal_title,
        proposal_status: entry.proposal_status,
    }
}

#[utoipa::path(
    get,
    path = "/v1/activity",
    tag = "platform",
    params(ActivityParams),
    responses(
        (status = 200, description = "The caller's activity", body = ActivityList),
        (status = 400, description = "Invalid cursor, kind, or time", body = crate::problem::Problem)
    ),
    security(("bearer" = []))
)]
pub async fn list_activity(
    State(state): State<AppState>,
    Auth(identity): Auth,
    Query(params): Query<ActivityParams>,
) -> Result<Json<ActivityList>, Problem> {
    require(&identity, Role::Viewer)?;
    if let Some(key) = params
        .catalog
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        state
            .store
            .require_catalog(key)
            .await
            .map_err(store_status)?;
    }
    let query = activity_query(&identity, &params)?;
    let page = state
        .store
        .list_activity(&query)
        .await
        .map_err(store_status)?;
    let mut list = activity_list(page);
    resolve_activity_fields(&state, &mut list).await;
    Ok(Json(list))
}

async fn resolve_activity_fields(state: &AppState, list: &mut ActivityList) {
    let mut defs_by_catalog: HashMap<Uuid, Option<DefinitionSet>> = HashMap::new();
    for item in &mut list.items {
        let catalog_id = item.catalog.id;
        if let std::collections::hash_map::Entry::Vacant(entry) = defs_by_catalog.entry(catalog_id)
        {
            let store = state.store.with_catalog(CatalogId::from_uuid(catalog_id));
            let defs = state
                .models
                .get(&store)
                .await
                .ok()
                .map(|cached| cached.defs.clone());
            entry.insert(defs);
        }
        let defs = defs_by_catalog
            .get(&catalog_id)
            .and_then(|defs| defs.as_ref());
        for line in &mut item.delta {
            line.field = activity_field_label(defs, &line.field);
            line.before = activity_value_text(defs, &line.before);
            line.after = activity_value_text(defs, &line.after);
        }
        if item.delta.len() > 1 && item.delta.iter().all(|line| line.field == "Updated field") {
            for line in &mut item.delta {
                line.field = "Multiple fields".into();
            }
        }
        if item.delta.len() > 1 && item.delta.iter().all(|line| line.field == "Group") {
            for line in &mut item.delta {
                line.field = "Multiple fields".into();
            }
        }
        if item.delta.is_empty() && matches!(item.kind.as_str(), "edit" | "link") {
            item.delta.push(ActivityDelta {
                field: "Updated field".into(),
                before: String::new(),
                after: String::new(),
            });
        }
    }
}

fn activity_field_label(defs: Option<&DefinitionSet>, field: &str) -> String {
    if field == "$groups" || field.starts_with("$groups:") {
        return "Group".into();
    }
    if let Some(defs) = defs {
        if let Ok(id) = Uuid::parse_str(field)
            && let Some(attribute) = defs.attributes.iter().find(|item| item.id.as_uuid() == id)
        {
            return attribute_label(attribute);
        }
        if let Some(attribute) = defs
            .attributes
            .iter()
            .find(|item| item.key.eq_ignore_ascii_case(field))
        {
            return attribute_label(attribute);
        }
    }
    if Uuid::parse_str(field).is_ok() {
        return "Updated field".into();
    }
    field.to_owned()
}

fn attribute_label(attribute: &braian_model::Attribute) -> String {
    localized_label(&attribute.labels, &attribute.key)
}

fn localized_label(
    labels: &std::collections::BTreeMap<braian_model::LanguageTag, String>,
    fallback: &str,
) -> String {
    labels
        .iter()
        .find(|(tag, text)| tag.as_str() == "en" && !text.is_empty())
        .or_else(|| labels.iter().find(|(_, text)| !text.is_empty()))
        .map(|(_, text)| text.clone())
        .unwrap_or_else(|| fallback.to_owned())
}

fn activity_value_text(defs: Option<&DefinitionSet>, raw: &str) -> String {
    if raw.is_empty() {
        return String::new();
    }
    let value = parse_delta_value(raw);
    activity_value_display(defs, &value)
}

fn parse_delta_value(raw: &str) -> serde_json::Value {
    let trimmed = raw.trim();
    if (trimmed.starts_with('{') || trimmed.starts_with('['))
        && let Ok(value) = serde_json::from_str(trimmed)
    {
        return value;
    }
    serde_json::Value::String(raw.to_owned())
}

fn activity_value_display(defs: Option<&DefinitionSet>, value: &serde_json::Value) -> String {
    match value {
        serde_json::Value::Null => String::new(),
        serde_json::Value::String(text) => {
            if let Some(defs) = defs
                && let Some(label) = group_label(defs, text)
            {
                return label;
            }
            if Uuid::parse_str(text).is_ok() {
                return String::new();
            }
            text.clone()
        }
        serde_json::Value::Number(number) => number.to_string(),
        serde_json::Value::Bool(flag) => flag.to_string(),
        serde_json::Value::Array(items) => items
            .iter()
            .map(|item| activity_value_display(defs, item))
            .filter(|text| !text.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        serde_json::Value::Object(map) => {
            if let Some(text) = map
                .get("en")
                .or_else(|| map.get("sv"))
                .or_else(|| map.get("de"))
                .and_then(|value| value.as_str())
            {
                return text.to_owned();
            }
            if let Some(inner) = map.get("value") {
                let unit = map.get("unit").and_then(|unit| unit.as_str()).unwrap_or("");
                let core = activity_value_display(defs, inner);
                if unit.is_empty() {
                    return core;
                }
                return format!("{core} {unit}").trim().to_owned();
            }
            if map.contains_key("min") || map.contains_key("max") {
                let unit = map.get("unit").and_then(|unit| unit.as_str()).unwrap_or("");
                let min = map
                    .get("min")
                    .map(|value| activity_value_display(defs, value))
                    .unwrap_or_default();
                let max = map
                    .get("max")
                    .map(|value| activity_value_display(defs, value))
                    .unwrap_or_default();
                let range = format!("{min}–{max}");
                if unit.is_empty() {
                    return range;
                }
                return format!("{range} {unit}");
            }
            map.values()
                .find_map(|inner| {
                    let text = activity_value_display(defs, inner);
                    (!text.is_empty()).then_some(text)
                })
                .unwrap_or_default()
        }
    }
}

fn group_label(defs: &DefinitionSet, id: &str) -> Option<String> {
    let Ok(uuid) = Uuid::parse_str(id) else {
        return None;
    };
    for structure in &defs.structures {
        for group in &structure.groups {
            if group.id.as_uuid() == uuid {
                return Some(localized_label(&group.labels, &group.key));
            }
        }
    }
    None
}

#[cfg(test)]
mod value_tests {
    use super::{activity_value_display, parse_delta_value};
    use serde_json::json;

    #[test]
    fn activity_value_unwraps_localized_and_scalar_wrappers() {
        assert_eq!(
            activity_value_display(None, &json!({"en": "Mature cheddar"})),
            "Mature cheddar"
        );
        assert_eq!(activity_value_display(None, &json!({"value": "7"})), "7");
        assert_eq!(
            activity_value_display(None, &json!({"value": 0, "unit": "kg"})),
            "0 kg"
        );
        assert_eq!(activity_value_display(None, &json!(null)), "");
    }

    #[test]
    fn activity_value_parses_json_strings() {
        let raw = r#"{"en":"Mature cheddar (test)"}"#;
        assert_eq!(
            activity_value_display(None, &parse_delta_value(raw)),
            "Mature cheddar (test)"
        );
    }
}
