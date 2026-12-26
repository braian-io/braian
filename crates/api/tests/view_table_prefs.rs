mod common;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use braian_store::testing::TestDb;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

async fn call(app: &axum::Router, path: &str, cookie: &str, body: &str) -> (StatusCode, Value) {
    let request = Request::builder()
        .method("POST")
        .uri(braian_api::scoped_data_path(path))
        .header("cookie", cookie)
        .header("content-type", "application/json")
        .body(Body::from(body.to_owned()))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let json = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or_else(|_| json!(String::from_utf8_lossy(&bytes)))
    };
    (status, json)
}

async fn app() -> (TestDb, axum::Router) {
    common::app_with_defs("ada:human:token-ada").await
}

async fn login(app: &axum::Router, db: &TestDb, email: &str, password: &str) -> String {
    let hash = braian_api::hash_password(password).unwrap();
    db.store()
        .create_user(email, &hash, "editor", "Editor")
        .await
        .unwrap();
    let request = Request::builder()
        .method("POST")
        .uri("/v1/login")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({ "email": email, "password": password }).to_string(),
        ))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    response
        .headers()
        .get("set-cookie")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .unwrap()
        .to_owned()
}

#[tokio::test]
async fn save_view_rejects_non_string_table_sort_and_normalizes_bare_column_ids() {
    let (db, app) = app().await;
    let cookie = login(&app, &db, "table-prefs@braian.local", "secret").await;
    let owner = db
        .store()
        .user_by_email("table-prefs@braian.local")
        .await
        .unwrap()
        .unwrap()
        .id;
    let workspace = Uuid::now_v7();
    let view = Uuid::now_v7();
    db.store()
        .save_workspace(workspace, owner, "Prefs", false, None, &json!({}))
        .await
        .unwrap();

    let body = json!({
        "id": view,
        "workspace_id": workspace,
        "type": "object_table",
        "title": "Items",
        "pane": "main",
        "position": 0,
        "state": { "table": { "sort": 42, "groupBy": "", "sizes": {} } }
    });
    let (status, _) = call(&app, "/v1/views", &cookie, &body.to_string()).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);

    let body = json!({
        "id": view,
        "workspace_id": workspace,
        "type": "object_table",
        "title": "Items",
        "pane": "main",
        "position": 0,
        "state": { "table": { "sort": "number", "groupBy": "missing", "sizes": {} } }
    });
    let (status, _) = call(&app, "/v1/views", &cookie, &body.to_string()).await;
    assert_eq!(status, StatusCode::OK);

    let stored = db.store().view_state(view).await.unwrap().unwrap();
    let sort = stored["table"]["sort"].as_str().unwrap();
    assert!(sort.ends_with(":asc"), "{sort}");
    assert_eq!(stored["table"]["groupBy"], "");
}
