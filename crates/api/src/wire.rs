use std::collections::{BTreeMap, BTreeSet};

use braian_model::{
    AttributeId, DefinitionSet, GroupChange, GroupId, Memberships, ObjectId, ObjectPatch,
    StructureId, TypeId, ValuePatch,
};
use braian_rules::CompiledModel;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use crate::problem::Problem;

pub fn resolve_attribute(model: &CompiledModel, token: &str) -> Result<AttributeId, Problem> {
    if let Ok(id) = Uuid::parse_str(token) {
        let attribute = AttributeId::from_uuid(id);
        if model.attribute(attribute).is_some() {
            return Ok(attribute);
        }
        return Err(unknown("attribute", token));
    }
    model
        .attribute_by_key(token)
        .map(|attribute| attribute.id)
        .ok_or_else(|| unknown("attribute", token))
}

pub fn resolve_type(model: &CompiledModel, token: &str) -> Result<TypeId, Problem> {
    if let Ok(id) = Uuid::parse_str(token) {
        let type_id = TypeId::from_uuid(id);
        if model.key_attribute(type_id).is_some() {
            return Ok(type_id);
        }
        return Err(unknown("type", token));
    }
    model.type_id(token).ok_or_else(|| unknown("type", token))
}

pub fn resolve_structure(
    model: &CompiledModel,
    defs: &DefinitionSet,
    token: &str,
) -> Result<StructureId, Problem> {
    if let Ok(id) = Uuid::parse_str(token) {
        let structure = StructureId::from_uuid(id);
        if defs.structures.iter().any(|item| item.id == structure) {
            return Ok(structure);
        }
        return Err(unknown("structure", token));
    }
    model
        .structure_id(token)
        .ok_or_else(|| unknown("structure", token))
}

pub fn resolve_group(
    defs: &DefinitionSet,
    structure: StructureId,
    token: &str,
) -> Result<GroupId, Problem> {
    let Some(structure) = defs.structures.iter().find(|item| item.id == structure) else {
        return Err(unknown("structure", &structure.to_string()));
    };
    if let Ok(id) = Uuid::parse_str(token) {
        let group = GroupId::from_uuid(id);
        if structure.groups.iter().any(|item| item.id == group) {
            return Ok(group);
        }
        return Err(unknown("group", token));
    }
    structure
        .groups
        .iter()
        .find(|group| group.key == token)
        .map(|group| group.id)
        .ok_or_else(|| unknown("group", token))
}

pub fn object_id(given: Option<Uuid>) -> Result<ObjectId, Problem> {
    match given {
        None => Ok(ObjectId::from_uuid(Uuid::now_v7())),
        Some(id) if id.get_version_num() == 7 => Ok(ObjectId::from_uuid(id)),
        Some(id) => Err(Problem::new(
            axum::http::StatusCode::BAD_REQUEST,
            "invalid_id",
            format!("object id {id} must be a UUIDv7"),
        )),
    }
}

pub(crate) fn parse_object_id(text: &str) -> Result<ObjectId, Problem> {
    Uuid::parse_str(text)
        .map(ObjectId::from_uuid)
        .map_err(|error| {
            Problem::new(
                axum::http::StatusCode::BAD_REQUEST,
                "invalid_id",
                error.to_string(),
            )
        })
}

/// Full values for a create. `null` omits the attribute. A null language is omitted.
pub fn create_values(
    model: &CompiledModel,
    values: &BTreeMap<String, Value>,
) -> Result<BTreeMap<AttributeId, Value>, Problem> {
    let mut stored = BTreeMap::new();
    for (token, value) in values {
        if value.is_null() {
            continue;
        }
        let id = resolve_attribute(model, token)?;
        let attribute = model
            .attribute(id)
            .ok_or_else(|| unknown("attribute", token))?;
        let value = if attribute.language_dependent {
            strip_null_languages(value)
        } else {
            value.clone()
        };
        stored.insert(id, value);
    }
    Ok(stored)
}

pub fn patch_from_wire(
    model: &CompiledModel,
    defs: &DefinitionSet,
    values: &BTreeMap<String, Value>,
    groups: &BTreeMap<String, WireGroupPatch>,
) -> Result<ObjectPatch, Problem> {
    let mut attributes = BTreeMap::new();
    let mut parts: BTreeMap<AttributeId, Map<String, Value>> = BTreeMap::new();
    for (token, value) in values {
        if token.contains('>') || token.contains('.') {
            let path = braian_model::parse_path_text(token, defs, None).map_err(|message| {
                Problem::new(
                    axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                    "invalid_path",
                    message,
                )
            })?;
            if path.via.is_some() {
                return Err(Problem::new(
                    axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                    "invalid_path",
                    "writing through a link comes later",
                ));
            }
            braian_model::part_fits(
                &model
                    .attribute(path.attribute)
                    .ok_or_else(|| unknown("attribute", token))?
                    .kind,
                path.part,
            )
            .then_some(())
            .ok_or_else(|| {
                Problem::new(
                    axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                    "invalid_path",
                    format!("attribute {token} has no {} part", path.part.word()),
                )
            })?;
            if path.part == braian_model::PathPart::Whole {
                let id = path.attribute;
                attributes.insert(
                    id,
                    if value.is_null() {
                        braian_model::AttributePatch::Remove
                    } else {
                        braian_model::AttributePatch::Replace {
                            value: value.clone(),
                        }
                    },
                );
                continue;
            }
            if value.is_null() {
                attributes.insert(path.attribute, braian_model::AttributePatch::Remove);
                continue;
            }
            let object = parts.entry(path.attribute).or_default();
            match path.part {
                braian_model::PathPart::Value => {
                    object.insert("value".into(), json_text(value));
                }
                braian_model::PathPart::Unit => {
                    object.insert("unit".into(), json_text(value));
                }
                braian_model::PathPart::Min => {
                    object.insert("min".into(), json_text(value));
                }
                braian_model::PathPart::Max => {
                    object.insert("max".into(), json_text(value));
                }
                braian_model::PathPart::Code | braian_model::PathPart::Label => {
                    attributes.insert(
                        path.attribute,
                        braian_model::AttributePatch::Replace {
                            value: json_text(value),
                        },
                    );
                }
                braian_model::PathPart::Whole => {}
            }
            continue;
        }
        let id = resolve_attribute(model, token)?;
        let attribute = model
            .attribute(id)
            .ok_or_else(|| unknown("attribute", token))?;
        let patch = if value.is_null() {
            braian_model::AttributePatch::Remove
        } else if attribute.language_dependent {
            let Some(map) = value.as_object() else {
                attributes.insert(
                    id,
                    braian_model::AttributePatch::Replace {
                        value: value.clone(),
                    },
                );
                continue;
            };
            let mut languages = BTreeMap::new();
            for (language, inner) in map {
                let tag = braian_model::LanguageTag::parse(language).map_err(|_| {
                    Problem::new(
                        axum::http::StatusCode::BAD_REQUEST,
                        "invalid_language",
                        format!("invalid language tag {language}"),
                    )
                })?;
                if inner.is_null() {
                    languages.insert(tag, None);
                } else {
                    languages.insert(tag, Some(inner.clone()));
                }
            }
            braian_model::AttributePatch::Languages { values: languages }
        } else {
            braian_model::AttributePatch::Replace {
                value: value.clone(),
            }
        };
        attributes.insert(id, patch);
    }
    for (id, object) in parts {
        if attributes.contains_key(&id) {
            continue;
        }
        attributes.insert(
            id,
            braian_model::AttributePatch::Replace {
                value: Value::Object(object),
            },
        );
    }
    let mut placed = BTreeMap::new();
    for (structure, group) in groups {
        let structure_id = resolve_structure(model, defs, structure)?;
        placed.insert(structure_id, group_change(defs, structure_id, group)?);
    }
    Ok(ObjectPatch {
        values: ValuePatch { attributes },
        groups: placed,
    })
}

fn group_change(
    defs: &DefinitionSet,
    structure: StructureId,
    group: &WireGroupPatch,
) -> Result<GroupChange, Problem> {
    let resolved = |keys: &[String]| -> Result<BTreeSet<GroupId>, Problem> {
        let mut set = BTreeSet::new();
        for key in keys {
            set.insert(resolve_group(defs, structure, key)?);
        }
        Ok(set)
    };
    Ok(match group {
        WireGroupPatch::One(key) => GroupChange::Set(resolved(std::slice::from_ref(key))?),
        WireGroupPatch::Many(keys) => GroupChange::Set(resolved(keys)?),
        WireGroupPatch::Clear(_) => GroupChange::Clear,
        WireGroupPatch::Change(change) => match (&change.add, &change.remove) {
            (Some(add), None) => GroupChange::Add(resolved(&add.keys())?),
            (None, Some(remove)) => GroupChange::Remove(resolved(&remove.keys())?),
            _ => {
                return Err(Problem::new(
                    axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                    "invalid_groups",
                    "a group change names either add or remove",
                ));
            }
        },
    })
}

fn json_text(value: &Value) -> Value {
    match value {
        Value::String(_) => value.clone(),
        Value::Number(number) => Value::String(number.to_string()),
        Value::Bool(flag) => Value::String(flag.to_string()),
        other => other.clone(),
    }
}

pub fn values_to_wire(
    model: &CompiledModel,
    applicable: &[AttributeId],
    values: &BTreeMap<AttributeId, Value>,
    include_inapplicable: bool,
) -> BTreeMap<String, Value> {
    let mut wire = BTreeMap::new();
    for (id, value) in values {
        let applies = applicable.contains(id);
        if !applies && !include_inapplicable {
            continue;
        }
        let key = model
            .attribute(*id)
            .map(|attribute| attribute.key.clone())
            .unwrap_or_else(|| id.as_uuid().to_string());
        wire.insert(key, value.clone());
    }
    wire
}

pub fn groups_to_wire(
    defs: &DefinitionSet,
    groups: &Memberships,
) -> BTreeMap<String, WireGroupSet> {
    let mut grouped: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (structure_id, group_id) in groups {
        let structure = defs.structures.iter().find(|item| item.id == *structure_id);
        let structure_key = structure
            .map(|item| item.key.clone())
            .unwrap_or_else(|| structure_id.as_uuid().to_string());
        let group_key = structure
            .and_then(|item| item.groups.iter().find(|group| group.id == *group_id))
            .map(|group| group.key.clone())
            .unwrap_or_else(|| group_id.as_uuid().to_string());
        grouped.entry(structure_key).or_default().push(group_key);
    }
    grouped
        .into_iter()
        .filter_map(|(structure, keys)| WireGroupSet::from_keys(keys).map(|set| (structure, set)))
        .collect()
}

/// Group keys for one structure. One key is a string. Several keys are a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(untagged)]
pub enum WireGroupSet {
    One(String),
    Many(Vec<String>),
}

impl WireGroupSet {
    pub fn from_keys(mut keys: Vec<String>) -> Option<Self> {
        keys.sort();
        keys.dedup();
        keys.retain(|key| !key.is_empty());
        match keys.len() {
            0 => None,
            1 => keys.pop().map(Self::One),
            _ => Some(Self::Many(keys)),
        }
    }

    pub fn keys(&self) -> Vec<String> {
        match self {
            Self::One(key) => vec![key.clone()],
            Self::Many(keys) => keys.clone(),
        }
    }
}

/// A placement patch. A string or a list replaces that structure's memberships.
/// Null clears them. `add` and `remove` change one membership and keep the rest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum WireGroupPatch {
    One(String),
    Many(Vec<String>),
    Change(WireGroupChange),
    /// JSON null. `Option<()>` is null and nothing else, so untagged matching stays exact.
    Clear(Option<()>),
}

impl utoipa::PartialSchema for WireGroupPatch {
    fn schema() -> utoipa::openapi::RefOr<utoipa::openapi::schema::Schema> {
        use utoipa::openapi::schema::{ArrayBuilder, ObjectBuilder, SchemaType, Type};
        utoipa::openapi::schema::OneOfBuilder::new()
            .item(ObjectBuilder::new().schema_type(SchemaType::new(Type::String)))
            .item(ArrayBuilder::new().items(ObjectBuilder::new().schema_type(SchemaType::new(Type::String))))
            .item(
                ObjectBuilder::new()
                    .property("add", WireGroupSet::schema())
                    .property("remove", WireGroupSet::schema())
                    .description(Some(
                        "Add or remove memberships in one structure.".to_owned(),
                    )),
            )
            .item(ObjectBuilder::new().schema_type(SchemaType::new(Type::Null)))
            .description(Some(
                "A placement patch. A string or a list replaces that structure's memberships. Null clears them. add and remove change one membership and keep the rest.".to_owned(),
            ))
            .into()
    }
}

impl ToSchema for WireGroupPatch {}

/// Add or remove memberships in one structure.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct WireGroupChange {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub add: Option<WireGroupSet>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remove: Option<WireGroupSet>,
}

pub fn type_key(defs: &DefinitionSet, id: TypeId) -> String {
    defs.types
        .iter()
        .find(|object_type| object_type.id == id)
        .map(|object_type| object_type.key.clone())
        .unwrap_or_else(|| id.as_uuid().to_string())
}

fn strip_null_languages(value: &Value) -> Value {
    let Some(map) = value.as_object() else {
        return value.clone();
    };
    let mut kept = Map::new();
    for (language, inner) in map {
        if !inner.is_null() {
            kept.insert(language.clone(), inner.clone());
        }
    }
    Value::Object(kept)
}

fn unknown(kind: &str, token: &str) -> Problem {
    Problem::new(
        axum::http::StatusCode::UNPROCESSABLE_ENTITY,
        "unknown_reference",
        format!("unknown {kind} {token}"),
    )
}

#[cfg(test)]
mod tests {
    use super::{WireGroupPatch, WireGroupSet, parse_object_id};

    #[test]
    fn parse_object_id_accepts_a_uuid_and_rejects_other_text() {
        let id = parse_object_id("018f0000-0000-7000-8000-000000000011").unwrap();
        assert_eq!(
            id.as_uuid().to_string(),
            "018f0000-0000-7000-8000-000000000011"
        );
        let error = parse_object_id("not-an-id").unwrap_err();
        assert_eq!(error.code, "invalid_id");
        assert_eq!(error.status, 400);
    }

    #[test]
    fn a_group_patch_accepts_replace_add_remove_and_clear() {
        let one: WireGroupPatch = serde_json::from_str("\"cheese\"").unwrap();
        assert_eq!(one, WireGroupPatch::One("cheese".into()));
        let many: WireGroupPatch = serde_json::from_str("[\"fruit\",\"dairy\"]").unwrap();
        assert_eq!(
            many,
            WireGroupPatch::Many(vec!["fruit".into(), "dairy".into()])
        );
        let add: WireGroupPatch = serde_json::from_str("{\"add\":\"cheese\"}").unwrap();
        assert_eq!(
            add,
            WireGroupPatch::Change(super::WireGroupChange {
                add: Some(WireGroupSet::One("cheese".into())),
                remove: None,
            })
        );
        let remove: WireGroupPatch = serde_json::from_str("{\"remove\":[\"dairy\"]}").unwrap();
        assert_eq!(
            remove,
            WireGroupPatch::Change(super::WireGroupChange {
                add: None,
                remove: Some(WireGroupSet::Many(vec!["dairy".into()])),
            })
        );
        let clear: WireGroupPatch = serde_json::from_str("null").unwrap();
        assert_eq!(clear, WireGroupPatch::Clear(None));
    }
}
