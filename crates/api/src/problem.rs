use std::collections::BTreeMap;

use axum::Json;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use braian_model::ValidationError;
use braian_rules::DefinitionError;
use braian_store::Error as StoreError;
use serde::Serialize;
use utoipa::ToSchema;

/// One overlapping edit, named with keys where the model still has them.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ConflictBody {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attribute: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub structure: Option<String>,
    pub version: u64,
    pub actor: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on_behalf_of: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = crate::http_schema::FreeObject)]
    pub current: Option<serde_json::Value>,
}

/// `application/problem+json` body. Callers branch on `code`.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Problem {
    #[serde(rename = "type")]
    pub kind: String,
    pub title: String,
    pub status: u16,
    pub code: String,
    pub detail: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub errors: Vec<ValidationError>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<ValidationError>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_version: Option<u64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub conflicts: Vec<ConflictBody>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub definition_errors: Vec<String>,
    /// Objects that block a structure or group delete.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u64>,
    /// Interpolation values for the client (`type`, `attribute`, `max`, `min`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, String>,
}

impl Problem {
    pub fn new(status: StatusCode, code: &str, detail: impl Into<String>) -> Self {
        Self {
            kind: "about:blank".into(),
            title: status.canonical_reason().unwrap_or("error").to_owned(),
            status: status.as_u16(),
            code: code.to_owned(),
            detail: detail.into(),
            errors: Vec::new(),
            warnings: Vec::new(),
            current_version: None,
            conflicts: Vec::new(),
            definition_errors: Vec::new(),
            count: None,
            params: BTreeMap::new(),
        }
    }

    pub fn with_param(mut self, key: &str, value: impl Into<String>) -> Self {
        self.params.insert(key.to_owned(), value.into());
        self
    }

    pub fn occupied(code: &str, detail: impl Into<String>, count: u64) -> Self {
        let mut problem = Self::new(StatusCode::UNPROCESSABLE_ENTITY, code, detail);
        problem.count = Some(count);
        problem
    }

    pub fn unauthorized() -> Self {
        Self::new(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "missing or unknown token",
        )
    }

    pub fn validation(errors: Vec<ValidationError>, warnings: Vec<ValidationError>) -> Self {
        let mut problem = Self::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_object",
            "the write failed validation",
        );
        problem.errors = errors;
        problem.warnings = warnings;
        problem
    }

    pub fn definitions(errors: Vec<DefinitionError>) -> Self {
        let mut problem = Self::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_definitions",
            "the definition set does not compile",
        );
        problem.definition_errors = errors.into_iter().map(|error| error.message).collect();
        problem
    }
}

pub(crate) fn bad_body(detail: impl Into<String>) -> Problem {
    Problem::new(StatusCode::BAD_REQUEST, "bad_body", detail)
}

/// Default a missing page size, then keep it inside `1..=max`.
pub(crate) fn clamp_limit(limit: Option<i64>, default: i64, max: i64) -> i64 {
    limit.unwrap_or(default).clamp(1, max)
}

impl IntoResponse for Problem {
    fn into_response(self) -> Response {
        let status = StatusCode::from_u16(self.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        let mut response = (status, Json(self)).into_response();
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/problem+json"),
        );
        // A cached 410 would keep a restored object "deleted" after a reload.
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        response
    }
}

pub fn store_status(error: StoreError) -> Problem {
    match error {
        StoreError::NotFound(id) => {
            Problem::new(StatusCode::NOT_FOUND, "not_found", id.to_string())
        }
        StoreError::Deleted(id) => Problem::new(StatusCode::GONE, "deleted", id.to_string()),
        StoreError::RestoreBlocked(message) => {
            Problem::new(StatusCode::CONFLICT, "restore_blocked", message)
        }
        StoreError::UnknownEntity(message) => {
            Problem::new(StatusCode::NOT_FOUND, "not_found", message)
        }
        StoreError::LinkRejected(message) => {
            Problem::new(StatusCode::UNPROCESSABLE_ENTITY, "link_rejected", message)
        }
        StoreError::LinkCardinality(message) => {
            Problem::new(StatusCode::CONFLICT, "link_cardinality", message)
        }
        StoreError::DuplicateKey { type_id, key } => Problem::new(
            StatusCode::CONFLICT,
            "duplicate_key",
            format!("key {key} already exists for type {type_id}"),
        ),
        StoreError::BaseAhead { current_version } => {
            let mut problem = Problem::new(
                StatusCode::CONFLICT,
                "base_ahead",
                "base version is newer than the stored object",
            );
            problem.current_version = Some(current_version);
            problem
        }
        StoreError::BadRevision { current, got } => Problem::new(
            StatusCode::CONFLICT,
            "revision_conflict",
            format!("definition revision {got} does not follow {current}"),
        ),
        StoreError::NoDefinitions => Problem::new(
            StatusCode::NOT_FOUND,
            "no_definitions",
            "no definitions stored",
        ),
        StoreError::CatalogNotFound(key) => {
            Problem::new(StatusCode::NOT_FOUND, "catalog_not_found", key)
        }
        StoreError::CatalogExists(key) => Problem::new(StatusCode::CONFLICT, "catalog_exists", key),
        StoreError::CatalogInUse { key, detail } => Problem::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "catalog_in_use",
            format!("catalog {key} is in use: {detail}"),
        ),
        StoreError::BadKey(id) => Problem::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "bad_key",
            format!("object {id} has no string key"),
        ),
        StoreError::UnknownType(id) => Problem::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "unknown_type",
            id.to_string(),
        )
        .with_param("type", id.to_string()),
        StoreError::UnknownTypeKey(key) => Problem::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "unknown_type",
            format!("unknown type {key}"),
        )
        .with_param("type", key),
        StoreError::CatalogType { bound, got } => Problem::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "catalog_type",
            format!(
                "catalog is bound to {bound}, not {got}. Link objects may still be stored in the from-catalog."
            ),
        ),
        StoreError::AgentRequiresBehalf(id) => Problem::new(
            StatusCode::FORBIDDEN,
            "agent_requires_behalf",
            format!("agent {id} requires on_behalf_of"),
        ),
        StoreError::ProposalNotFound(_) => {
            Problem::new(StatusCode::NOT_FOUND, "not_found", "proposal")
        }
        StoreError::ProposalTransition { from, to, .. } => Problem::new(
            StatusCode::CONFLICT,
            "invalid_transition",
            format!("a proposal cannot move from {from} to {to}"),
        ),
        StoreError::ProposalBusy(_) => Problem::new(
            StatusCode::CONFLICT,
            "conflict",
            "this proposal is already being applied",
        ),
        StoreError::ProposalClaimLost(_) => Problem::new(
            StatusCode::CONFLICT,
            "claim_lost",
            "this proposal is no longer held",
        ),
        other => {
            tracing::error!(error = %other, "store request failed");
            Problem::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "the request could not be completed",
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::clamp_limit;

    #[test]
    fn clamp_limit_defaults_and_bounds_the_page_size() {
        assert_eq!(clamp_limit(None, 50, 200), 50);
        assert_eq!(clamp_limit(Some(0), 50, 200), 1);
        assert_eq!(clamp_limit(Some(500), 50, 200), 200);
        assert_eq!(clamp_limit(Some(75), 50, 200), 75);
    }
}
