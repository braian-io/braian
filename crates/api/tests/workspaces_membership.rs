mod common;
use axum::http::StatusCode;
use braian_store::testing::TestDb;
use common::{call_cookie as call, login_editor as login};
use serde_json::json;
use uuid::Uuid;

async fn app() -> (TestDb, axum::Router) {
    common::app_with_defs("ada:human:token-ada").await
}

async fn save_ws(db: &TestDb, owner: Uuid, name: &str) -> Uuid {
    let id = Uuid::now_v7();
    db.store()
        .save_workspace(id, owner, name, false, None, &json!({}))
        .await
        .unwrap();
    id
}

async fn save_view(db: &TestDb, workspace: Uuid, title: &str) -> Uuid {
    db.store()
        .register_view_type("table", "Table", None)
        .await
        .unwrap();
    let id = Uuid::now_v7();
    db.store()
        .save_view(id, workspace, "table", title, "main", 0, &json!({}))
        .await
        .unwrap();
    id
}

struct Pair {
    #[allow(dead_code)]
    a: Uuid,
    cookie_a: String,
    #[allow(dead_code)]
    b: Uuid,
    cookie_b: String,
    b_ws: Uuid,
    b_view: Uuid,
}

async fn pair(app: &axum::Router, db: &TestDb, tag: &str) -> Pair {
    let (a, cookie_a) = login(app, db, &format!("mem-a-{tag}@braian.local"), "secret").await;
    let (b, cookie_b) = login(app, db, &format!("mem-b-{tag}@braian.local"), "secret").await;
    let _a_ws = save_ws(db, a, "A ws").await;
    let b_ws = save_ws(db, b, "B ws").await;
    let b_view = save_view(db, b_ws, "B view").await;
    Pair {
        a,
        cookie_a,
        b,
        cookie_b,
        b_ws,
        b_view,
    }
}

#[tokio::test]
async fn get_workspace_foreign_is_not_found() {
    let (db, app) = app().await;
    let p = pair(&app, &db, "get").await;
    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{}", p.b_ws),
        Some(&p.cookie_a),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{}", p.b_ws),
        Some(&p.cookie_b),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["name"], "B ws");
}

#[tokio::test]
async fn save_workspace_cannot_overwrite_foreign() {
    let (db, app) = app().await;
    let p = pair(&app, &db, "save").await;
    let (status, body) = call(
        &app,
        "POST",
        "/v1/workspaces",
        Some(&p.cookie_a),
        Some(
            &json!({
                "id": p.b_ws,
                "name": "Hijacked",
                "locked": true,
                "layout": {}
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{}", p.b_ws),
        Some(&p.cookie_b),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["name"], "B ws");
    assert_eq!(body["locked"], false);
}

#[tokio::test]
async fn workspace_state_foreign_is_not_found() {
    let (db, app) = app().await;
    let p = pair(&app, &db, "state").await;
    // The owner write below must be a strict layout. A legacy `{ tabs: [] }`
    // document is rejected with 422 before it can prove membership.
    let doc = json!({
        "environment": "default",
        "document": {
            "id": p.b_ws,
            "title": "B",
            "layout": { "type": "tabs", "views": [], "active": 0 }
        }
    })
    .to_string();

    let (status, body) = call(
        &app,
        "PUT",
        &format!("/v1/workspaces/{}/state", p.b_ws),
        Some(&p.cookie_a),
        Some(&doc),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{}/state", p.b_ws),
        Some(&p.cookie_a),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    let (status, body) = call(
        &app,
        "DELETE",
        &format!("/v1/workspaces/{}/state", p.b_ws),
        Some(&p.cookie_a),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    // B can write and read their own state.
    let (status, body) = call(
        &app,
        "PUT",
        &format!("/v1/workspaces/{}/state", p.b_ws),
        Some(&p.cookie_b),
        Some(&doc),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{}/state", p.b_ws),
        Some(&p.cookie_b),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body["document"].is_object());
}

#[tokio::test]
async fn save_view_foreign_workspace_is_not_found() {
    let (db, app) = app().await;
    let p = pair(&app, &db, "view").await;
    let (status, body) = call(
        &app,
        "POST",
        "/v1/views",
        Some(&p.cookie_a),
        Some(
            &json!({
                "workspace_id": p.b_ws,
                "type": "table",
                "title": "Stolen",
                "pane": "main",
                "position": 1,
                "state": {}
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    // Overwrite existing foreign view id also 404.
    let (status, body) = call(
        &app,
        "POST",
        "/v1/views",
        Some(&p.cookie_a),
        Some(
            &json!({
                "id": p.b_view,
                "workspace_id": p.b_ws,
                "type": "table",
                "title": "Renamed by A",
                "pane": "main",
                "position": 0,
                "state": {}
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/workspaces/{}", p.b_ws),
        Some(&p.cookie_b),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let views = body["views"].as_array().cloned().unwrap_or_default();
    assert!(
        views
            .iter()
            .any(|view| view["id"] == p.b_view.to_string() && view["title"] == "B view"),
        "{views:?}"
    );
}

#[tokio::test]
async fn column_prefs_foreign_view_is_not_found() {
    let (db, app) = app().await;
    let p = pair(&app, &db, "prefs").await;
    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/views/{}/column-prefs", p.b_view),
        Some(&p.cookie_a),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    let (status, body) = call(
        &app,
        "PUT",
        &format!("/v1/views/{}/column-prefs", p.b_view),
        Some(&p.cookie_a),
        Some(
            &json!({ "environment": "default", "document": { "version": 2, "columns": [] } })
                .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    let (status, body) = call(
        &app,
        "DELETE",
        &format!("/v1/views/{}/column-prefs", p.b_view),
        Some(&p.cookie_a),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{body}");

    let (status, body) = call(
        &app,
        "GET",
        &format!("/v1/views/{}/column-prefs", p.b_view),
        Some(&p.cookie_b),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
}
