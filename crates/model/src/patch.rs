use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use serde::de::{self, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Map, Value};

use crate::id::{AttributeId, GroupId, StructureId};
use crate::language::LanguageTag;
use crate::object::Object;

/// A partial update of one object's values.
///
/// The patch is in object shape: language-dependent attributes carry only the
/// languages that change, and the other languages stay as they are.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ValuePatch {
    pub attributes: BTreeMap<AttributeId, AttributePatch>,
}

impl ValuePatch {
    pub fn is_empty(&self) -> bool {
        self.attributes.is_empty()
    }
}

/// One attribute inside a [`ValuePatch`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AttributePatch {
    /// Replace the stored value, including a whole language map.
    Replace { value: Value },
    /// Set these languages and leave any other languages of the attribute.
    ///
    /// `None` removes that language.
    Languages {
        values: BTreeMap<LanguageTag, Option<Value>>,
    },
    /// Remove the attribute value, every language included.
    Remove,
}

/// A partial update of one object: values and, separately, where it sits.
///
/// `groups` changes one structure at a time. Structures absent from the map
/// stay as they are, including memberships in other trees.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ObjectPatch {
    #[serde(default, skip_serializing_if = "ValuePatch::is_empty")]
    pub values: ValuePatch,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub groups: BTreeMap<StructureId, GroupChange>,
}

/// How one structure's memberships change.
///
/// A string replaces the set with that one group. Null clears the structure.
/// `add` keeps the other nodes. `remove` drops one membership and leaves the rest.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GroupChange {
    Set(BTreeSet<GroupId>),
    Add(BTreeSet<GroupId>),
    Remove(BTreeSet<GroupId>),
    Clear,
}

impl GroupChange {
    pub fn replace(group: GroupId) -> Self {
        Self::Set(BTreeSet::from([group]))
    }

    pub fn add(group: GroupId) -> Self {
        Self::Add(BTreeSet::from([group]))
    }

    pub fn remove(group: GroupId) -> Self {
        Self::Remove(BTreeSet::from([group]))
    }
}

impl Serialize for GroupChange {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Clear => serializer.serialize_none(),
            Self::Set(groups) | Self::Add(groups) | Self::Remove(groups) => {
                let body = group_change_body(self, groups);
                body.serialize(serializer)
            }
        }
    }
}

fn group_change_body(change: &GroupChange, groups: &BTreeSet<GroupId>) -> Value {
    let listed = crate::object::group_ids_json(groups);
    match change {
        GroupChange::Set(_) | GroupChange::Clear => listed,
        GroupChange::Add(_) => serde_json::json!({ "add": listed }),
        GroupChange::Remove(_) => serde_json::json!({ "remove": listed }),
    }
}

impl<'de> Deserialize<'de> for GroupChange {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(GroupChangeVisitor)
    }
}

struct GroupChangeVisitor;

impl<'de> Visitor<'de> for GroupChangeVisitor {
    type Value = GroupChange;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a group id, a list of group ids, null, or an add/remove object")
    }

    fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
        Ok(GroupChange::Clear)
    }

    fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
        Ok(GroupChange::Clear)
    }

    fn visit_str<E: de::Error>(self, value: &str) -> Result<Self::Value, E> {
        Ok(GroupChange::replace(parse_group(value)?))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut groups = BTreeSet::new();
        while let Some(id) = seq.next_element::<GroupId>()? {
            groups.insert(id);
        }
        Ok(GroupChange::Set(groups))
    }

    fn visit_map<A: de::MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let mut add = None;
        let mut remove = None;
        while let Some(key) = map.next_key::<String>()? {
            let value: Value = map.next_value()?;
            let groups = groups_from_json(&value).map_err(de::Error::custom)?;
            match key.as_str() {
                "add" => add = Some(groups),
                "remove" => remove = Some(groups),
                other => {
                    return Err(de::Error::custom(format!("unknown group change {other}")));
                }
            }
        }
        match (add, remove) {
            (Some(groups), None) => Ok(GroupChange::Add(groups)),
            (None, Some(groups)) => Ok(GroupChange::Remove(groups)),
            _ => Err(de::Error::custom(
                "a group change names either add or remove",
            )),
        }
    }
}

fn parse_group<E: de::Error>(value: &str) -> Result<GroupId, E> {
    let id = uuid::Uuid::parse_str(value).map_err(E::custom)?;
    Ok(GroupId::from_uuid(id))
}

fn groups_from_json(value: &Value) -> Result<BTreeSet<GroupId>, String> {
    match value {
        Value::String(text) => {
            let id = uuid::Uuid::parse_str(text).map_err(|error| error.to_string())?;
            Ok(BTreeSet::from([GroupId::from_uuid(id)]))
        }
        Value::Array(items) => {
            let mut groups = BTreeSet::new();
            for item in items {
                let Some(text) = item.as_str() else {
                    return Err("group ids are strings".into());
                };
                let id = uuid::Uuid::parse_str(text).map_err(|error| error.to_string())?;
                groups.insert(GroupId::from_uuid(id));
            }
            Ok(groups)
        }
        Value::Null => Ok(BTreeSet::new()),
        _ => Err("group ids are a string or a list".into()),
    }
}

impl ObjectPatch {
    pub fn is_empty(&self) -> bool {
        self.values.is_empty() && self.groups.is_empty()
    }
}

/// Applies `patch` to `values`.
///
/// A language patch on a missing attribute starts a new language map. A language
/// patch on a value that is not a language map replaces that value. Removing the
/// last language removes the attribute.
pub fn apply_value_patch(values: &mut BTreeMap<AttributeId, Value>, patch: &ValuePatch) {
    for (id, change) in &patch.attributes {
        match change {
            AttributePatch::Replace { value } => {
                values.insert(*id, value.clone());
            }
            AttributePatch::Remove => {
                values.remove(id);
            }
            AttributePatch::Languages { values: languages } => {
                let entry = values
                    .entry(*id)
                    .or_insert_with(|| Value::Object(Map::new()));
                if !entry.is_object() {
                    *entry = Value::Object(Map::new());
                }
                let Some(map) = entry.as_object_mut() else {
                    continue;
                };
                for (language, value) in languages {
                    match value {
                        Some(value) => {
                            map.insert(language.as_str().to_owned(), value.clone());
                        }
                        None => {
                            map.remove(language.as_str());
                        }
                    }
                }
                if map.is_empty() {
                    values.remove(id);
                }
            }
        }
    }
}

impl crate::Memberships {
    pub fn apply_change(&mut self, structure: StructureId, change: &GroupChange) {
        match change {
            GroupChange::Set(groups) => self.set_all(structure, groups.clone()),
            GroupChange::Add(groups) => self.add_all(structure, groups),
            GroupChange::Remove(groups) => self.remove_all(structure, groups),
            GroupChange::Clear => {
                self.remove(&structure);
            }
        }
    }
}

/// Applies a value patch and a placement patch to one object.
pub fn apply_object_patch(object: &mut Object, patch: &ObjectPatch) {
    apply_value_patch(&mut object.values, &patch.values);
    for (structure, change) in &patch.groups {
        object.groups.apply_change(*structure, change);
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn language_patch_keeps_the_other_languages() {
        let id = AttributeId::from_uuid(uuid::Uuid::nil());
        let mut values = BTreeMap::from([(id, json!({"sv": "previous", "en-GB": "old"}))]);
        let mut languages = BTreeMap::new();
        languages.insert(LanguageTag::parse("sv").unwrap(), Some(json!("next")));
        apply_value_patch(
            &mut values,
            &ValuePatch {
                attributes: BTreeMap::from([(id, AttributePatch::Languages { values: languages })]),
            },
        );
        assert_eq!(values[&id], json!({"en-GB": "old", "sv": "next"}));
    }

    #[test]
    fn null_language_removes_only_that_language() {
        let id = AttributeId::from_uuid(uuid::Uuid::nil());
        let mut values = BTreeMap::from([(id, json!({"sv": "previous", "en-GB": "old"}))]);
        let mut languages = BTreeMap::new();
        languages.insert(LanguageTag::parse("sv").unwrap(), None);
        apply_value_patch(
            &mut values,
            &ValuePatch {
                attributes: BTreeMap::from([(id, AttributePatch::Languages { values: languages })]),
            },
        );
        assert_eq!(values[&id], json!({"en-GB": "old"}));
    }

    #[test]
    fn remove_drops_the_attribute() {
        let id = AttributeId::from_uuid(uuid::Uuid::nil());
        let mut values = BTreeMap::from([(id, json!("SKU-1"))]);
        apply_value_patch(
            &mut values,
            &ValuePatch {
                attributes: BTreeMap::from([(id, AttributePatch::Remove)]),
            },
        );
        assert!(values.is_empty());
    }

    fn ids() -> (StructureId, StructureId, GroupId, GroupId, GroupId) {
        (
            StructureId::from_uuid(uuid::Uuid::from_u128(1)),
            StructureId::from_uuid(uuid::Uuid::from_u128(2)),
            GroupId::from_uuid(uuid::Uuid::from_u128(11)),
            GroupId::from_uuid(uuid::Uuid::from_u128(12)),
            GroupId::from_uuid(uuid::Uuid::from_u128(21)),
        )
    }

    fn placed(food: StructureId, dairy: GroupId, brand: StructureId, acme: GroupId) -> Object {
        let mut object = Object {
            id: crate::ObjectId::from_uuid(uuid::Uuid::from_u128(9)),
            type_id: crate::TypeId::from_uuid(uuid::Uuid::from_u128(8)),
            model_revision: 1,
            groups: crate::Memberships::new(),
            values: BTreeMap::new(),
        };
        object.groups.insert(food, dairy);
        object.groups.insert(brand, acme);
        object
    }

    #[test]
    fn add_keeps_the_other_nodes_and_the_other_structure() {
        let (food, brand, dairy, fruit, acme) = ids();
        let mut object = placed(food, dairy, brand, acme);
        apply_object_patch(
            &mut object,
            &ObjectPatch {
                groups: BTreeMap::from([(food, GroupChange::add(fruit))]),
                ..ObjectPatch::default()
            },
        );
        assert_eq!(object.groups.get(&food).map(|set| set.len()), Some(2));
        assert!(object.groups.get(&food).unwrap().contains(&dairy));
        assert!(object.groups.get(&food).unwrap().contains(&fruit));
        assert_eq!(object.groups.sole(&brand), Some(acme));
    }

    #[test]
    fn move_replaces_every_node_in_that_structure_only() {
        let (food, brand, dairy, fruit, acme) = ids();
        let mut object = placed(food, dairy, brand, acme);
        object.groups.insert(food, fruit);
        apply_object_patch(
            &mut object,
            &ObjectPatch {
                groups: BTreeMap::from([(food, GroupChange::replace(dairy))]),
                ..ObjectPatch::default()
            },
        );
        assert_eq!(object.groups.sole(&food), Some(dairy));
        assert_eq!(object.groups.sole(&brand), Some(acme));
    }

    #[test]
    fn remove_drops_one_membership() {
        let (food, brand, dairy, fruit, acme) = ids();
        let mut object = placed(food, dairy, brand, acme);
        object.groups.insert(food, fruit);
        apply_object_patch(
            &mut object,
            &ObjectPatch {
                groups: BTreeMap::from([(food, GroupChange::remove(dairy))]),
                ..ObjectPatch::default()
            },
        );
        assert_eq!(object.groups.sole(&food), Some(fruit));
        assert_eq!(object.groups.sole(&brand), Some(acme));
    }

    #[test]
    fn a_string_group_patch_still_replaces_and_null_clears() {
        let (food, brand, dairy, _fruit, acme) = ids();
        let raw = serde_json::json!({
            "groups": {
                food.as_uuid().to_string(): dairy.as_uuid().to_string(),
                brand.as_uuid().to_string(): null
            }
        });
        let patch: ObjectPatch = serde_json::from_value(raw).unwrap();
        let mut object = placed(food, dairy, brand, acme);
        object
            .groups
            .insert(food, GroupId::from_uuid(uuid::Uuid::from_u128(99)));
        apply_object_patch(&mut object, &patch);
        assert_eq!(object.groups.sole(&food), Some(dairy));
        assert!(!object.groups.contains_key(&brand));
        let saved = serde_json::to_value(&patch).unwrap();
        assert_eq!(
            saved["groups"][food.as_uuid().to_string()],
            dairy.as_uuid().to_string()
        );
        assert!(saved["groups"][brand.as_uuid().to_string()].is_null());
    }
}
