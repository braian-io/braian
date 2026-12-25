//! Activity lists only the signed-in person's writes and proposal decisions.

use braian_store::testing::TestDb;
use braian_store::{ActivityQuery, Actor, BatchKind, ObjectOp, PrincipalKind, activity_delta};
use braian_synth::{Tier, definitions, objects};
use uuid::Uuid;

fn actor(principal: braian_store::PrincipalId) -> Actor {
    Actor {
        actor: principal,
        on_behalf_of: None,
        kind: BatchKind::Interactive,
        source: "test".into(),
    }
}

fn query(principal: Uuid) -> ActivityQuery {
    ActivityQuery {
        principal,
        catalog_key: None,
        kinds: Vec::new(),
        q: None,
        from: None,
        to: None,
        before: None,
        limit: 50,
    }
}

async fn setup() -> (TestDb, Actor, Actor, braian_model::Object) {
    let db = TestDb::create().await;
    let defs = definitions(Tier::Light, 7);
    let ada = db
        .store()
        .create_principal(PrincipalKind::Human, "ada")
        .await
        .unwrap();
    let bea = db
        .store()
        .create_principal(PrincipalKind::Human, "bea")
        .await
        .unwrap();
    let who = actor(ada);
    db.store().put_definitions(&who, &defs).await.unwrap();
    let object = objects(&defs, Tier::Light, 7, 1).pop().unwrap();
    db.store()
        .write_batch(&who, vec![ObjectOp::Create(object.clone())])
        .await
        .unwrap();
    (db, who, actor(bea), object)
}

#[tokio::test]
async fn activity_hides_another_persons_writes() {
    let (db, who, other, object) = setup().await;
    let other_object = {
        let defs = definitions(Tier::Light, 7);
        braian_synth::objects_iter(&defs, Tier::Light, 7, 1..2)
            .next()
            .unwrap()
    };
    db.store()
        .write_batch(&other, vec![ObjectOp::Create(other_object)])
        .await
        .unwrap();

    let page = db
        .store()
        .list_activity(&query(who.actor.as_uuid()))
        .await
        .unwrap();
    assert!(
        page.items
            .iter()
            .any(|row| row.object_id == Some(object.id.as_uuid())),
        "{:?}",
        page.items.iter().map(|row| &row.id).collect::<Vec<_>>()
    );
    assert!(
        page.items
            .iter()
            .all(|row| row.actor == who.actor.as_uuid()
                || row.on_behalf_of == Some(who.actor.as_uuid())),
        "another person's rows leaked into activity"
    );
}

#[tokio::test]
async fn activity_pages_with_a_cursor_and_filters_kinds() {
    let (db, who, _other, object) = setup().await;
    db.store()
        .write_batch(
            &who,
            vec![ObjectOp::Delete {
                id: object.id,
                base_version: None,
            }],
        )
        .await
        .unwrap();

    let mut first = query(who.actor.as_uuid());
    first.limit = 1;
    let page = db.store().list_activity(&first).await.unwrap();
    assert_eq!(page.items.len(), 1);
    let cursor = page.next.expect("a second page");
    first.before = Some(cursor);
    let second = db.store().list_activity(&first).await.unwrap();
    assert!(!second.items.is_empty());
    assert_ne!(page.items[0].id, second.items[0].id);

    let mut creates = query(who.actor.as_uuid());
    creates.kinds = vec!["create".into()];
    let created = db.store().list_activity(&creates).await.unwrap();
    assert!(created.items.iter().all(|row| row.kind == "create"));
    assert!(
        created
            .items
            .iter()
            .any(|row| row.object_id == Some(object.id.as_uuid()))
    );

    let mut deletes = query(who.actor.as_uuid());
    deletes.kinds = vec!["delete".into()];
    let deleted = db.store().list_activity(&deletes).await.unwrap();
    assert!(
        deleted.items.iter().any(|row| {
            row.object_id == Some(object.id.as_uuid()) && row.object_deleted && row.kind == "delete"
        }),
        "{:?}",
        deleted
            .items
            .iter()
            .map(|row| (&row.kind, &row.op, row.object_id, row.object_deleted))
            .collect::<Vec<_>>()
    );
}

#[tokio::test]
async fn discarded_proposals_appear_for_the_person_who_closed_them() {
    let (db, who, other, _object) = setup().await;
    let id = Uuid::now_v7();
    db.store()
        .create_proposal(id, "Discard me", "user", who.actor, None, false, &[])
        .await
        .unwrap();
    let lock = db.store().claim_proposal(id).await.unwrap();
    db.store()
        .discard_proposal(id, lock.token(), who.actor)
        .await
        .unwrap();
    lock.release().await.unwrap();

    let mine = db
        .store()
        .list_activity(&query(who.actor.as_uuid()))
        .await
        .unwrap();
    assert!(mine.items.iter().any(|row| {
        row.proposal_id == Some(id)
            && row.kind == "proposal"
            && row.proposal_status.as_deref() == Some("discarded")
    }));

    let theirs = db
        .store()
        .list_activity(&query(other.actor.as_uuid()))
        .await
        .unwrap();
    assert!(theirs.items.iter().all(|row| row.proposal_id != Some(id)));
}

#[tokio::test]
async fn activity_filters_catalog_search_dates_and_restore() {
    let (db, who, _other, object) = setup().await;
    let stored = db
        .store()
        .get_object(object.id)
        .await
        .unwrap()
        .expect("created object");
    db.store()
        .write_batch(
            &who,
            vec![ObjectOp::Delete {
                id: object.id,
                base_version: None,
            }],
        )
        .await
        .unwrap();
    db.store().restore_object(&who, object.id).await.unwrap();

    let page = db
        .store()
        .list_activity(&query(who.actor.as_uuid()))
        .await
        .unwrap();
    let catalog = page
        .items
        .iter()
        .find(|row| row.object_id == Some(object.id.as_uuid()))
        .map(|row| row.catalog_key.clone())
        .expect("catalog on the created row");

    let mut by_catalog = query(who.actor.as_uuid());
    by_catalog.catalog_key = Some(catalog.clone());
    let catalog_page = db.store().list_activity(&by_catalog).await.unwrap();
    assert!(
        catalog_page
            .items
            .iter()
            .all(|row| row.catalog_key == catalog)
    );
    assert!(
        catalog_page
            .items
            .iter()
            .any(|row| row.object_id == Some(object.id.as_uuid()))
    );

    let mut missing = query(who.actor.as_uuid());
    missing.catalog_key = Some("no-such-catalog".into());
    let empty = db.store().list_activity(&missing).await.unwrap();
    assert!(empty.items.is_empty());

    if !stored.key.is_empty() {
        let mut search = query(who.actor.as_uuid());
        search.q = Some(stored.key.clone());
        let found = db.store().list_activity(&search).await.unwrap();
        assert!(
            found
                .items
                .iter()
                .any(|row| row.object_id == Some(object.id.as_uuid())),
            "{:?}",
            found
                .items
                .iter()
                .map(|row| &row.object_key)
                .collect::<Vec<_>>()
        );
    }

    let mut restores = query(who.actor.as_uuid());
    restores.kinds = vec!["restore".into()];
    let restored = db.store().list_activity(&restores).await.unwrap();
    assert!(
        restored.items.iter().any(|row| {
            row.object_id == Some(object.id.as_uuid())
                && row.kind == "restore"
                && !row.object_deleted
        }),
        "{:?}",
        restored
            .items
            .iter()
            .map(|row| (&row.kind, &row.op, row.object_id, row.object_deleted))
            .collect::<Vec<_>>()
    );

    let newest = page.items.first().expect("activity row").at;
    let mut future = query(who.actor.as_uuid());
    future.from = Some(newest + chrono::Duration::days(1));
    let none = db.store().list_activity(&future).await.unwrap();
    assert!(none.items.is_empty());

    let mut past = query(who.actor.as_uuid());
    past.to = Some(newest - chrono::Duration::days(1));
    let before = db.store().list_activity(&past).await.unwrap();
    assert!(before.items.is_empty());
}

#[test]
fn activity_delta_uses_stored_before_and_after_only() {
    let diff = serde_json::json!({
        "name": { "before": "Chair", "after": "Table" },
        "sku": { "before": "A", "after": "A" }
    });
    assert_eq!(
        activity_delta(Some(&diff)),
        vec![("name".into(), "Chair".into(), "Table".into())]
    );
}

#[test]
fn activity_delta_includes_group_moves() {
    let diff = serde_json::json!({
        "$groups": {
            "018f0000-0000-7000-8000-000000000201": {
                "before": "018f0000-0000-7000-8000-000000000301",
                "after": "018f0000-0000-7000-8000-000000000302"
            }
        }
    });
    let lines = activity_delta(Some(&diff));
    assert_eq!(lines.len(), 1);
    assert!(lines[0].0.starts_with("$groups:"));
}
