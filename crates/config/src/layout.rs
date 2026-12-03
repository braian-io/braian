//! Layout documents shared with `apps/web/src/layout.ts`.
//!
//! [`LayoutDoc`] is the personal document (`id`, `title`, `layout`, and the
//! optional `focus`, `zoom`, and `createdBy`). A workspace row stores only the
//! [`LayoutNode`] tree. A workspace template stores view specs plus an optional
//! `layout` tree; that tree uses the same node type.
//!
//! Writes parse strictly. Reads of rows that were stored earlier stay on the
//! raw JSON. [`normalized_workspace_layout`] and
//! [`normalized_template_definition`] turn a legacy tree into the strict shape
//! so startup can write it back without rejecting the process.

use std::fmt;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

const MAX_DEPTH: u32 = 32;
const RATIO_TOLERANCE: f64 = 1e-3;

/// Why a layout write was rejected.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LayoutError {
    message: String,
}

impl LayoutError {
    fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }

    pub fn message(&self) -> &str {
        &self.message
    }
}

impl fmt::Display for LayoutError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for LayoutError {}

/// `horizontal` is side by side. `vertical` is stacked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum LayoutDir {
    Horizontal,
    Vertical,
}

/// Tiling node. A split carries `dir`, `ratios` and `children`. A tab group carries `views` and `active`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum LayoutNode {
    Split {
        dir: LayoutDir,
        ratios: Vec<f64>,
        children: Vec<LayoutNode>,
    },
    Tabs {
        views: Vec<String>,
        active: u32,
    },
}

/// Personal layout document. Field names match `LayoutDoc` in `apps/web/src/layout.ts`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LayoutDoc {
    pub id: String,
    pub title: String,
    pub layout: LayoutNode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focus: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zoom: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by: Option<String>,
}

/// JSON Schema for [`LayoutDoc`]. The committed copy is
/// `schemas/layout/layout-doc.schema.json`.
pub fn layout_doc_schema() -> schemars::Schema {
    schemars::schema_for!(LayoutDoc)
}

fn invalid(reason: impl AsRef<str>) -> LayoutError {
    LayoutError::new(format!("the layout is invalid: {}", reason.as_ref()))
}

fn template_invalid(error: LayoutError) -> LayoutError {
    LayoutError::new(error.message.replacen(
        "the layout is invalid:",
        "the workspace template layout is invalid:",
        1,
    ))
}

/// Strict workspace `layout` column: a layout tree, not the personal document.
pub fn validate_workspace_layout(value: &Value) -> Result<(), LayoutError> {
    let node: LayoutNode =
        serde_json::from_value(value.clone()).map_err(|error| invalid(error.to_string()))?;
    check_node(&node, 0).map_err(invalid)
}

/// Strict personal document. Unknown fields are rejected. `clientSavedAt` may
/// be an integer and is left for the caller to store unchanged.
pub fn validate_personal_layout(value: &Value) -> Result<(), LayoutError> {
    let Some(object) = value.as_object() else {
        return Err(invalid("the layout document must be an object"));
    };
    for key in object.keys() {
        match key.as_str() {
            "id" | "title" | "layout" | "focus" | "zoom" | "createdBy" | "clientSavedAt" => {}
            other => return Err(invalid(format!("unknown field `{other}`"))),
        }
    }
    if let Some(stamp) = object.get("clientSavedAt")
        && !stamp.is_null()
        && stamp.as_i64().is_none()
        && stamp.as_u64().is_none()
    {
        return Err(invalid("clientSavedAt must be an integer"));
    }
    let mut copy = object.clone();
    copy.remove("clientSavedAt");
    let doc: LayoutDoc =
        serde_json::from_value(Value::Object(copy)).map_err(|error| invalid(error.to_string()))?;
    if doc.id.is_empty() {
        return Err(invalid("id is empty"));
    }
    if doc.title.is_empty() {
        return Err(invalid("title is empty"));
    }
    check_node(&doc.layout, 0).map_err(invalid)
}

/// A template definition is view specs plus an optional layout tree.
/// A definition that is itself a layout tree is checked as that tree.
/// View specs without a layout stay valid.
pub fn validate_template_definition(value: &Value) -> Result<(), LayoutError> {
    let Some(object) = value.as_object() else {
        return Err(LayoutError::new(
            "workspace template definition must be a JSON object",
        ));
    };
    if let Some(layout) = object.get("layout") {
        return validate_workspace_layout(layout).map_err(template_invalid);
    }
    if looks_like_layout(value) {
        return validate_workspace_layout(value).map_err(template_invalid);
    }
    Ok(())
}

/// Strict tree, or `None` when the stored value should be left alone.
/// An empty object or JSON null becomes an empty tab group.
/// A legacy tree (`tabs` / `direction`) becomes the strict shape.
/// A value that cannot be read as a layout is left unchanged.
pub fn normalized_workspace_layout(value: &Value) -> Option<Value> {
    if validate_workspace_layout(value).is_ok() {
        return None;
    }
    if value.is_null() || value.as_object().is_some_and(Map::is_empty) {
        return Some(empty_tabs());
    }
    let node = lenient_node(value, 0)?;
    let normalized = normalize_node(node);
    let json = serde_json::to_value(&normalized).ok()?;
    validate_workspace_layout(&json).ok()?;
    Some(json)
}

/// Rewrites only a legacy `layout` field, or a definition that is itself a
/// legacy tree. View specs and every other field stay.
pub fn normalized_template_definition(value: &Value) -> Option<Value> {
    let object = value.as_object()?;
    if object.contains_key("views") || object.contains_key("layout") {
        let layout = object.get("layout")?;
        let next = normalized_workspace_layout(layout)?;
        if &next == layout {
            return None;
        }
        let mut copy = object.clone();
        copy.insert("layout".to_owned(), next);
        return Some(Value::Object(copy));
    }
    if looks_like_layout(value) {
        return normalized_workspace_layout(value);
    }
    None
}

fn looks_like_layout(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    matches!(
        object.get("type").and_then(Value::as_str),
        Some("tabs" | "split")
    ) || object.contains_key("tabs")
        || object.contains_key("direction")
        || object.contains_key("first")
}

fn empty_tabs() -> Value {
    serde_json::json!({ "type": "tabs", "views": [], "active": 0 })
}

fn check_node(node: &LayoutNode, depth: u32) -> Result<(), String> {
    if depth > MAX_DEPTH {
        return Err("the layout is nested too deeply".to_owned());
    }
    match node {
        LayoutNode::Tabs { views, active } => {
            if views.iter().any(String::is_empty) {
                return Err("a tab view id is empty".to_owned());
            }
            if views.is_empty() {
                if *active != 0 {
                    return Err("active must be 0 when there are no views".to_owned());
                }
            } else if *active as usize >= views.len() {
                return Err(format!("active {active} is outside the views"));
            }
            Ok(())
        }
        LayoutNode::Split {
            ratios, children, ..
        } => {
            if children.len() < 2 {
                return Err("a split needs at least two children".to_owned());
            }
            if ratios.len() != children.len() {
                return Err("ratios must have one number per child".to_owned());
            }
            if ratios
                .iter()
                .any(|ratio| !ratio.is_finite() || *ratio < 0.0)
            {
                return Err("ratios must be finite numbers that are zero or greater".to_owned());
            }
            let sum: f64 = ratios.iter().sum();
            if (sum - 1.0).abs() > RATIO_TOLERANCE {
                return Err("ratios must sum to 1".to_owned());
            }
            for child in children {
                check_node(child, depth + 1)?;
            }
            Ok(())
        }
    }
}

fn lenient_node(value: &Value, depth: u32) -> Option<LayoutNode> {
    if depth > MAX_DEPTH {
        return None;
    }
    let object = value.as_object()?;
    let kind = object.get("type").and_then(Value::as_str);
    if kind == Some("tabs") || object.contains_key("tabs") {
        return lenient_tabs(object);
    }
    if kind == Some("split")
        || matches!(
            object.get("direction").and_then(Value::as_str),
            Some("row" | "column")
        )
        || (object.contains_key("first") && object.contains_key("second"))
    {
        return lenient_split(object, depth);
    }
    None
}

fn lenient_tabs(object: &Map<String, Value>) -> Option<LayoutNode> {
    let source = object
        .get("views")
        .and_then(Value::as_array)
        .or_else(|| object.get("tabs").and_then(Value::as_array));
    let views = match source {
        Some(items) => items
            .iter()
            .filter_map(Value::as_str)
            .filter(|id| !id.is_empty())
            .map(str::to_owned)
            .collect::<Vec<_>>(),
        None if object.get("type").and_then(Value::as_str) == Some("tabs") => Vec::new(),
        None => return None,
    };
    let active = match object.get("active") {
        Some(Value::String(id)) => views.iter().position(|view| view == id).unwrap_or(0),
        Some(Value::Number(number)) => number.as_u64().unwrap_or(0) as usize,
        _ => 0,
    };
    let active = if views.is_empty() {
        0
    } else {
        active.min(views.len() - 1)
    };
    Some(LayoutNode::Tabs {
        views,
        active: u32::try_from(active).unwrap_or(0),
    })
}

fn lenient_split(object: &Map<String, Value>, depth: u32) -> Option<LayoutNode> {
    let dir = match object
        .get("dir")
        .and_then(Value::as_str)
        .or_else(|| object.get("direction").and_then(Value::as_str))
    {
        Some("horizontal" | "row") => LayoutDir::Horizontal,
        Some("vertical" | "column") => LayoutDir::Vertical,
        _ => return None,
    };
    if let Some(children) = object.get("children").and_then(Value::as_array) {
        let children = children
            .iter()
            .filter_map(|child| lenient_node(child, depth + 1))
            .collect::<Vec<_>>();
        if children.is_empty() {
            return None;
        }
        let ratios = object
            .get("ratios")
            .and_then(Value::as_array)
            .map(|items| items.iter().filter_map(Value::as_f64).collect::<Vec<_>>())
            .unwrap_or_default();
        return Some(LayoutNode::Split {
            dir,
            ratios,
            children,
        });
    }
    let first = lenient_node(object.get("first")?, depth + 1)?;
    let second = lenient_node(object.get("second")?, depth + 1)?;
    let ratio = object
        .get("ratio")
        .and_then(Value::as_f64)
        .filter(|ratio| ratio.is_finite())
        .unwrap_or(0.5);
    Some(LayoutNode::Split {
        dir,
        ratios: vec![ratio, 1.0 - ratio],
        children: vec![first, second],
    })
}

fn normalize_node(node: LayoutNode) -> LayoutNode {
    match node {
        LayoutNode::Tabs { views, active } => {
            let views = views
                .into_iter()
                .filter(|id| !id.is_empty())
                .collect::<Vec<_>>();
            let active = if views.is_empty() {
                0
            } else {
                active.min(u32::try_from(views.len() - 1).unwrap_or(0))
            };
            LayoutNode::Tabs { views, active }
        }
        LayoutNode::Split {
            dir,
            ratios,
            children,
        } => {
            let children = children.into_iter().map(normalize_node).collect::<Vec<_>>();
            if children.is_empty() {
                return LayoutNode::Tabs {
                    views: Vec::new(),
                    active: 0,
                };
            }
            if children.len() == 1 {
                let mut children = children;
                return children.remove(0);
            }
            LayoutNode::Split {
                dir,
                ratios: scale_ratios(&ratios, children.len()),
                children,
            }
        }
    }
}

fn scale_ratios(ratios: &[f64], len: usize) -> Vec<f64> {
    let usable = ratios.len() == len
        && ratios
            .iter()
            .all(|ratio| ratio.is_finite() && *ratio >= 0.0);
    let mut values = if usable {
        ratios.to_vec()
    } else {
        vec![1.0 / len as f64; len]
    };
    let sum: f64 = values.iter().sum();
    if sum <= 0.0 {
        values = vec![1.0 / len as f64; len];
    } else if (sum - 1.0).abs() > RATIO_TOLERANCE {
        for value in &mut values {
            *value /= sum;
        }
    }
    let last = values.len() - 1;
    let head: f64 = values[..last].iter().copied().sum();
    values[last] = (1.0 - head).max(0.0);
    values
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn example_round_trips_through_the_strict_document() {
        let raw: Value = serde_json::from_str(include_str!(
            "../../../schemas/layout/layout-doc.example.json"
        ))
        .expect("example json");
        let doc: LayoutDoc = serde_json::from_value(raw.clone()).expect("example is a LayoutDoc");
        validate_personal_layout(&raw).expect("example is strict");
        let again = serde_json::to_value(&doc).expect("serialize");
        assert_eq!(again, raw);
    }

    #[test]
    fn committed_layout_schema_matches_the_generated_one() {
        let generated = format!(
            "{}\n",
            serde_json::to_string_pretty(&layout_doc_schema()).expect("schema serializes")
        );
        let committed = include_str!("../../../schemas/layout/layout-doc.schema.json");
        assert_eq!(
            committed, generated,
            "schemas/layout/layout-doc.schema.json is stale. Run `cargo run -p braian-config --example layout_schema`."
        );
    }

    #[test]
    fn strict_layout_rejects_an_unknown_field_and_a_short_split() {
        let unknown = json!({ "type": "tabs", "views": ["a"], "active": 0, "note": true });
        let error = validate_workspace_layout(&unknown).expect_err("unknown field");
        assert!(error.message.contains("unknown field"), "{error}");

        let short = json!({
            "type": "split",
            "dir": "diagonal",
            "ratios": [1],
            "children": [{ "type": "tabs", "views": [], "active": 0 }]
        });
        let error = validate_workspace_layout(&short).expect_err("bad dir");
        assert!(
            error.message.starts_with("the layout is invalid:"),
            "{error}"
        );
    }

    #[test]
    fn personal_document_allows_the_client_clock_and_rejects_other_fields() {
        let doc = json!({
            "id": "ws",
            "title": "Products",
            "layout": { "type": "tabs", "views": ["v1"], "active": 0 },
            "focus": "v1",
            "clientSavedAt": 9_999_999_999_i64
        });
        validate_personal_layout(&doc).expect("clock is allowed");

        let extra = json!({
            "id": "ws",
            "title": "Products",
            "layout": { "type": "tabs", "views": ["v1"], "active": 0 },
            "note": "no"
        });
        let error = validate_personal_layout(&extra).expect_err("unknown field");
        assert!(error.message.contains("unknown field `note`"), "{error}");
    }

    #[test]
    fn legacy_shapes_normalize_and_a_views_template_is_left_alone() {
        let legacy = json!({
            "direction": "row",
            "ratio": 0.25,
            "label": "kept out of the tree",
            "first": { "tabs": ["a", ""], "active": "a" },
            "second": { "tabs": ["b"] }
        });
        let next = normalized_workspace_layout(&legacy).expect("legacy tree");
        validate_workspace_layout(&next).expect("normalized is strict");
        assert_eq!(next["type"], "split");
        assert_eq!(next["dir"], "horizontal");
        assert_eq!(next["children"][0]["views"], json!(["a"]));
        assert!(next.get("label").is_none());

        let views_only = json!({
            "views": [{ "type": "object_table", "title": "Suppliers" }]
        });
        validate_template_definition(&views_only).expect("views without a layout");
        assert!(normalized_template_definition(&views_only).is_none());

        let with_legacy = json!({
            "views": [{ "type": "object_table", "title": "Suppliers", "id": "main" }],
            "layout": { "tabs": ["main"], "active": "main" }
        });
        let rewritten = normalized_template_definition(&with_legacy).expect("layout field");
        assert_eq!(rewritten["views"][0]["title"], "Suppliers");
        validate_template_definition(&rewritten).expect("rewritten template");
        assert_eq!(rewritten["layout"]["type"], "tabs");
        assert_eq!(rewritten["layout"]["views"], json!(["main"]));
    }

    #[test]
    fn empty_and_unreadable_layouts_follow_the_write_back_rules() {
        let empty = normalized_workspace_layout(&json!({})).expect("empty object");
        assert_eq!(empty, empty_tabs());
        assert!(normalized_workspace_layout(&json!({ "note": true })).is_none());
        let bad = json!({ "layout": { "type": "nope" }, "views": [] });
        let error = validate_template_definition(&bad).expect_err("bad layout");
        assert!(
            error
                .message
                .contains("workspace template layout is invalid"),
            "{error}"
        );
    }
}
