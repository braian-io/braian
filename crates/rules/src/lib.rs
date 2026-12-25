//! Validation rules for Braian definitions and objects.
//!
//! The same crate compiles to `wasm32-unknown-unknown`. It does no I/O.
//! Rules live only on attributes. A type, and every structure group an object
//! belongs to, including ancestor groups, decide which attributes apply.
//! Older class lists still contribute the attributes of their group.

mod channel;
mod compile;
mod date;
mod validate;

pub use channel::{
    ChannelMissing, ChannelReadiness, ChannelRule, ChannelRuleBody, ChannelSpec, evaluate_channel,
    field_attribute_id, project_channel_payload,
};
pub use compile::{AttributeSource, CompiledModel, DefinitionError, EffectiveAttribute};
pub use validate::PatchReport;
