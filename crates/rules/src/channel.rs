//! Channel readiness and feed projection.
//!
//! Pure and WASM-safe: no I/O. A channel names languages, the fields a
//! consumer may read, and rules for required attributes and minimum link
//! counts. Completeness is a publication gate; it is not object validation.

use std::collections::BTreeMap;

use braian_model::{Attribute, AttributeId, DefinitionSet, Object};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Channel configuration the evaluator reads. Store rows convert into this.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChannelSpec {
    #[serde(default = "default_languages")]
    pub languages: Vec<String>,
    #[serde(default)]
    pub fields: Vec<String>,
    #[serde(default)]
    pub rules: Vec<ChannelRule>,
}

fn default_languages() -> Vec<String> {
    vec!["en".to_owned()]
}

/// One completeness rule. Unknown JSON shapes are ignored so a later UI can
/// add fields without breaking evaluation of the rules this crate knows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ChannelRule {
    /// `"name"` means the attribute must be filled.
    AttributeKey(String),
    Named(ChannelRuleBody),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChannelRuleBody {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attribute: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub required: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
}

/// One reason an object is not ready for the channel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChannelMissing {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attribute: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub have: Option<u32>,
}

/// Result of [`evaluate_channel`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChannelReadiness {
    pub ready: bool,
    pub missing: Vec<ChannelMissing>,
}

/// Required attributes per configured language, plus optional minimum link counts.
pub fn evaluate_channel(
    defs: &DefinitionSet,
    channel: &ChannelSpec,
    object: &Object,
    link_counts: &BTreeMap<String, u32>,
) -> ChannelReadiness {
    let mut missing = Vec::new();
    for rule in &channel.rules {
        match required_attribute(rule) {
            Some(attribute_key) => {
                missing.extend(missing_attribute(defs, channel, object, attribute_key));
            }
            None => {
                if let Some((link_type, min)) = min_links(rule)
                    && min > 0
                {
                    let have = link_counts.get(link_type).copied().unwrap_or(0);
                    if have < min {
                        missing.push(ChannelMissing {
                            attribute: None,
                            language: None,
                            link_type: Some(link_type.to_owned()),
                            min: Some(min),
                            have: Some(have),
                        });
                    }
                }
            }
        }
    }
    ChannelReadiness {
        ready: missing.is_empty(),
        missing,
    }
}

/// Feed payload with only the channel's configured fields and languages.
pub fn project_channel_payload(
    defs: &DefinitionSet,
    channel: &ChannelSpec,
    object: &Object,
    object_key: &str,
) -> Value {
    let type_key = defs
        .types
        .iter()
        .find(|item| item.id == object.type_id)
        .map(|item| item.key.clone())
        .unwrap_or_else(|| object.type_id.to_string());
    let mut values = Map::new();
    for field in &channel.fields {
        let Some(attribute) = attribute_by_key(defs, field) else {
            continue;
        };
        let Some(raw) = object.values.get(&attribute.id) else {
            continue;
        };
        values.insert(
            attribute.key.clone(),
            project_value(attribute, raw, &channel.languages),
        );
    }
    serde_json::json!({
        "id": object.id.as_uuid(),
        "key": object_key,
        "type": type_key,
        "values": values,
    })
}

fn required_attribute(rule: &ChannelRule) -> Option<&str> {
    match rule {
        ChannelRule::AttributeKey(key) if !key.is_empty() => Some(key.as_str()),
        ChannelRule::Named(body) => {
            if body.link_type.is_some() {
                return None;
            }
            if let Some(attribute) = body.attribute.as_deref().filter(|key| !key.is_empty()) {
                let required = match &body.required {
                    None => true,
                    Some(Value::Bool(flag)) => *flag,
                    Some(Value::String(text)) => text == "true" || text == attribute,
                    Some(_) => true,
                };
                if required {
                    return Some(attribute);
                }
            }
            if let Some(Value::String(attribute)) = &body.required
                && !attribute.is_empty()
                && attribute != "true"
            {
                return Some(attribute.as_str());
            }
            None
        }
        ChannelRule::AttributeKey(_) => None,
    }
}

fn min_links(rule: &ChannelRule) -> Option<(&str, u32)> {
    let ChannelRule::Named(body) = rule else {
        return None;
    };
    let link_type = body.link_type.as_deref().filter(|key| !key.is_empty())?;
    Some((link_type, body.min.unwrap_or(1)))
}

fn missing_attribute(
    defs: &DefinitionSet,
    channel: &ChannelSpec,
    object: &Object,
    attribute_key: &str,
) -> Vec<ChannelMissing> {
    let Some(attribute) = attribute_by_key(defs, attribute_key) else {
        return vec![ChannelMissing {
            attribute: Some(attribute_key.to_owned()),
            language: None,
            link_type: None,
            min: None,
            have: None,
        }];
    };
    let value = object.values.get(&attribute.id);
    if attribute.language_dependent {
        let languages = if channel.languages.is_empty() {
            defs.languages
                .iter()
                .map(|tag| tag.as_str().to_owned())
                .collect::<Vec<_>>()
        } else {
            channel.languages.clone()
        };
        languages
            .into_iter()
            .filter(|language| !language_filled(value, language, attribute.multiple))
            .map(|language| ChannelMissing {
                attribute: Some(attribute.key.clone()),
                language: Some(language),
                link_type: None,
                min: None,
                have: None,
            })
            .collect()
    } else if value_filled(value, attribute.multiple) {
        Vec::new()
    } else {
        vec![ChannelMissing {
            attribute: Some(attribute.key.clone()),
            language: None,
            link_type: None,
            min: None,
            have: None,
        }]
    }
}

fn language_filled(value: Option<&Value>, language: &str, multiple: bool) -> bool {
    let Some(Value::Object(map)) = value else {
        return false;
    };
    value_filled(map.get(language), multiple)
}

fn value_filled(value: Option<&Value>, multiple: bool) -> bool {
    let Some(value) = value else {
        return false;
    };
    if value.is_null() {
        return false;
    }
    if multiple {
        return value
            .as_array()
            .is_some_and(|items| items.iter().any(scalar_filled));
    }
    scalar_filled(value)
}

fn scalar_filled(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::String(text) => !text.is_empty(),
        Value::Array(items) => items.iter().any(scalar_filled),
        Value::Object(map) => !map.is_empty(),
        Value::Bool(_) | Value::Number(_) => true,
    }
}

fn project_value(attribute: &Attribute, raw: &Value, languages: &[String]) -> Value {
    if !attribute.language_dependent {
        return raw.clone();
    }
    let Value::Object(map) = raw else {
        return raw.clone();
    };
    let mut projected = Map::new();
    for language in languages {
        if let Some(value) = map.get(language) {
            projected.insert(language.clone(), value.clone());
        }
    }
    Value::Object(projected)
}

fn attribute_by_key<'a>(defs: &'a DefinitionSet, key: &str) -> Option<&'a Attribute> {
    defs.attributes
        .iter()
        .find(|attribute| attribute.key == key)
}

/// Attribute id for a channel field key, if the definition set still has it.
pub fn field_attribute_id(defs: &DefinitionSet, key: &str) -> Option<AttributeId> {
    attribute_by_key(defs, key).map(|attribute| attribute.id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use braian_model::{Memberships, ObjectId, TypeId};
    use serde_json::json;
    use uuid::Uuid;

    fn defs() -> DefinitionSet {
        serde_json::from_str(include_str!("../../../testdata/rules/definitions.json")).unwrap()
    }

    fn object(values: Value) -> Object {
        let defs = defs();
        let mut mapped = BTreeMap::new();
        if let Some(map) = values.as_object() {
            for (key, value) in map {
                let id = defs
                    .attributes
                    .iter()
                    .find(|attribute| attribute.key == *key)
                    .unwrap()
                    .id;
                mapped.insert(id, value.clone());
            }
        }
        Object {
            id: ObjectId::from_uuid(Uuid::nil()),
            type_id: TypeId::from_uuid(defs.types[0].id.as_uuid()),
            model_revision: 1,
            groups: Memberships::new(),
            values: mapped,
        }
    }

    fn channel(languages: &[&str], fields: &[&str], rules: Value) -> ChannelSpec {
        ChannelSpec {
            languages: languages.iter().map(|item| (*item).to_owned()).collect(),
            fields: fields.iter().map(|item| (*item).to_owned()).collect(),
            rules: serde_json::from_value(rules).unwrap(),
        }
    }

    #[test]
    fn required_language_dependent_attribute_reports_each_empty_language() {
        let defs = defs();
        let channel = channel(
            &["sv", "en-GB"],
            &["sku", "name"],
            json!([{ "attribute": "name" }]),
        );
        let object = object(json!({ "sku": "SKU-1", "name": { "sv": "Stol" } }));
        let ready = evaluate_channel(&defs, &channel, &object, &BTreeMap::new());
        assert!(!ready.ready);
        assert_eq!(ready.missing.len(), 1);
        assert_eq!(ready.missing[0].attribute.as_deref(), Some("name"));
        assert_eq!(ready.missing[0].language.as_deref(), Some("en-GB"));
    }

    #[test]
    fn filled_required_languages_are_ready() {
        let defs = defs();
        let channel = channel(
            &["sv", "en-GB"],
            &["sku", "name"],
            json!(["name", { "attribute": "sku" }]),
        );
        let object = object(json!({
            "sku": "SKU-1",
            "name": { "sv": "Stol", "en-GB": "Chair" }
        }));
        let ready = evaluate_channel(&defs, &channel, &object, &BTreeMap::new());
        assert!(ready.ready, "{ready:?}");
        assert!(ready.missing.is_empty());
    }

    #[test]
    fn empty_string_and_missing_attribute_are_not_ready() {
        let defs = defs();
        let channel = channel(&["sv"], &["sku"], json!([{ "attribute": "sku" }]));
        let object = object(json!({ "sku": "" }));
        let ready = evaluate_channel(&defs, &channel, &object, &BTreeMap::new());
        assert!(!ready.ready);
        assert_eq!(ready.missing[0].attribute.as_deref(), Some("sku"));
        assert_eq!(ready.missing[0].language, None);
    }

    #[test]
    fn min_link_count_is_reported_when_short() {
        let defs = defs();
        let channel = channel(
            &["sv"],
            &["sku"],
            json!([{ "link_type": "related", "min": 2 }]),
        );
        let object = object(json!({ "sku": "SKU-1" }));
        let mut counts = BTreeMap::new();
        counts.insert("related".to_owned(), 1);
        let ready = evaluate_channel(&defs, &channel, &object, &counts);
        assert!(!ready.ready);
        assert_eq!(ready.missing[0].link_type.as_deref(), Some("related"));
        assert_eq!(ready.missing[0].min, Some(2));
        assert_eq!(ready.missing[0].have, Some(1));
        counts.insert("related".to_owned(), 2);
        let ready = evaluate_channel(&defs, &channel, &object, &counts);
        assert!(ready.ready);
    }

    #[test]
    fn projection_keeps_only_configured_fields_and_languages() {
        let defs = defs();
        let channel = channel(&["en-GB"], &["sku", "name"], json!([]));
        let object = object(json!({
            "sku": "SKU-1",
            "name": { "sv": "Stol", "en-GB": "Chair" },
            "active": true
        }));
        let payload = project_channel_payload(&defs, &channel, &object, "SKU-1");
        assert_eq!(payload["key"], "SKU-1");
        assert_eq!(payload["values"]["sku"], "SKU-1");
        assert_eq!(payload["values"]["name"]["en-GB"], "Chair");
        assert!(payload["values"]["name"].get("sv").is_none());
        assert!(payload["values"].get("active").is_none());
    }
}
