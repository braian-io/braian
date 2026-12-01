//! Objects a merge run created are removed. A later merge patch on an object
//! that already existed, or an origin that is incomplete, leaves the object.

use std::collections::BTreeMap;

use braian_model::{ObjectPatch, Uuid};
use braian_rules::CompiledModel;
use braian_store::testing::TestDb;
use braian_store::{Actor, BatchKind, ObjectOp, PrincipalKind, scope_origin};
use braian_synth::{EditKind, Tier, definitions, edits, objects};
use serde_json::json;

fn actor(principal: braian_store::PrincipalId) -> Actor {
    Actor {
        actor: principal,
        on_behalf_of: None,
        kind: BatchKind::Interactive,
        source: "test".into(),
    }
}

fn origin(source_key: &str) -> String {
    json!({
        "profile": "sap-brand",
        "profile_revision": 1,
        "source_catalog": "018f1000-0000-7000-8000-000000000002",
        "source_object": Uuid::now_v7().to_string(),
        "source_key": source_key
    })
    .to_string()
}

#[tokio::test]
async fn merge_created_objects_are_removed_and_patched_objects_stay() {
    let db = TestDb::create().await;
    let defs = definitions(Tier::Light, 7);
    let model = CompiledModel::compile(&defs).unwrap();
    let human = db
        .store()
        .create_principal(PrincipalKind::Human, "ada")
        .await
        .unwrap();
    let who = actor(human);
    db.store().put_definitions(&who, &defs).await.unwrap();

    let mut sample = objects(&defs, Tier::Light, 7, 3);
    assert!(model.validate(&sample[0]).is_empty());
    let created = sample.remove(0);
    let patched = sample.remove(0);
    let ambiguous = sample.remove(0);
    let created_id = created.id;
    let patched_id = patched.id;
    let ambiguous_id = ambiguous.id;

    scope_origin(origin("SAP-1001"), async {
        db.store()
            .write_batch(&who, vec![ObjectOp::Create(created)])
            .await
            .unwrap();
    })
    .await;

    db.store()
        .write_batch(&who, vec![ObjectOp::Create(patched.clone())])
        .await
        .unwrap();
    let edit = edits(&defs, Tier::Light, 7, EditKind::OneLanguage, 0..1)
        .next()
        .unwrap();
    scope_origin(origin("PROD-OAT"), async {
        db.store()
            .write_batch(
                &who,
                vec![ObjectOp::Update {
                    id: patched_id,
                    patch: ObjectPatch {
                        values: edit.patch.clone(),
                        groups: BTreeMap::new(),
                    },
                    base_version: 1,
                    read_version: 1,
                }],
            )
            .await
            .unwrap();
    })
    .await;

    let incomplete = json!({
        "profile": "sap-brand",
        "profile_revision": 1,
        "source_catalog": "018f1000-0000-7000-8000-000000000002",
        "source_object": Uuid::now_v7().to_string(),
        "source_key": ""
    })
    .to_string();
    scope_origin(incomplete, async {
        db.store()
            .write_batch(&who, vec![ObjectOp::Create(ambiguous)])
            .await
            .unwrap();
    })
    .await;

    for table in [
        "merge_profiles",
        "merge_profile_revisions",
        "merge_links",
        "merge_run_rows",
        "ownership_revisions",
        "consumer_cursor",
    ] {
        assert!(
            !db.store().relation_exists(table).await.unwrap(),
            "{table} should be gone"
        );
    }
    for table in ["catalogs", "objects", "definition_revisions"] {
        assert!(
            db.store().relation_exists(table).await.unwrap(),
            "{table} must stay"
        );
    }
    assert!(db.store().column_exists("changes", "origin").await.unwrap());

    let removed = db.store().remove_merge_created_objects().await.unwrap();
    assert_eq!(removed.len(), 1, "{removed:?}");
    assert_eq!(removed[0].0, created_id.as_uuid());
    assert!(db.store().get_object(created_id).await.unwrap().is_none());
    assert!(db.store().get_object(patched_id).await.unwrap().is_some());
    assert!(db.store().get_object(ambiguous_id).await.unwrap().is_some());

    let again = db.store().remove_merge_created_objects().await.unwrap();
    assert!(again.is_empty(), "{again:?}");
    assert!(db.store().get_object(patched_id).await.unwrap().is_some());
}
