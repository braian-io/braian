use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use serde::de::{self, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;

use crate::id::{AttributeId, GroupId, ObjectId, StructureId, TypeId};

/// One object.
///
/// `groups` holds every node the object sits in. An object may sit in several
/// structures, and in several nodes of the same structure.
///
/// `values` is keyed by attribute id. The JSON shape of a value depends on the
/// attribute:
///
/// - text: a string (short or long)
/// - number: `{"value":"12.50","unit":"kg"}`, with `unit` omitted when the
///   attribute has no unit family. Integers are exact decimals with no fraction.
/// - range: `{"min":"1","max":"3","unit":"mm"}`
/// - value list: the option code
/// - boolean: `true` or `false`
/// - date: `YYYY-MM-DD`
/// - object reference: a UUIDv7 string
/// - file or media reference: a UUID string
///
/// `multiple` wraps that value in an ordered array. `language_dependent` wraps
/// it in an object keyed by language tag, and the array sits inside the
/// language when both are set: `{"sv":["a","b"],"en-GB":["c"]}`.
///
/// Attributes that do not apply are rejected. Missing attributes other than the
/// type's key attribute are allowed; completeness is a later publication gate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Object {
    pub id: ObjectId,
    pub type_id: TypeId,
    pub model_revision: u64,
    pub groups: Memberships,
    pub values: BTreeMap<AttributeId, Value>,
}

/// Groups an object belongs to, keyed by structure.
///
/// A structure maps to one group id or a list of them. One group stays a string
/// so objects saved before multi-membership load and save unchanged.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Memberships(BTreeMap<StructureId, BTreeSet<GroupId>>);

impl Memberships {
    pub fn new() -> Self {
        Self(BTreeMap::new())
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn contains_key(&self, structure: &StructureId) -> bool {
        self.0.contains_key(structure)
    }

    pub fn keys(&self) -> impl Iterator<Item = &StructureId> {
        self.0.keys()
    }

    pub fn get(&self, structure: &StructureId) -> Option<&BTreeSet<GroupId>> {
        self.0.get(structure)
    }

    /// The group in `structure` when the object sits in exactly one node there.
    pub fn sole(&self, structure: &StructureId) -> Option<GroupId> {
        let set = self.0.get(structure)?;
        if set.len() != 1 {
            return None;
        }
        set.iter().next().copied()
    }

    /// Adds `group` and keeps every other membership in that structure.
    pub fn insert(&mut self, structure: StructureId, group: GroupId) {
        self.0.entry(structure).or_default().insert(group);
    }

    /// Leaves the object in `group` only, inside that structure.
    pub fn set_only(&mut self, structure: StructureId, group: GroupId) {
        self.0.insert(structure, BTreeSet::from([group]));
    }

    pub fn set_all(&mut self, structure: StructureId, groups: BTreeSet<GroupId>) {
        if groups.is_empty() {
            self.0.remove(&structure);
        } else {
            self.0.insert(structure, groups);
        }
    }

    pub fn add_all(&mut self, structure: StructureId, groups: &BTreeSet<GroupId>) {
        if groups.is_empty() {
            return;
        }
        self.0
            .entry(structure)
            .or_default()
            .extend(groups.iter().copied());
    }

    pub fn remove_all(&mut self, structure: StructureId, groups: &BTreeSet<GroupId>) {
        let Some(entry) = self.0.get_mut(&structure) else {
            return;
        };
        for group in groups {
            entry.remove(group);
        }
        if entry.is_empty() {
            self.0.remove(&structure);
        }
    }

    pub fn remove(&mut self, structure: &StructureId) -> bool {
        self.0.remove(structure).is_some()
    }

    pub fn clear(&mut self) {
        self.0.clear();
    }

    pub fn by_structure(&self) -> impl Iterator<Item = (&StructureId, &BTreeSet<GroupId>)> {
        self.0.iter()
    }

    pub fn iter(&self) -> MembershipIter<'_> {
        MembershipIter {
            outer: self.0.iter(),
            structure: None,
            inner: None,
        }
    }
}

impl FromIterator<(StructureId, GroupId)> for Memberships {
    fn from_iter<T: IntoIterator<Item = (StructureId, GroupId)>>(iter: T) -> Self {
        let mut groups = Memberships::new();
        for (structure, group) in iter {
            groups.insert(structure, group);
        }
        groups
    }
}

impl<const N: usize> From<[(StructureId, GroupId); N]> for Memberships {
    fn from(pairs: [(StructureId, GroupId); N]) -> Self {
        pairs.into_iter().collect()
    }
}

impl<'a> IntoIterator for &'a Memberships {
    type Item = (&'a StructureId, &'a GroupId);
    type IntoIter = MembershipIter<'a>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

pub struct MembershipIter<'a> {
    outer: std::collections::btree_map::Iter<'a, StructureId, BTreeSet<GroupId>>,
    structure: Option<&'a StructureId>,
    inner: Option<std::collections::btree_set::Iter<'a, GroupId>>,
}

impl<'a> Iterator for MembershipIter<'a> {
    type Item = (&'a StructureId, &'a GroupId);

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            if let Some(inner) = self.inner.as_mut()
                && let Some(group) = inner.next()
            {
                return Some((self.structure?, group));
            }
            let (structure, groups) = self.outer.next()?;
            self.structure = Some(structure);
            self.inner = Some(groups.iter());
        }
    }
}

/// JSON for a set of group ids. One id stays a string. None is null.
pub fn group_ids_json(groups: &BTreeSet<GroupId>) -> Value {
    match groups.len() {
        0 => Value::Null,
        1 => {
            let Some(group) = groups.iter().next() else {
                return Value::Null;
            };
            Value::String(group.as_uuid().to_string())
        }
        _ => Value::Array(
            groups
                .iter()
                .map(|group| Value::String(group.as_uuid().to_string()))
                .collect(),
        ),
    }
}

impl Serialize for Memberships {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = BTreeMap::new();
        for (structure, groups) in &self.0 {
            if groups.is_empty() {
                continue;
            }
            map.insert(structure.as_uuid().to_string(), group_ids_json(groups));
        }
        map.serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for Memberships {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = BTreeMap::<String, GroupJson>::deserialize(deserializer)?;
        let mut groups = Memberships::new();
        for (structure, value) in raw {
            let structure = uuid::Uuid::parse_str(&structure).map_err(de::Error::custom)?;
            let structure = StructureId::from_uuid(structure);
            for group in value.ids {
                groups.insert(structure, group);
            }
        }
        Ok(groups)
    }
}

#[derive(Debug)]
struct GroupJson {
    ids: Vec<GroupId>,
}

impl<'de> Deserialize<'de> for GroupJson {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        deserializer.deserialize_any(GroupJsonVisitor)
    }
}

struct GroupJsonVisitor;

impl<'de> Visitor<'de> for GroupJsonVisitor {
    type Value = GroupJson;

    fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
        formatter.write_str("a group id or a list of group ids")
    }

    fn visit_str<E: de::Error>(self, value: &str) -> Result<Self::Value, E> {
        let id = uuid::Uuid::parse_str(value).map_err(E::custom)?;
        Ok(GroupJson {
            ids: vec![GroupId::from_uuid(id)],
        })
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
        let mut ids = Vec::new();
        while let Some(id) = seq.next_element::<GroupId>()? {
            ids.push(id);
        }
        Ok(GroupJson { ids })
    }
}

#[cfg(test)]
mod tests {
    use super::Object;
    use crate::{GroupId, StructureId};

    #[test]
    fn object_json_roundtrips() {
        let raw = r#"{
            "id": "018f0000-0000-7000-8000-000000000900",
            "type_id": "018f0000-0000-7000-8000-000000000200",
            "model_revision": 1,
            "groups": {
                "018f0000-0000-7000-8000-000000000300": "018f0000-0000-7000-8000-000000000401"
            },
            "values": {
                "018f0000-0000-7000-8000-000000000100": "SKU-1",
                "018f0000-0000-7000-8000-000000000101": {"sv": "Label", "en-GB": "Name"}
            }
        }"#;
        let object: Object = serde_json::from_str(raw).unwrap();
        let back: Object = serde_json::from_str(&serde_json::to_string(&object).unwrap()).unwrap();
        assert_eq!(object, back);
        assert_eq!(
            object
                .values
                .values()
                .next()
                .and_then(serde_json::Value::as_str),
            Some("SKU-1")
        );
        let food = StructureId::from_uuid(
            uuid::Uuid::parse_str("018f0000-0000-7000-8000-000000000300").unwrap(),
        );
        let cheese = GroupId::from_uuid(
            uuid::Uuid::parse_str("018f0000-0000-7000-8000-000000000401").unwrap(),
        );
        assert_eq!(object.groups.sole(&food), Some(cheese));
        let saved = serde_json::to_value(&object).unwrap();
        assert_eq!(
            saved["groups"]["018f0000-0000-7000-8000-000000000300"],
            "018f0000-0000-7000-8000-000000000401"
        );
    }

    #[test]
    fn several_groups_in_one_structure_roundtrip_as_a_list() {
        let food = "018f0000-0000-7000-8000-000000000300";
        let brand = "018f0000-0000-7000-8000-000000000310";
        let dairy = "018f0000-0000-7000-8000-000000000401";
        let fruit = "018f0000-0000-7000-8000-000000000402";
        let acme = "018f0000-0000-7000-8000-000000000501";
        let raw = format!(
            r#"{{
                "id": "018f0000-0000-7000-8000-000000000900",
                "type_id": "018f0000-0000-7000-8000-000000000200",
                "model_revision": 1,
                "groups": {{
                    "{food}": ["{fruit}", "{dairy}", "{dairy}"],
                    "{brand}": "{acme}"
                }},
                "values": {{}}
            }}"#
        );
        let object: Object = serde_json::from_str(&raw).unwrap();
        let food_id = StructureId::from_uuid(uuid::Uuid::parse_str(food).unwrap());
        let brand_id = StructureId::from_uuid(uuid::Uuid::parse_str(brand).unwrap());
        assert_eq!(object.groups.get(&food_id).map(|set| set.len()), Some(2));
        assert_eq!(
            object
                .groups
                .sole(&brand_id)
                .map(|id| id.as_uuid().to_string()),
            Some(acme.into())
        );
        let saved = serde_json::to_value(&object).unwrap();
        assert_eq!(saved["groups"][food], serde_json::json!([dairy, fruit]));
        assert_eq!(saved["groups"][brand], acme);
        let back: Object = serde_json::from_value(saved).unwrap();
        assert_eq!(object, back);
    }
}
