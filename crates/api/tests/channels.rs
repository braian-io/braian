//! Channel publication: readiness, feed payloads, stale incomplete rows, and agent rules.

use std::collections::BTreeMap;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use braian_api::router;
use braian_store::testing::TestDb;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

const TOKENS: &str = "ada:human:token-ada;bot:agent@ada:token-bot;feed:integration:token-import";
const HUMAN: &str = "token-ada";
const AGENT: &str = "token-bot";
const IMPORT: &str = "token-import";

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

async fn selection_cookie(db: &TestDb, app: &axum::Router, email: &str) -> String {
    let hash = braian_api::hash_password("secret-channel").unwrap();
    db.store()
        .create_user(email, &hash, "admin", "Channel")
        .await
        .unwrap();
    let (status, headers, logged) = call(
        app,
        "POST",
        "/v1/login",
        None,
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"email":"{email}","password":"secret-channel"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{logged}");
    headers
        .get("set-cookie")
        .and_then(|value| value.split(';').next())
        .unwrap()
        .to_owned()
}

async fn create_item(app: &axum::Router, sku: &str, name_en: Option<&str>) -> String {
    create_item_in_group(app, sku, name_en, "root").await
}

async fn create_item_in_group(
    app: &axum::Router,
    sku: &str,
    name_en: Option<&str>,
    group: &str,
) -> String {
    let name = match name_en {
        Some(en) => format!(r#"{{"sv":"Namn","en-GB":"{en}"}}"#),
        None => r#"{"sv":"Namn"}"#.to_owned(),
    };
    let (status, _, body) = call(
        app,
        "POST",
        "/v1/objects",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"type":"item","groups":{{"assortment":"{group}"}},"values":{{"sku":"{sku}","name":{name}}}}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body["id"].as_str().unwrap().to_owned()
}

async fn manual_assortment(db: &TestDb, app: &axum::Router, cookie: &str) -> String {
    let (status, _, saved) = call(
        app,
        "POST",
        "/v1/assortments",
        None,
        &[("cookie", cookie), ("content-type", "application/json")],
        Some(r#"{"name":"Webshop items","type":"item","kind":"manual","query":{"hand":true}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let _ = db;
    saved["id"].as_str().unwrap().to_owned()
}

async fn add_member(app: &axum::Router, assortment: &str, object_id: &str) {
    let (status, _, body) = call(
        app,
        "POST",
        &format!("/v1/assortments/{assortment}/members"),
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(r#"{{"object_ids":["{object_id}"]}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

async fn create_channel(app: &axum::Router, assortment: &str) -> Value {
    let (status, _, body) = call(
        app,
        "POST",
        "/v1/channels",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{
                "key":"webshop",
                "name":"Webshop",
                "assortment_id":"{assortment}",
                "languages":["en-GB"],
                "fields":["sku","name"],
                "rules":[{{"attribute":"name"}}]
            }}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["mode"], "auto", "{body}");
    body
}

fn feed_ids(feed: &Value) -> Vec<String> {
    feed["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| item["object_id"].as_str().map(str::to_owned))
        .collect()
}

#[tokio::test]
async fn incomplete_object_is_absent_from_feed_and_reports_missing_language() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-incomplete@braian.local").await;
    let assortment = manual_assortment(&db, &app, &cookie).await;
    let object_id = create_item(&app, "CH-INC", None).await;
    add_member(&app, &assortment, &object_id).await;
    let channel = create_channel(&app, &assortment).await;
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    assert!(
        !feed_ids(&feed).contains(&object_id),
        "unready object leaked into the feed: {feed}"
    );

    let (status, _, summary) = call(
        &app,
        "GET",
        &format!("/v1/channels/{channel_id}/status"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{summary}");
    assert_eq!(summary["incomplete"], 1, "{summary}");
    let row = summary["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["object_id"] == object_id)
        .expect("status row");
    assert_eq!(row["status"], "incomplete", "{row}");
    assert_eq!(row["missing"][0]["attribute"], "name", "{row}");
    assert_eq!(row["missing"][0]["language"], "en-GB", "{row}");

    let (status, _, object_status) = call(
        &app,
        "GET",
        &format!("/v1/objects/{object_id}/channels"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{object_status}");
    let listed = object_status["channels"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["key"] == "webshop")
        .expect("object channel");
    assert_eq!(listed["status"], "incomplete", "{listed}");
    assert_eq!(listed["missing"][0]["attribute"], "name", "{listed}");
    assert_eq!(listed["missing"][0]["language"], "en-GB", "{listed}");
}

#[tokio::test]
async fn filling_required_field_publishes_only_configured_fields() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-ready@braian.local").await;
    let assortment = manual_assortment(&db, &app, &cookie).await;
    let object_id = create_item(&app, "CH-RDY", None).await;
    add_member(&app, &assortment, &object_id).await;
    create_channel(&app, &assortment).await;

    let (status, _, patched) = call(
        &app,
        "PATCH",
        &format!("/v1/objects/{object_id}"),
        Some(HUMAN),
        &[("content-type", "application/json"), ("if-match", "1")],
        Some(r#"{"values":{"name":{"en-GB":"Chair"},"active":true}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{patched}");

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(IMPORT),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    let item = feed["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["object_id"] == object_id)
        .unwrap_or_else(|| panic!("published object missing from feed: {feed}"));
    assert_eq!(item["status"], "published", "{item}");
    assert_eq!(item["stale"], false, "{item}");
    assert_eq!(item["payload"]["values"]["sku"], "CH-RDY", "{item}");
    assert_eq!(
        item["payload"]["values"]["name"]["en-GB"], "Chair",
        "{item}"
    );
    assert!(
        item["payload"]["values"].get("active").is_none(),
        "feed leaked a field the channel did not configure: {item}"
    );
    assert!(
        item["payload"]["values"]["name"].get("sv").is_none(),
        "feed leaked a language the channel did not configure: {item}"
    );
}

#[tokio::test]
async fn clearing_required_field_keeps_stale_payload_in_feed() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-stale@braian.local").await;
    let assortment = manual_assortment(&db, &app, &cookie).await;
    let object_id = create_item(&app, "CH-STL", Some("Chair")).await;
    add_member(&app, &assortment, &object_id).await;
    let channel = create_channel(&app, &assortment).await;
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    assert!(feed_ids(&feed).contains(&object_id), "{feed}");

    let (status, _, patched) = call(
        &app,
        "PATCH",
        &format!("/v1/objects/{object_id}"),
        Some(HUMAN),
        &[("content-type", "application/json"), ("if-match", "1")],
        Some(r#"{"values":{"name":{"en-GB":null}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{patched}");

    let (status, _, summary) = call(
        &app,
        "GET",
        &format!("/v1/channels/{channel_id}/status"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{summary}");
    let row = summary["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["object_id"] == object_id)
        .expect("status row");
    assert_eq!(row["status"], "incomplete", "{row}");
    assert_eq!(row["missing"][0]["attribute"], "name", "{row}");
    assert_eq!(row["missing"][0]["language"], "en-GB", "{row}");

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    let item = feed["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["object_id"] == object_id)
        .unwrap_or_else(|| panic!("stale payload left the feed: {feed}"));
    assert_eq!(item["status"], "incomplete", "{item}");
    assert_eq!(item["stale"], true, "{item}");
    assert_eq!(
        item["payload"]["values"]["name"]["en-GB"], "Chair",
        "{item}"
    );
}

#[tokio::test]
async fn agent_cannot_delete_channel_and_save_needs_approval() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-agent@braian.local").await;
    let assortment = manual_assortment(&db, &app, &cookie).await;
    let channel = create_channel(&app, &assortment).await;
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, blocked) = call(
        &app,
        "DELETE",
        &format!("/v1/channels/{channel_id}"),
        Some(AGENT),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{blocked}");
    assert_eq!(blocked["code"], "agent_cannot_delete", "{blocked}");

    let (status, _, ops) = call(&app, "GET", "/v1/operations", Some(AGENT), &[], None).await;
    assert_eq!(status, StatusCode::OK, "{ops}");
    let save = ops["operations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|op| op["name"] == "channel.save")
        .expect("channel.save");
    assert_eq!(save["needs_approval"], true, "{save}");

    let (status, _, proposed) = call(
        &app,
        "POST",
        "/v1/operations/channel.save",
        Some(AGENT),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"key":"agent-shop","name":"Agent shop","assortment_id":"{assortment}","fields":["sku"],"rules":[]}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{proposed}");
    assert_eq!(proposed["needs_approval"], true, "{proposed}");
}

#[tokio::test]
async fn removing_from_assortment_marks_removed_and_drops_feed() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-removed@braian.local").await;
    let assortment = manual_assortment(&db, &app, &cookie).await;
    let object_id = create_item(&app, "CH-RMV", Some("Chair")).await;
    add_member(&app, &assortment, &object_id).await;
    let channel = create_channel(&app, &assortment).await;
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    assert!(feed_ids(&feed).contains(&object_id), "{feed}");

    let (status, _, removed) = call(
        &app,
        "DELETE",
        &format!("/v1/assortments/{assortment}/members"),
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(r#"{{"object_ids":["{object_id}"]}}"#)),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{removed}");

    let (status, _, summary) = call(
        &app,
        "GET",
        &format!("/v1/channels/{channel_id}/status"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{summary}");
    let row = summary["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["object_id"] == object_id)
        .expect("status row");
    assert_eq!(row["status"], "removed", "{row}");

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    assert!(
        !feed_ids(&feed).contains(&object_id),
        "removed object stayed in the feed: {feed}"
    );
}

#[tokio::test]
async fn missing_assortment_is_a_clean_error() {
    let (_db, app) = app().await;
    let missing = Uuid::now_v7();
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/channels",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"key":"ghost","name":"Ghost","assortment_id":"{missing}","fields":["sku"],"rules":[]}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    assert_eq!(body["code"], "assortment_not_found", "{body}");
}

#[tokio::test]
async fn manual_group_assortment_evaluates_matching_objects_without_fields() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-group@braian.local").await;
    let matched = create_item_in_group(&app, "CH-GRP", Some("Chair"), "root").await;
    let other = create_item_in_group(&app, "CH-OUTG", Some("Desk"), "child").await;
    let (status, _, saved) = call(
        &app,
        "POST",
        "/v1/assortments",
        None,
        &[("cookie", &cookie), ("content-type", "application/json")],
        Some(r#"{"name":"Root group","type":"item","kind":"manual","query":{"group":"assortment:root"}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let assortment = saved["id"].as_str().unwrap();
    let (status, _, channel) = call(
        &app,
        "POST",
        "/v1/channels",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{
                "key":"groupfeed",
                "name":"Group feed",
                "assortment_id":"{assortment}",
                "languages":["en-GB"],
                "fields":[],
                "rules":[]
            }}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{channel}");
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, summary) = call(
        &app,
        "GET",
        &format!("/v1/channels/{channel_id}/status"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{summary}");
    assert_eq!(summary["published"], 1, "{summary}");
    assert_eq!(summary["incomplete"], 0, "{summary}");
    let ids: Vec<&str> = summary["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|row| row["object_id"].as_str())
        .collect();
    assert!(ids.contains(&matched.as_str()), "{summary}");
    assert!(
        !ids.contains(&other.as_str()),
        "group channel published an object outside the assortment: {summary}"
    );

    let (status, _, evaluated) = call(
        &app,
        "POST",
        &format!("/v1/channels/{channel_id}/evaluate"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{evaluated}");
    assert_eq!(evaluated["published"], 1, "{evaluated}");
    assert!(
        evaluated["objects"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["object_id"] == matched),
        "{evaluated}"
    );
}

#[tokio::test]
async fn dynamic_assortment_filter_excludes_non_matching_objects() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-dynamic@braian.local").await;
    let matched = create_item(&app, "CH-IN", Some("Chair")).await;
    let other = create_item(&app, "CH-OUT", Some("Desk")).await;
    let (status, _, saved) = call(
        &app,
        "POST",
        "/v1/assortments",
        None,
        &[("cookie", &cookie), ("content-type", "application/json")],
        Some(
            r#"{"name":"Sku match","type":"item","kind":"dynamic","query":"type_key:=item && sku:=CH-IN"}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let assortment = saved["id"].as_str().unwrap();
    let channel = create_channel(&app, assortment).await;
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    assert!(feed_ids(&feed).contains(&matched), "{feed}");
    assert!(
        !feed_ids(&feed).contains(&other),
        "dynamic channel published an object outside the filter: {feed}"
    );

    let (status, _, summary) = call(
        &app,
        "GET",
        &format!("/v1/channels/{channel_id}/status"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{summary}");
    let ids: Vec<&str> = summary["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|row| row["object_id"].as_str())
        .collect();
    assert!(ids.contains(&matched.as_str()), "{summary}");
    assert!(
        !ids.contains(&other.as_str()),
        "status listed an object outside the dynamic filter: {summary}"
    );
}

#[tokio::test]
async fn shrinking_fields_trims_a_stale_incomplete_payload() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-trim@braian.local").await;
    let assortment = manual_assortment(&db, &app, &cookie).await;
    let object_id = create_item(&app, "CH-TRIM", Some("Chair")).await;
    add_member(&app, &assortment, &object_id).await;
    let channel = create_channel(&app, &assortment).await;
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, patched) = call(
        &app,
        "PATCH",
        &format!("/v1/objects/{object_id}"),
        Some(HUMAN),
        &[("content-type", "application/json"), ("if-match", "1")],
        Some(r#"{"values":{"name":{"en-GB":null}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{patched}");

    let (status, _, updated) = call(
        &app,
        "PUT",
        &format!("/v1/channels/{channel_id}"),
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{
                "key":"webshop",
                "name":"Webshop",
                "assortment_id":"{assortment}",
                "languages":["en-GB"],
                "fields":["sku"],
                "rules":[{{"attribute":"name"}}]
            }}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{updated}");

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    let item = feed["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["object_id"] == object_id)
        .unwrap_or_else(|| panic!("stale payload left the feed: {feed}"));
    assert_eq!(item["stale"], true, "{item}");
    assert_eq!(item["payload"]["values"]["sku"], "CH-TRIM", "{item}");
    assert!(
        item["payload"]["values"].get("name").is_none(),
        "shrunk channel still exposed a removed field: {item}"
    );
}

#[tokio::test]
async fn deleting_an_assortment_removes_channel_publications() {
    let (db, app) = app().await;
    let cookie = selection_cookie(&db, &app, "channel-drop-sel@braian.local").await;
    let assortment = manual_assortment(&db, &app, &cookie).await;
    let object_id = create_item(&app, "CH-DEL", Some("Chair")).await;
    add_member(&app, &assortment, &object_id).await;
    let channel = create_channel(&app, &assortment).await;
    let channel_id = channel["id"].as_str().unwrap();

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    assert!(feed_ids(&feed).contains(&object_id), "{feed}");

    let (status, _, deleted) = call(
        &app,
        "DELETE",
        &format!("/v1/assortments/{assortment}"),
        None,
        &[("cookie", &cookie)],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{deleted}");

    let (status, _, summary) = call(
        &app,
        "GET",
        &format!("/v1/channels/{channel_id}/status"),
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{summary}");
    let row = summary["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["object_id"] == object_id)
        .expect("status row");
    assert_eq!(row["status"], "removed", "{row}");

    let (status, _, feed) = call(
        &app,
        "GET",
        "/v1/channels/webshop/feed",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feed}");
    assert!(
        !feed_ids(&feed).contains(&object_id),
        "deleted assortment left a publication in the feed: {feed}"
    );
}
