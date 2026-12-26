mod common;
use axum::http::StatusCode;
use braian_api::hash_password;
use braian_store::testing::TestDb;
use common::call;
use serde_json::json;

const TOKENS: &str = "ada:human:token-ada;bot:agent@ada:token-bot";
const HUMAN: &str = "token-ada";

async fn app() -> (TestDb, axum::Router) {
    common::app_with_defs(TOKENS).await
}

async fn seed_linked_items(app: &axum::Router) -> (String, String, String) {
    let (status, _, first) = call(
        app,
        "POST",
        "/v1/objects",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(r#"{"type":"item","values":{"sku":"HOST","name":{"sv":"Host"},"weight":{"value":"500","unit":"g"}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{first}");
    let (status, _, peer_a) = call(
        app,
        "POST",
        "/v1/objects",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(r#"{"type":"item","values":{"sku":"PEER-A","name":{"sv":"Alpha"}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{peer_a}");
    let (status, _, peer_b) = call(
        app,
        "POST",
        "/v1/objects",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(r#"{"type":"item","values":{"sku":"PEER-B","name":{"sv":"Beta"}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{peer_b}");
    let (status, _, link_type) = call(
        app,
        "POST",
        "/v1/link-types",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(
            r#"{"key":"bundled_with","label":"Bundled with","from_types":["item"],"to_types":["item"],"from_key":"bundles","from_label":"Bundles","to_key":"bundled_in","to_label":"Bundled in","from_cardinality":"many","to_cardinality":"many"}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{link_type}");
    let host = first["id"].as_str().unwrap();
    let a = peer_a["id"].as_str().unwrap();
    let b = peer_b["id"].as_str().unwrap();
    for peer in [a, b] {
        let (status, _, linked) = call(
            app,
            "POST",
            "/v1/links",
            Some(HUMAN),
            &[("content-type", "application/json")],
            Some(&format!(
                r#"{{"type":"bundled_with","from_id":"{host}","to_id":"{peer}"}}"#
            )),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{linked}");
    }
    (host.to_owned(), a.to_owned(), b.to_owned())
}

#[tokio::test]
async fn path_values_return_hop_and_part_paths() {
    let (_db, app) = app().await;
    let (host, _a, _b) = seed_linked_items(&app).await;
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"ids":["{host}"],"paths":["bundled_in>name","weight.unit"],"type":"item","lang":"sv"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let cells = &body["values"][&host];
    let names = cells["bundled_in>name"].as_array().unwrap();
    assert_eq!(names.len(), 2, "{body}");
    let texts: Vec<&str> = names.iter().map(|item| item.as_str().unwrap()).collect();
    assert!(texts.contains(&"Alpha"), "{texts:?}");
    assert!(texts.contains(&"Beta"), "{texts:?}");
    assert_eq!(cells["weight.unit"], json!(["g"]), "{body}");
}

#[tokio::test]
async fn path_values_reject_over_limit_and_require_auth() {
    let (_db, app) = app().await;
    let ids: Vec<String> = (0..201).map(|_| uuid::Uuid::now_v7().to_string()).collect();
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&json!({ "type": "item", "ids": ids, "paths": ["weight.unit"] }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "batch_too_large");

    let paths: Vec<String> = (0..65).map(|i| format!("weight.unit{i}")).collect();
    // 65 paths — even invalid ones are counted before parse? We count body.paths.len first.
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(
            &json!({ "type": "product", "ids": [uuid::Uuid::now_v7()], "paths": paths })
                .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "batch_too_large");

    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        None,
        &[("content-type", "application/json")],
        Some(r#"{"type":"item","ids":[],"paths":[]}"#),
    )
    .await;
    assert!(
        status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN,
        "{status} {body}"
    );
}

#[tokio::test]
async fn path_values_viewer_may_read() {
    let (db, app) = app().await;
    let hash = hash_password("secret-viewer").unwrap();
    let _user = db
        .store()
        .create_user("viewer-paths@braian.local", &hash, "viewer", "Viewer")
        .await
        .unwrap();
    let (status, headers, body) = call(
        &app,
        "POST",
        "/v1/login",
        None,
        &[("content-type", "application/json")],
        Some(r#"{"email":"viewer-paths@braian.local","password":"secret-viewer"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let cookie = headers
        .get("set-cookie")
        .and_then(|value| value.split(';').next())
        .expect("cookie");
    let (host, _, _) = seed_linked_items(&app).await;
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        None,
        &[("cookie", cookie), ("content-type", "application/json")],
        Some(&format!(
            r#"{{"ids":["{host}"],"paths":["bundled_in>name"],"type":"item"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(
        body["values"][&host]["bundled_in>name"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test]
async fn path_values_invalid_path_is_400() {
    let (_db, app) = app().await;
    let (host, _, _) = seed_linked_items(&app).await;
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"ids":["{host}"],"paths":["nope>missing"],"type":"item"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["code"], "path");
}

#[tokio::test]
async fn path_values_convert_hop_measure_units() {
    let (_db, app) = app().await;
    let (status, _, host) = call(
        &app,
        "POST",
        "/v1/objects",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(r#"{"type":"item","values":{"sku":"HOST-W","name":{"sv":"Host"}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{host}");
    let (status, _, peer) = call(
        &app,
        "POST",
        "/v1/objects",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(r#"{"type":"item","values":{"sku":"PEER-W","name":{"sv":"Peer"},"weight":{"value":"200","unit":"g"}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{peer}");
    let (status, _, link_type) = call(
        &app,
        "POST",
        "/v1/link-types",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(
            r#"{"key":"has_peer","label":"Has peer","from_types":["item"],"to_types":["item"],"from_key":"hosts","from_label":"Hosts","to_key":"peers","to_label":"Peers","from_cardinality":"many","to_cardinality":"many"}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{link_type}");
    let host_id = host["id"].as_str().unwrap();
    let peer_id = peer["id"].as_str().unwrap();
    let (status, _, linked) = call(
        &app,
        "POST",
        "/v1/links",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"type":"has_peer","from_id":"{host_id}","to_id":"{peer_id}"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{linked}");
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"ids":["{host_id}"],"paths":[{{"path":"peers>weight","cardinality":"all","unit":"kg"}}],"type":"item","lang":"en"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let cells = &body["values"][host_id]["peers>weight"];
    assert_eq!(cells, &json!(["0.2 kg"]), "{body}");
}
