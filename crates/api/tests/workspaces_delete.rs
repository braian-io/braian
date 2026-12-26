mod common;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use braian_api::router;
use braian_store::testing::TestDb;
use common::{call_cookie as call, load_env, login_editor as login};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

async fn app() -> (TestDb, axum::Router) {
    common::app_with_defs("ada:human:token-ada").await
}

async fn save_ws(db: &TestDb, owner: Uuid, name: &str, locked: bool) -> Uuid {
    let id = Uuid::now_v7();
    db.store()
        .save_workspace(id, owner, name, locked, None, &json!({}))
        .await
        .unwrap();
    id
}

#[tokio::test]
async fn delete_workspace_ok_leaves_objects() {
    let (db, app) = app().await;
    let (user, cookie) = login(&app, &db, "del-ok@braian.local", "secret-del").await;
    let keep = save_ws(&db, user, "Keep", false).await;
    let remove = save_ws(&db, user, "Remove", false).await;

    // Object not tied to workspace layout
    let builder = Request::builder()
        .method("POST")
        .uri("/v1/catalogs/master/objects")
        .header("cookie", &cookie)
        .header("content-type", "application/json");
    let request = builder
        .body(Body::from(
            r#"{"type":"item","groups":{"assortment":"root"},"values":{"sku":"DEL-1","name":{"en-GB":"Keep me"}}}"#
                .to_owned(),
        ))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let created: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(status, StatusCode::OK, "{created}");
    let object_id = created["id"].as_str().unwrap().to_owned();

    let (status, body) = call(
        &app,
        "DELETE",
        &format!("/v1/workspaces/{remove}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{remove}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{keep}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/objects/{object_id}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["id"], object_id);
}

#[tokio::test]
async fn delete_workspace_rejects_locked_and_last() {
    let (db, app) = app().await;
    let (user, cookie) = login(&app, &db, "del-lock@braian.local", "secret-del").await;
    let only = save_ws(&db, user, "Only", false).await;
    let (status, body) = call(
        &app,
        "DELETE",
        &format!("/v1/workspaces/{only}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "last_workspace");

    let locked = save_ws(&db, user, "Locked", true).await;
    let _spare = save_ws(&db, user, "Spare", false).await;
    let (status, body) = call(
        &app,
        "DELETE",
        &format!("/v1/workspaces/{locked}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["code"], "locked");
}

#[tokio::test]
async fn delete_workspace_rejects_agent() {
    load_env();
    let db = TestDb::create().await;
    let identities =
        braian_api::identities(db.store(), "ada:human:token-ada;bot:agent@ada:token-bot")
            .await
            .unwrap();
    let app = router(db.store().clone(), identities);
    let hash = braian_api::hash_password("secret-agent").unwrap();
    let user = db
        .store()
        .create_user("del-agent@braian.local", &hash, "editor", "Editor")
        .await
        .unwrap();
    let id = save_ws(&db, user.id, "A", false).await;
    let _ = save_ws(&db, user.id, "B", false).await;
    let builder = Request::builder()
        .method("DELETE")
        .uri(format!("/v1/workspaces/{id}"))
        .header("authorization", "Bearer token-bot");
    let request = builder.body(Body::empty()).unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn delete_workspace_foreign_member_is_not_found() {
    let (db, app) = app().await;
    let (user_a, cookie_a) = login(&app, &db, "del-a@braian.local", "secret-del").await;
    let (user_b, cookie_b) = login(&app, &db, "del-b@braian.local", "secret-del").await;
    let _spare_a = save_ws(&db, user_a, "A spare", false).await;
    let b_keep = save_ws(&db, user_b, "B keep", false).await;
    let b_target = save_ws(&db, user_b, "B target", false).await;

    let view_id = Uuid::now_v7();
    db.store()
        .register_view_type("table", "Table", None)
        .await
        .unwrap();
    db.store()
        .save_view(view_id, b_target, "table", "B view", "main", 0, &json!({}))
        .await
        .unwrap();

    let (status, body) = call(
        &app,
        "DELETE",
        &format!("/v1/workspaces/{b_target}"),
        Some(&cookie_a),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
    assert_eq!(body["code"], "not_found");

    // B still has the workspace and its view.
    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{b_target}"),
        Some(&cookie_b),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["name"], "B target");
    let views = body["views"].as_array().cloned().unwrap_or_default();
    assert!(
        views.iter().any(|view| view["id"] == view_id.to_string()),
        "expected view {view_id} to remain, got {views:?}"
    );

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{b_keep}"),
        Some(&cookie_b),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

#[tokio::test]
async fn deleted_workspace_is_restored_from_trash_without_listing_workspace_rows() {
    let (db, app) = app().await;
    let (user, cookie) = login(&app, &db, "trash@braian.local", "secret-del").await;
    let keep = save_ws(&db, user, "Keep", false).await;
    let remove = save_ws(&db, user, "Remove", false).await;
    let _ = keep;

    let (status, body) = call(
        &app,
        "DELETE",
        &format!("/v1/workspaces/{remove}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");

    let (status, listed) = call(&app, "GET", "/v1/workspaces", Some(&cookie), None).await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    assert!(
        !listed.to_string().contains(&remove.to_string()),
        "{listed}"
    );

    let (status, trash) = call(&app, "GET", "/v1/trash", Some(&cookie), None).await;
    assert_eq!(status, StatusCode::OK, "{trash}");
    let items = trash["items"].as_array().unwrap();
    assert!(
        !items
            .iter()
            .any(|item| item["kind"] == "workspace" && item["id"] == remove.to_string()),
        "internal workspace rows stay out of user trash: {trash}"
    );

    let (status, body) = call(
        &app,
        "POST",
        &format!("/v1/trash/workspace/{remove}/undelete"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{remove}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["name"], "Remove");
}
