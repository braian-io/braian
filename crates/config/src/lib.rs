//! Config-as-code documents for the Braian model.
//!
//! A document names its wire version in `apiVersion` and its shape in `kind`.
//! References between entities use stable keys such as `article` or
//! `net_weight`, never database ids. [`export_documents`] turns a stored
//! [`braian_model::DefinitionSet`] into an ordered list of documents.

mod convert;
mod layout;
mod plan;

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

pub use convert::{ConfigError, export_documents, export_documents_with};
pub use layout::{
    LayoutDir, LayoutDoc, LayoutError, LayoutNode, layout_doc_schema,
    normalized_template_definition, normalized_workspace_layout, validate_personal_layout,
    validate_template_definition, validate_workspace_layout,
};
pub use plan::{
    ConfigApplication, ConfigMode, ConfigPlan, PlanAction, PlanAffected, PlanKind, PlanStep,
    apply_documents, apply_documents_with, plan_documents, plan_documents_with,
};

/// The only wire version this crate reads and writes.
pub const API_VERSION: &str = "braian.io/v1";

/// Wire version header. The enum keeps the JSON Schema to one allowed value.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub enum ApiVersion {
    #[serde(rename = "braian.io/v1")]
    BraianIoV1,
}

/// One exported config document.
///
/// Untagged so every document serializes as its own object instead of a
/// wrapper around one. The required `apiVersion` and `kind` fields still make
/// an unknown or missing header fail to deserialize.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum ConfigDocument {
    Model(ModelDocument),
    ValueList(ValueListDocument),
    UnitFamily(UnitFamilyDocument),
    Catalog(CatalogDocument),
    WorkspaceTemplate(WorkspaceTemplateDocument),
}

impl ConfigDocument {
    /// The wire `kind` value.
    pub fn kind_name(&self) -> &'static str {
        match self {
            Self::Model(_) => "Model",
            Self::ValueList(_) => "ValueList",
            Self::UnitFamily(_) => "UnitFamily",
            Self::Catalog(_) => "Catalog",
            Self::WorkspaceTemplate(_) => "WorkspaceTemplate",
        }
    }

    /// Whether the apply endpoint can turn this document into a model change.
    pub fn is_applyable(&self) -> bool {
        true
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "PascalCase")]
pub enum ModelKind {
    Model,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "PascalCase")]
pub enum ValueListKind {
    ValueList,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "PascalCase")]
pub enum UnitFamilyKind {
    UnitFamily,
}

/// The model: languages, attributes, object types (including link types) and
/// structures.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelDocument {
    #[serde(rename = "apiVersion")]
    pub api_version: ApiVersion,
    pub kind: ModelKind,
    /// `full` makes this document the whole truth for the model sections.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ConfigMode>,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub attributes: Vec<AttributeConfig>,
    #[serde(default)]
    pub types: Vec<TypeConfig>,
    #[serde(default)]
    pub structures: Vec<StructureConfig>,
}

/// A shared value list, exported as its own document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ValueListDocument {
    #[serde(rename = "apiVersion")]
    pub api_version: ApiVersion,
    pub kind: ValueListKind,
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ConfigMode>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
    #[serde(default)]
    pub options: Vec<OptionConfig>,
}

/// A family of units that convert to one base unit, exported as its own
/// document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnitFamilyDocument {
    #[serde(rename = "apiVersion")]
    pub api_version: ApiVersion,
    pub kind: UnitFamilyKind,
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ConfigMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dimension: Option<String>,
    pub base_unit: String,
    #[serde(default)]
    pub units: Vec<UnitConfig>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "PascalCase")]
pub enum CatalogKind {
    Catalog,
}

/// One catalog record, referenced elsewhere by key.
///
/// `type_key` is the object type the catalog stores. Several catalogs may use
/// the same type. Omitted on a legacy catalog that is not bound to one type.
/// Link objects may still be stored in the from-catalog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CatalogDocument {
    #[serde(rename = "apiVersion")]
    pub api_version: ApiVersion,
    pub kind: CatalogKind,
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ConfigMode>,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub type_key: Option<String>,
    pub editable: bool,
}

/// Detail returned when a document uses a kind Braian no longer applies.
pub const REMOVED_MERGE_KIND_ERROR: &str = "Merge profiles and ownership rules were removed from Braian. This document is not applied, and nothing else in the batch is applied.";

/// `MergeProfile` and `Ownership` used to be config documents.
pub fn removed_config_kind(kind: &str) -> bool {
    matches!(kind, "MergeProfile" | "Ownership")
}

/// Reject a raw document, or an array of documents, that still uses a removed kind.
///
/// Call this before deserializing. A mixed batch that contains one of these
/// kinds applies nothing.
pub fn check_removed_kinds(value: &serde_json::Value) -> Result<(), ConfigError> {
    let items = value
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(std::slice::from_ref(value));
    for item in items {
        if let Some(kind) = item.get("kind").and_then(|kind| kind.as_str())
            && removed_config_kind(kind)
        {
            return Err(ConfigError::new(REMOVED_MERGE_KIND_ERROR));
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "PascalCase")]
pub enum WorkspaceTemplateKind {
    WorkspaceTemplate,
}

/// One workspace template. `definition` is the stored layout object.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkspaceTemplateDocument {
    #[serde(rename = "apiVersion")]
    pub api_version: ApiVersion,
    pub kind: WorkspaceTemplateKind,
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<ConfigMode>,
    pub name: String,
    pub definition: serde_json::Value,
}

/// Stored catalogs and workspace templates, which live outside the definition
/// set. Exported after the model, value lists and unit families.
#[derive(Debug, Clone, Default)]
pub struct ConfigExtras {
    pub catalogs: Vec<CatalogDocument>,
    pub workspace_templates: Vec<WorkspaceTemplateDocument>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnitConfig {
    pub code: String,
    /// Multiplier into the base unit, as a decimal string.
    pub factor: String,
    /// Offset in the base unit after scaling, as a decimal string.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub offset: String,
    /// Display symbol. Defaults to the code when omitted.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub symbol: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OptionConfig {
    pub code: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AttributeConfig {
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
    pub language_dependent: bool,
    pub multiple: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub required: bool,
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    pub show_by_default: bool,
    pub kind: AttributeKindConfig,
    pub index: IndexFlagsConfig,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IndexFlagsConfig {
    pub searchable: bool,
    pub filterable: bool,
    pub sortable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum AttributeKindConfig {
    Text {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        max_length: Option<u32>,
        #[serde(default, skip_serializing_if = "TextFormConfig::is_short")]
        form: TextFormConfig,
    },
    Number {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        unit_family: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        default_unit: Option<String>,
        /// Lower bound in the base unit, as a decimal string.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        min: Option<String>,
        /// Upper bound in the base unit, as a decimal string.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        max: Option<String>,
        #[serde(default, skip_serializing_if = "is_false")]
        integer: bool,
    },
    Range {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        unit_family: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        default_unit: Option<String>,
    },
    ValueList {
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        options: Vec<OptionConfig>,
        /// Key of a shared value list document.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        list: Option<String>,
    },
    Boolean,
    Date,
    ObjectRef {
        /// Key of the type this reference points at.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        type_key: Option<String>,
    },
    FileRef {
        #[serde(default, skip_serializing_if = "is_false")]
        media: bool,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum TextFormConfig {
    #[default]
    Short,
    Long,
}

impl TextFormConfig {
    fn is_short(&self) -> bool {
        matches!(self, Self::Short)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum TypeKindConfig {
    #[default]
    Entity,
    Link,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CardinalityConfig {
    One,
    Many,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LinkLabelConfig {
    pub key: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
}

/// Ends of a link type. Every type is named by key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LinkSpecConfig {
    pub from_types: Vec<String>,
    pub to_types: Vec<String>,
    pub from_label: LinkLabelConfig,
    pub to_label: LinkLabelConfig,
    pub from_cardinality: CardinalityConfig,
    pub to_cardinality: CardinalityConfig,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TypeConfig {
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub singular: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub plural: BTreeMap<String, String>,
    /// Key of the attribute copied into the object key.
    pub key_attribute: String,
    #[serde(default)]
    pub attributes: Vec<String>,
    /// Keys of the structures this type may be placed in. Missing means any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub structures: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub defaults: BTreeMap<String, String>,
    #[serde(default)]
    pub kind: TypeKindConfig,
    /// Present only when `kind` is `link`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<LinkSpecConfig>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StructureConfig {
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
    #[serde(default)]
    pub groups: Vec<GroupConfig>,
    #[serde(default)]
    pub classes: Vec<ClassConfig>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupConfig {
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub labels: BTreeMap<String, String>,
    /// Key of the parent group in the same structure.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    #[serde(default)]
    pub attributes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClassConfig {
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    /// Key of the group this class belongs to.
    pub group: String,
    /// Key of the parent class.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    #[serde(default)]
    pub attributes: Vec<String>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

fn default_true() -> bool {
    true
}

fn is_true(value: &bool) -> bool {
    *value
}

/// JSON Schema for every document kind. The committed copy lives in
/// `schemas/config/braian.io-v1.schema.json`.
pub fn schema() -> schemars::Schema {
    schemars::schema_for!(ConfigDocument)
}

#[cfg(test)]
mod tests {
    #[test]
    fn committed_schema_matches_the_generated_one() {
        let generated = format!(
            "{}\n",
            serde_json::to_string_pretty(&super::schema()).expect("schema serializes")
        );
        let committed = include_str!("../../../schemas/config/braian.io-v1.schema.json");
        assert_eq!(
            committed, generated,
            "schemas/config/braian.io-v1.schema.json is stale. Run `just config-schema`."
        );
    }
}
