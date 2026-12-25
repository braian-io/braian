//! Store rules for sharing a saved view.

use braian_store::testing::TestDb;
use serde_json::json;
use uuid::Uuid;

async fn user(db: &TestDb, email: &str, name: &str) -> Uuid {
    db.store()
        .create_user(email, "x", "editor", name)
        .await
        .unwrap()
        .id
}

#[tokio::test]
async fn owner_shares_and_recipient_reads_live_state_then_copies() {
    let db = TestDb::create().await;
    let owner = user(&db, "owner-share@example.com", "Owner").await;
    let recipient = user(&db, "recv-share@example.com", "Recipient").await;
    let workspace = Uuid::now_v7();
    db.store()
        .save_workspace(workspace, owner, "Owner space", false, None, &json!({}))
        .await
        .unwrap();
    let view = Uuid::now_v7();
    db.store()
        .save_view(
            view,
            workspace,
            "object_table",
            "Cheese",
            "main",
            0,
            &json!({"filter": "cheese"}),
        )
        .await
        .unwrap();

    let access = db.store().view_access(view).await.unwrap().unwrap();
    assert_eq!(access.owner_id, owner);
    assert!(!access.shared);
    assert!(!access.can_read(recipient, false, false));

    let shared = db
        .store()
        .set_view_shared(view, true)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(shared["visibility"], "shared");
    let token = shared["share_token"].as_str().unwrap().to_owned();
    assert!(!token.is_empty());

    db.store()
        .update_view_state(view, &json!({"filter": "gouda"}))
        .await
        .unwrap();
    let live = db
        .store()
        .get_view_for(view, recipient, false)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(live["state"]["filter"], "gouda");
    assert_eq!(live["owner_name"], "Owner");
    assert_eq!(live["can_edit"], false);
    assert_eq!(live["share_token"], token);

    let found = db.store().view_by_share_token(&token).await.unwrap();
    assert_eq!(found, Some(view));

    let recv_ws = Uuid::now_v7();
    db.store()
        .save_workspace(recv_ws, recipient, "Mine", false, None, &json!({}))
        .await
        .unwrap();
    let listed = db
        .store()
        .workspace_views_for(recv_ws, recipient, false)
        .await
        .unwrap();
    assert!(listed.iter().any(|row| row["id"] == json!(view)));

    let (copy_id, _) = db
        .store()
        .copy_view(view, recv_ws, recipient)
        .await
        .unwrap()
        .unwrap();
    let copy = db
        .store()
        .get_view_for(copy_id, recipient, false)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(copy["owner_id"], json!(recipient));
    assert_eq!(copy["visibility"], "private");
    assert_eq!(copy["state"]["filter"], "gouda");

    db.store()
        .update_view_state(view, &json!({"filter": "brie"}))
        .await
        .unwrap();
    let copy_after = db.store().view_state(copy_id).await.unwrap().unwrap();
    assert_eq!(copy_after["filter"], "gouda");

    db.store().set_view_shared(view, false).await.unwrap();
    assert!(
        db.store()
            .get_view_for(view, recipient, false)
            .await
            .unwrap()
            .is_none()
    );
    assert!(
        db.store()
            .view_by_share_token(&token)
            .await
            .unwrap()
            .is_none()
    );
}
