//! The activity API returns only the caller's persisted writes.

use std::collections::BTreeMap;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use braian_api::router;
use braian_store::testing::TestDb;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

const TOKENS: &str = "ada:human:token-ada;bea:human:token-bea;bot:agent@ada:token-bot";
const ADA: &str = "token-ada";
const BEA: &str = "token-bea";
const AGENT: &str = "token-bot";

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

async fn call(
    app: &axum::Router,
    method: &str,
    path: &str,
    token: Option<&str>,
    extra: &[(&str, &str)],
    body: Option<&str>,
) -> (StatusCode, BTreeMap<String, String>, Value) {
    let path = braian_api::scoped_data_path(path);
    let mut builder = Request::builder().method(method).uri(path);
    if let Some(token) = token {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    for (name, value) in extra {
        builder = builder.header(*name, *value);
    }
    let request = builder
        .body(match body {
            Some(body) => Body::from(body.to_owned()),
            None => Body::empty(),
        })
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let mut headers = BTreeMap::new();
    for (name, value) in response.headers() {
        if let Ok(text) = value.to_str() {
            headers.insert(name.as_str().to_owned(), text.to_owned());
        }
    }
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let json = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or_else(|_| json!(String::from_utf8_lossy(&bytes)))
    };
    (status, headers, json)
}

async fn app() -> (TestDb, axum::Router) {
    load_env();
    let db = TestDb::create().await;
    let identities = braian_api::identities(db.store(), TOKENS).await.unwrap();
    let actor = identities
        .iter()
        .find(|item| item.handle == "ada")
        .expect("ada")
        .actor
        .clone();
    let app = router(db.store().clone(), identities);
    let defs: braian_model::DefinitionSet =
        serde_json::from_str(include_str!("../../../testdata/rules/definitions.json")).unwrap();
    db.store().put_definitions(&actor, &defs).await.unwrap();
    (db, app)
}

async fn create_item(app: &axum::Router, token: &str, sku: &str) -> Value {
    let (status, _, body) = call(
        app,
        "POST",
        "/v1/objects",
        Some(token),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"type":"item","values":{{"sku":"{sku}","name":{{"sv":"{sku}"}}}}}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body
}

#[tokio::test]
async fn activity_requires_a_token_and_hides_other_people() {
    let (_db, app) = app().await;
    let (status, _, body) = call(&app, "GET", "/v1/activity", None, &[], None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");

    let created = create_item(&app, ADA, "SKU-ACT-1").await;
    let id = created["id"].as_str().unwrap();

    let (status, _, mine) = call(&app, "GET", "/v1/activity", Some(ADA), &[], None).await;
    assert_eq!(status, StatusCode::OK, "{mine}");
    let items = mine["items"].as_array().unwrap();
    assert!(
        items
            .iter()
            .any(|row| row["entity"]["id"] == id && row["kind"] == "create"),
        "{mine}"
    );
    let created_row = items
        .iter()
        .find(|row| row["entity"]["id"] == id && row["kind"] == "create")
        .unwrap();
    for line in created_row["delta"].as_array().into_iter().flatten() {
        let field = line["field"].as_str().unwrap_or("");
        assert!(
            Uuid::parse_str(field).is_err(),
            "activity change field stayed a raw id: {created_row}"
        );
        assert!(!field.is_empty(), "{created_row}");
    }
    assert!(
        created_row["delta"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|line| line["field"] == "Name"
                || line["field"] == "Namn"
                || line["field"] == "name"),
        "{created_row}"
    );

    let (status, _, theirs) = call(&app, "GET", "/v1/activity", Some(BEA), &[], None).await;
    assert_eq!(status, StatusCode::OK, "{theirs}");
    assert!(
        theirs["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|row| row["entity"]["id"] != id),
        "{theirs}"
    );

    let (status, _, agent) = call(&app, "GET", "/v1/activity", Some(AGENT), &[], None).await;
    assert_eq!(status, StatusCode::OK, "{agent}");
    assert!(
        agent["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["entity"]["id"] == id),
        "{agent}"
    );
}

#[tokio::test]
async fn activity_pages_filters_and_marks_deleted_objects() {
    let (_db, app) = app().await;
    let first = create_item(&app, ADA, "SKU-ACT-A").await;
    let second = create_item(&app, ADA, "SKU-ACT-B").await;
    let id = first["id"].as_str().unwrap();

    let (status, _, page) = call(&app, "GET", "/v1/activity?limit=1", Some(ADA), &[], None).await;
    assert_eq!(status, StatusCode::OK, "{page}");
    assert_eq!(page["items"].as_array().unwrap().len(), 1);
    let next = page["next"].as_str().expect("cursor");
    let (status, _, older) = call(
        &app,
        "GET",
        &format!("/v1/activity?limit=1&before={}", urlencoding_lite(next)),
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{older}");
    assert_ne!(page["items"][0]["id"], older["items"][0]["id"]);

    let (status, _, bad) = call(
        &app,
        "GET",
        "/v1/activity?before=not-a-cursor",
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    assert_eq!(bad["code"], "invalid_cursor");

    let (status, _, creates) = call(
        &app,
        "GET",
        "/v1/activity?kind=create",
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{creates}");
    assert!(
        creates["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|row| row["kind"] == "create"),
        "{creates}"
    );

    let (status, _, deleted) = call(
        &app,
        "DELETE",
        &format!("/v1/objects/{id}"),
        Some(ADA),
        &[("if-match", "1")],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{deleted}");

    let (status, _, after) = call(
        &app,
        "GET",
        "/v1/activity?kind=delete",
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{after}");
    let row = after["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["entity"]["id"] == id)
        .unwrap_or_else(|| panic!("{after}"));
    assert_eq!(row["entity"]["deleted"], true);
    assert_eq!(row["kind"], "delete");
    let _ = second;

    let (status, _, listed) = call(&app, "GET", "/v1/activity?limit=1", Some(ADA), &[], None).await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    let catalog = listed["items"][0]["catalog"]["key"]
        .as_str()
        .expect("catalog key");
    let (status, _, scoped) = call(
        &app,
        "GET",
        &format!("/v1/activity?catalog={catalog}"),
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{scoped}");
    assert!(
        scoped["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|row| row["catalog"]["key"] == catalog),
        "{scoped}"
    );

    let (status, _, missing) = call(
        &app,
        "GET",
        "/v1/activity?catalog=no-such-catalog",
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{missing}");

    let (status, _, future) = call(
        &app,
        "GET",
        "/v1/activity?from=2099-01-01T00:00:00Z",
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{future}");
    assert!(future["items"].as_array().unwrap().is_empty(), "{future}");

    let (status, _, bad_time) = call(
        &app,
        "GET",
        "/v1/activity?from=yesterday",
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{bad_time}");
    assert_eq!(bad_time["code"], "invalid_time");
}

#[tokio::test]
async fn activity_change_values_are_human_readable() {
    let (_db, app) = app().await;
    let created = create_item(&app, ADA, "SKU-ACT-FMT").await;
    let id = created["id"].as_str().unwrap();
    let version = created["version"].as_i64().unwrap_or(1);

    let (status, _, patched) = call(
        &app,
        "PATCH",
        &format!("/v1/objects/{id}"),
        Some(ADA),
        &[("content-type", "application/json"), ("if-match", &version.to_string())],
        Some(r#"{"values":{"name":{"en":"Readable name","sv":"Läsbart namn"}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{patched}");

    let (status, _, page) = call(
        &app,
        "GET",
        "/v1/activity?kind=edit",
        Some(ADA),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{page}");
    let row = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["entity"]["id"] == id)
        .unwrap_or_else(|| panic!("{page}"));
    let delta = row["delta"].as_array().expect("delta");
    assert!(!delta.is_empty(), "{row}");
    for line in delta {
        let before = line["before"].as_str().unwrap_or("");
        let after = line["after"].as_str().unwrap_or("");
        assert!(
            !before.contains('{') && !after.contains('{'),
            "activity change still had raw JSON: {row}"
        );
    }
}

#[tokio::test]
async fn activity_operation_reads_the_same_page() {
    let (_db, app) = app().await;
    create_item(&app, ADA, "SKU-ACT-OP").await;
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/operations/activity",
        Some(ADA),
        &[("content-type", "application/json")],
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(
        body["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["kind"] == "create")
    );
}

fn urlencoding_lite(value: &str) -> String {
    value
        .replace('%', "%25")
        .replace('|', "%7C")
        .replace('+', "%2B")
        .replace(':', "%3A")
}
