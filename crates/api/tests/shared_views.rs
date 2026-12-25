//! HTTP rules for sharing a saved view.

use axum::body::Body;
use axum::http::{Request, StatusCode};
use braian_api::router;
use braian_store::testing::TestDb;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

fn load_env() {
    if std::env::var_os("BRAIAN_TEST_DATABASE_URL").is_some() {
        return;
    }
    let Ok(start) = std::env::current_dir() else {
        return;
    };
    let mut dir = Some(start);
    for _ in 0..6 {
        let Some(current) = dir else { return };
        let path = current.join(".env");
        if let Ok(text) = std::fs::read_to_string(&path) {
            for line in text.lines() {
                let line = line.trim();
                if line.is_empty() || line.starts_with('#') {
                    continue;
                }
                let Some((key, value)) = line.split_once('=') else {
                    continue;
                };
                if std::env::var_os(key).is_none() {
                    unsafe { std::env::set_var(key, value.trim_matches('"')) };
                }
            }
            return;
        }
        dir = current.parent().map(std::path::Path::to_path_buf);
    }
}

async fn app() -> (TestDb, axum::Router) {
    load_env();
    let db = TestDb::create().await;
    let identities = braian_api::identities(db.store(), "ada:human:token-ada")
        .await
        .unwrap();
    let app = router(db.store().clone(), identities);
    (db, app)
}

async fn json_call(
    app: &axum::Router,
    method: &str,
    path: &str,
    cookie: &str,
    body: Option<&str>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header("cookie", cookie);
    if body.is_some() {
        builder = builder.header("content-type", "application/json");
    }
    let request = builder
        .body(Body::from(body.unwrap_or("").to_owned()))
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

async fn sign_in(
    app: &axum::Router,
    db: &TestDb,
    email: &str,
    role: &str,
    name: &str,
) -> (String, Uuid, Uuid) {
    let password = "secret-shared-views";
    let hash = braian_api::hash_password(password).unwrap();
    let user = db
        .store()
        .create_user(email, &hash, role, name)
        .await
        .unwrap()
        .id;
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
    let cookie = response
        .headers()
        .get("set-cookie")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .unwrap()
        .to_owned();
    let workspace = Uuid::now_v7();
    db.store()
        .save_workspace(workspace, user, name, false, None, &json!({}))
        .await
        .unwrap();
    (cookie, workspace, user)
}

async fn create_view(app: &axum::Router, cookie: &str, workspace: Uuid, title: &str) -> Uuid {
    let id = Uuid::now_v7();
    let (status, body) = json_call(
        app,
        "POST",
        "/v1/views",
        cookie,
        Some(
            &json!({
                "id": id,
                "workspace_id": workspace,
                "type": "graph",
                "title": title,
                "pane": "main",
                "position": 0,
                "state": { "layout": "cheese" },
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    id
}

#[tokio::test]
async fn owner_shares_recipient_reads_live_and_copies_non_owner_cannot_mutate() {
    let (db, app) = app().await;
    let (owner_cookie, owner_ws, _) =
        sign_in(&app, &db, "owner-views@braian.local", "editor", "Owner").await;
    let (recv_cookie, recv_ws, _) =
        sign_in(&app, &db, "recv-views@braian.local", "editor", "Recipient").await;
    let view = create_view(&app, &owner_cookie, owner_ws, "Cheese").await;

    let (status, hidden) = json_call(
        &app,
        "GET",
        &format!("/v1/views/{view}"),
        &recv_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{hidden}");

    let (status, shared) = json_call(
        &app,
        "POST",
        &format!("/v1/views/{view}/share"),
        &owner_cookie,
        Some(&json!({ "shared": true }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{shared}");
    assert_eq!(shared["visibility"], "shared");
    let token = shared["share_token"].as_str().expect("share token");

    let (status, listed) = json_call(&app, "GET", "/v1/shared-views", &recv_cookie, None).await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    let rows = listed["views"].as_array().expect("views");
    assert!(rows.iter().any(|row| row["id"] == json!(view)));
    assert_eq!(
        rows.iter().find(|row| row["id"] == json!(view)).unwrap()["owner_name"],
        "Owner"
    );

    let (status, opened) = json_call(
        &app,
        "POST",
        &format!("/v1/share/views/{token}"),
        &recv_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{opened}");
    assert_eq!(opened["id"], json!(view));

    let (status, workspace) = json_call(
        &app,
        "GET",
        &format!("/v1/workspaces/{recv_ws}"),
        &recv_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{workspace}");
    let views = workspace["views"].as_array().unwrap();
    let live = views.iter().find(|row| row["id"] == json!(view)).unwrap();
    assert_eq!(live["owner_name"], "Owner");
    assert_eq!(live["can_edit"], false);

    let (status, denied) = json_call(
        &app,
        "POST",
        "/v1/views",
        &recv_cookie,
        Some(
            &json!({
                "id": view,
                "workspace_id": recv_ws,
                "type": "graph",
                "title": "Hijack",
                "state": { "layout": "stolen" },
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{denied}");
    assert_eq!(denied["code"], "view_forbidden");

    let (status, unshare_denied) = json_call(
        &app,
        "POST",
        &format!("/v1/views/{view}/share"),
        &recv_cookie,
        Some(&json!({ "shared": false }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{unshare_denied}");

    let (status, owner_saved) = json_call(
        &app,
        "POST",
        "/v1/views",
        &owner_cookie,
        Some(
            &json!({
                "id": view,
                "workspace_id": owner_ws,
                "type": "graph",
                "title": "Cheese",
                "state": { "layout": "gouda" },
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{owner_saved}");

    let (status, live_after) = json_call(
        &app,
        "GET",
        &format!("/v1/views/{view}"),
        &recv_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{live_after}");
    assert_eq!(live_after["state"]["layout"], "gouda");

    let (status, copied) = json_call(
        &app,
        "POST",
        &format!("/v1/views/{view}/copy"),
        &recv_cookie,
        Some(&json!({ "workspace_id": recv_ws }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{copied}");
    let copy_id = copied["id"].as_str().unwrap();
    assert_ne!(copy_id, view.to_string());
    assert_eq!(copied["view"]["visibility"], "private");
    assert_eq!(copied["view"]["can_edit"], true);
    assert_eq!(copied["view"]["state"]["layout"], "gouda");

    let (status, owner_again) = json_call(
        &app,
        "POST",
        "/v1/views",
        &owner_cookie,
        Some(
            &json!({
                "id": view,
                "workspace_id": owner_ws,
                "type": "graph",
                "title": "Cheese",
                "state": { "layout": "brie" },
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{owner_again}");
    let copy_uuid = Uuid::parse_str(copy_id).unwrap();
    let stored = db.store().view_state(copy_uuid).await.unwrap().unwrap();
    assert_eq!(stored["layout"], "gouda");

    let (status, stopped) = json_call(
        &app,
        "POST",
        &format!("/v1/views/{view}/share"),
        &owner_cookie,
        Some(&json!({ "shared": false }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{stopped}");
    let (status, gone) = json_call(
        &app,
        "GET",
        &format!("/v1/views/{view}"),
        &recv_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{gone}");
}

#[tokio::test]
async fn admin_can_unshare_another_users_view() {
    let (db, app) = app().await;
    let (owner_cookie, owner_ws, _) = sign_in(
        &app,
        &db,
        "owner-admin-share@braian.local",
        "editor",
        "Owner",
    )
    .await;
    let (admin_cookie, _, _) =
        sign_in(&app, &db, "admin-share@braian.local", "admin", "Admin").await;
    let view = create_view(&app, &owner_cookie, owner_ws, "Admin share").await;
    let (status, shared) = json_call(
        &app,
        "POST",
        &format!("/v1/views/{view}/share"),
        &owner_cookie,
        Some(&json!({ "shared": true }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{shared}");
    let (status, stopped) = json_call(
        &app,
        "POST",
        &format!("/v1/views/{view}/share"),
        &admin_cookie,
        Some(&json!({ "shared": false }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{stopped}");
    assert_eq!(stopped["visibility"], "private");
}
