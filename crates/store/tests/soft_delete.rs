use braian_model::ObjectId;
use braian_store::testing::TestDb;
use braian_store::{Actor, BatchKind, CatalogId, ObjectOp, PrincipalKind};
use braian_synth::{Tier, definitions, objects, objects_iter};
use uuid::Uuid;

fn actor(principal: braian_store::PrincipalId) -> Actor {
    Actor {
        actor: principal,
        on_behalf_of: None,
        kind: BatchKind::Interactive,
        source: "test".into(),
    }
}

async fn setup() -> (
    TestDb,
    Actor,
    braian_model::DefinitionSet,
    braian_model::Object,
) {
    let db = TestDb::create().await;
    let defs = definitions(Tier::Light, 7);
    let human = db
        .store()
        .create_principal(PrincipalKind::Human, "ada")
        .await
        .unwrap();
    let who = actor(human);
    db.store().put_definitions(&who, &defs).await.unwrap();
    let object = objects(&defs, Tier::Light, 7, 1).pop().unwrap();
    db.store()
        .write_batch(&who, vec![ObjectOp::Create(object.clone())])
        .await
        .unwrap();
    (db, who, defs, object)
}

#[tokio::test]
async fn delete_hides_the_object_and_undelete_restores_it() {
    let (db, who, _defs, object) = setup().await;
    let key = db.store().get_object(object.id).await.unwrap().unwrap().key;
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
    assert!(
        db.store()
            .get_by_key(object.type_id, &key)
            .await
            .unwrap()
            .is_none()
    );
    let trash = db.store().list_trash(None).await.unwrap();
    assert!(
        trash
            .iter()
            .any(|row| row.kind == "object" && row.id == object.id.as_uuid())
    );

    db.store().restore_object(&who, object.id).await.unwrap();
    let found = db
        .store()
        .get_by_key(object.type_id, &key)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(found.object.id, object.id);
    assert!(found.deleted_at.is_none());
}

#[tokio::test]
async fn undelete_refuses_a_key_that_was_reused() {
    let (db, who, _defs, object) = setup().await;
    let key = db.store().get_object(object.id).await.unwrap().unwrap().key;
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
    let reused = braian_model::Object {
        id: ObjectId::from_uuid(Uuid::now_v7()),
        ..object.clone()
    };
    db.store()
        .write_batch(&who, vec![ObjectOp::Create(reused.clone())])
        .await
        .unwrap();
    let error = db
        .store()
        .restore_object(&who, object.id)
        .await
        .unwrap_err();
    assert!(
        error.to_string().contains("already uses the key"),
        "{error}"
    );
    assert_eq!(
        db.store()
            .get_by_key(object.type_id, &key)
            .await
            .unwrap()
            .unwrap()
            .object
            .id,
        reused.id
    );
    assert!(
        db.store()
            .get_object(object.id)
            .await
            .unwrap()
            .unwrap()
            .deleted_at
            .is_some()
    );
}

#[tokio::test]
async fn cleanup_removes_rows_older_than_thirty_days() {
    let (db, who, defs, fresh) = setup().await;
    let old = objects_iter(&defs, Tier::Light, 7, 1..2).next().unwrap();
    db.store()
        .write_batch(&who, vec![ObjectOp::Create(old.clone())])
        .await
        .unwrap();
    db.store()
        .write_batch(
            &who,
            vec![
                ObjectOp::Delete {
                    id: fresh.id,
                    base_version: None,
                },
                ObjectOp::Delete {
                    id: old.id,
                    base_version: None,
                },
            ],
        )
        .await
        .unwrap();

    let (client, connection) = tokio_postgres::connect(&db.database_url(), tokio_postgres::NoTls)
        .await
        .unwrap();
    tokio::spawn(async move {
        let _ = connection.await;
    });
    client
        .execute(
            "UPDATE objects SET deleted_at = now() - interval '31 days' WHERE id = $1",
            &[&old.id.as_uuid()],
        )
        .await
        .unwrap();

    let counts = db.store().purge_expired_soft_deletes().await.unwrap();
    assert_eq!(counts.objects, 1, "{counts:?}");
    assert!(db.store().get_object(old.id).await.unwrap().is_none());
    assert!(
        db.store()
            .get_object(fresh.id)
            .await
            .unwrap()
            .unwrap()
            .deleted_at
            .is_some()
    );
}

#[tokio::test]
async fn a_soft_deleted_link_side_can_be_reused() {
    let (db, who, defs, from) = setup().await;
    let mut extra = objects_iter(&defs, Tier::Light, 7, 1..4);
    let to = extra.next().unwrap();
    let link = extra.next().unwrap();
    let replacement = extra.next().unwrap();
    db.store()
        .write_batch(
            &who,
            vec![
                ObjectOp::Create(to.clone()),
                ObjectOp::Create(link.clone()),
                ObjectOp::Create(replacement.clone()),
            ],
        )
        .await
        .unwrap();
    let (client, connection) = tokio_postgres::connect(&db.database_url(), tokio_postgres::NoTls)
        .await
        .unwrap();
    tokio::spawn(async move {
        let _ = connection.await;
    });
    let link_type = Uuid::now_v7();
    client
        .execute(
            "INSERT INTO links (object_id, link_type_id, from_id, to_id, from_one, to_one)
             VALUES ($1, $2, $3, $4, true, false)",
            &[
                &link.id.as_uuid(),
                &link_type,
                &from.id.as_uuid(),
                &to.id.as_uuid(),
            ],
        )
        .await
        .unwrap();
    client
        .execute(
            "UPDATE links SET deleted_at = now() WHERE object_id = $1",
            &[&link.id.as_uuid()],
        )
        .await
        .unwrap();
    client
        .execute(
            "UPDATE objects SET deleted_at = now() WHERE id = $1",
            &[&link.id.as_uuid()],
        )
        .await
        .unwrap();
    client
        .execute(
            "INSERT INTO links (object_id, link_type_id, from_id, to_id, from_one, to_one)
             VALUES ($1, $2, $3, $4, true, false)",
            &[
                &replacement.id.as_uuid(),
                &link_type,
                &from.id.as_uuid(),
                &to.id.as_uuid(),
            ],
        )
        .await
        .expect("a soft-deleted one-side does not block a new link");

    let error = db.store().restore_object(&who, link.id).await.unwrap_err();
    assert!(
        error.to_string().contains("already uses that side"),
        "{error}"
    );
}

#[tokio::test]
async fn restore_brings_back_links_cascade_deleted_in_the_same_event() {
    let (db, who, mut defs, from) = setup().await;
    let extra: Vec<_> = objects_iter(&defs, Tier::Light, 7, 1..4).take(2).collect();
    let to = extra[0].clone();
    let other = extra[1].clone();
    db.store()
        .write_batch(
            &who,
            vec![
                ObjectOp::Create(to.clone()),
                ObjectOp::Create(other.clone()),
            ],
        )
        .await
        .unwrap();
    braian_model::apply_all(
        &mut defs,
        &[braian_model::ModelChange::CreateLinkType {
            key: "links_to".into(),
            label: "Links to".into(),
            from_types: vec!["item".into()],
            to_types: vec!["item".into()],
            from_key: "links_to".into(),
            from_label: "Links to".into(),
            to_key: "linked_from".into(),
            to_label: "Links from".into(),
            from_cardinality: "many".into(),
            to_cardinality: "many".into(),
            attributes: vec![],
        }],
    )
    .unwrap();
    defs.model_revision += 1;
    db.store().put_definitions(&who, &defs).await.unwrap();
    let link_type = defs
        .types
        .iter()
        .find(|item| item.key == "links_to")
        .unwrap()
        .id;
    let link_object = |_to_id| braian_model::Object {
        id: ObjectId::from_uuid(Uuid::now_v7()),
        type_id: link_type,
        model_revision: defs.model_revision,
        groups: Default::default(),
        values: Default::default(),
    };
    let same_event = link_object(to.id);
    let removed_earlier = link_object(other.id);
    for link in [&same_event, &removed_earlier] {
        db.store()
            .write_batch(
                &who,
                vec![ObjectOp::CreateLink {
                    object: (*link).clone(),
                    from_id: from.id,
                    to_id: if link.id == same_event.id {
                        to.id
                    } else {
                        other.id
                    },
                }],
            )
            .await
            .unwrap();
    }
    db.store()
        .write_batch(
            &who,
            vec![ObjectOp::Delete {
                id: removed_earlier.id,
                base_version: None,
            }],
        )
        .await
        .unwrap();

    db.store()
        .write_batch(
            &who,
            vec![ObjectOp::Delete {
                id: from.id,
                base_version: None,
            }],
        )
        .await
        .unwrap();
    assert!(
        db.store()
            .get_object(same_event.id)
            .await
            .unwrap()
            .unwrap()
            .deleted_at
            .is_some()
    );

    db.store().restore_object(&who, from.id).await.unwrap();
    let restored = db.store().get_object(same_event.id).await.unwrap().unwrap();
    assert!(restored.deleted_at.is_none(), "{restored:?}");
    assert!(
        db.store()
            .links_for(from.id)
            .await
            .unwrap()
            .iter()
            .any(|link| link.id == same_event.id)
    );
    assert!(
        db.store()
            .get_object(removed_earlier.id)
            .await
            .unwrap()
            .unwrap()
            .deleted_at
            .is_some()
    );
}

#[tokio::test]
async fn workspace_share_token_is_reusable_until_undelete() {
    let db = TestDb::create().await;
    let user = db
        .store()
        .create_user("ada@example.com", "hash", "editor", "Ada")
        .await
        .unwrap();
    let first = Uuid::now_v7();
    let second = Uuid::now_v7();
    db.store()
        .save_workspace(
            first,
            user.id,
            "First",
            false,
            Some("share-a"),
            &serde_json::json!({}),
        )
        .await
        .unwrap();
    db.store()
        .save_workspace(
            second,
            user.id,
            "Second",
            false,
            None,
            &serde_json::json!({}),
        )
        .await
        .unwrap();
    let view = Uuid::now_v7();
    db.store()
        .save_view(
            view,
            first,
            "object_table",
            "Table",
            "main",
            0,
            &serde_json::json!({}),
        )
        .await
        .unwrap();
    db.store().delete_workspace(first).await.unwrap();
    assert!(db.store().workspace(first).await.unwrap().is_none());
    let listed = db.store().list_workspaces(user.id).await.unwrap();
    let first_id = first.to_string();
    assert!(
        listed
            .iter()
            .all(|row| row["id"].as_str() != Some(first_id.as_str()))
    );
    let third = Uuid::now_v7();
    db.store()
        .save_workspace(
            third,
            user.id,
            "Third",
            false,
            Some("share-a"),
            &serde_json::json!({}),
        )
        .await
        .expect("deleted share token can be reused");
    let error = db.store().restore_workspace(first).await.unwrap_err();
    assert!(error.to_string().contains("share link"), "{error}");
    db.store().delete_workspace(third).await.unwrap();
    db.store().restore_workspace(first).await.unwrap();
    let restored = db.store().workspace(first).await.unwrap().unwrap();
    let views = restored["views"].as_array().unwrap();
    let view_id = view.to_string();
    assert_eq!(views.len(), 1);
    assert_eq!(views[0]["id"].as_str(), Some(view_id.as_str()));
}

#[tokio::test]
async fn catalog_key_can_be_reused_while_the_old_row_is_in_trash() {
    let db = TestDb::create().await;
    let defs = braian_synth::definitions(braian_synth::Tier::Light, 3);
    let human = db
        .store()
        .create_principal(PrincipalKind::Human, "ada")
        .await
        .unwrap();
    let who = actor(human);
    db.store().put_definitions(&who, &defs).await.unwrap();
    let old = CatalogId::new();
    db.store()
        .create_catalog(&who, old, "temp", "Temporary", "item", true)
        .await
        .unwrap();
    let (client, connection) = tokio_postgres::connect(&db.database_url(), tokio_postgres::NoTls)
        .await
        .unwrap();
    tokio::spawn(async move {
        let _ = connection.await;
    });
    client
        .execute(
            "UPDATE catalogs SET deleted_at = now() WHERE id = $1",
            &[&old.as_uuid()],
        )
        .await
        .unwrap();
    assert!(db.store().catalog_by_key("temp").await.unwrap().is_none());
    let renewed = CatalogId::new();
    db.store()
        .create_catalog(&who, renewed, "temp", "Again", "item", true)
        .await
        .unwrap();
    let error = db.store().restore_catalog(old.as_uuid()).await.unwrap_err();
    assert!(error.to_string().contains("key temp"), "{error}");
    assert_eq!(
        db.store().catalog_by_key("temp").await.unwrap().unwrap().id,
        renewed
    );
}

#[tokio::test]
async fn purge_removes_a_soft_deleted_object_permanently() {
    let (db, who, _defs, object) = setup().await;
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
    assert!(db.store().get_object(object.id).await.unwrap().is_some());
    db.store()
        .purge_trash("object", object.id.as_uuid())
        .await
        .unwrap();
    assert!(db.store().get_object(object.id).await.unwrap().is_none());
    let trash = db.store().list_trash(None).await.unwrap();
    assert!(
        !trash.iter().any(|row| row.id == object.id.as_uuid()),
        "{trash:?}"
    );
}

#[tokio::test]
async fn trash_list_omits_workspace_and_catalog_rows() {
    let db = TestDb::create().await;
    let user = db
        .store()
        .create_user("trash-filter@example.com", "hash", "editor", "Trash filter")
        .await
        .unwrap();
    let workspace = Uuid::now_v7();
    db.store()
        .save_workspace(
            workspace,
            user.id,
            "Gone workspace",
            false,
            None,
            &serde_json::json!({}),
        )
        .await
        .unwrap();
    db.store().delete_workspace(workspace).await.unwrap();
    let catalog = CatalogId::new();
    let who = actor(
        db.store()
            .create_principal(PrincipalKind::Human, "trash-filter")
            .await
            .unwrap(),
    );
    let defs = definitions(Tier::Light, 3);
    db.store().put_definitions(&who, &defs).await.unwrap();
    db.store()
        .create_catalog(&who, catalog, "trash-me", "Trash me", "item", true)
        .await
        .unwrap();
    let (client, connection) = tokio_postgres::connect(&db.database_url(), tokio_postgres::NoTls)
        .await
        .unwrap();
    tokio::spawn(async move {
        let _ = connection.await;
    });
    client
        .execute(
            "UPDATE catalogs SET deleted_at = now() WHERE id = $1",
            &[&catalog.as_uuid()],
        )
        .await
        .unwrap();
    let trash = db.store().list_trash(Some(user.id)).await.unwrap();
    assert!(
        !trash.iter().any(|row| row.kind == "workspace"),
        "{trash:?}"
    );
    assert!(
        !trash.iter().any(|row| row.kind == "catalog"),
        "{trash:?}"
    );
}
