//! Catalog key lock, bound object type, and infer as a proposal.

use axum::body::Body;
use axum::http::{Request, StatusCode};
use braian_api::router;
use braian_store::testing::TestDb;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;

const TOKENS: &str = "ada:human:token-ada;bot:agent@ada:token-bot";
const HUMAN: &str = "token-ada";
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
    body: Option<&str>,
) -> (StatusCode, Value) {
    let path = braian_api::scoped_data_path(path);
    let mut builder = Request::builder().method(method).uri(&path);
    if let Some(token) = token {
        builder = builder.header("authorization", format!("Bearer {token}"));
    }
    if body.is_some() {
        builder = builder.header("content-type", "application/json");
    }
    let request = builder
        .body(match body {
            Some(body) => Body::from(body.to_owned()),
            None => Body::empty(),
        })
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
    let principal = db
        .store()
        .principal_by_handle("ada")
        .await
        .unwrap()
        .expect("ada");
    db.store()
        .attach_user(principal, "ada@example.com", "x", "admin", "Ada")
        .await
        .unwrap();
    (db, app)
}

fn catalog_step(
    key: &str,
    renamed_from: Option<&str>,
    name: &str,
    type_key: Option<&str>,
) -> Value {
    let mut catalog = json!({
        "key": key,
        "renamed_from": renamed_from,
        "name": name,
        "editable": true,
    });
    if let Some(type_key) = type_key {
        catalog["type_key"] = json!(type_key);
    }
    json!({
        "op": "upsert_catalog",
        "catalog": catalog,
    })
}

async fn stage_and_save(app: &axum::Router, step: &Value) -> (StatusCode, Value) {
    let body = json!({ "steps": [step] }).to_string();
    let (status, staged) = call(
        app,
        "POST",
        "/v1/model/draft/steps",
        Some(HUMAN),
        Some(&body),
    )
    .await;
    if status != StatusCode::OK {
        return (status, staged);
    }
    call(app, "POST", "/v1/model/draft/save", Some(HUMAN), Some("{}")).await
}

async fn save_source(app: &axum::Router, key: &str) {
    let (status, body) = stage_and_save(app, &catalog_step(key, None, "SAP", Some("item"))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

async fn commit_catalog(app: &axum::Router, step: &Value) -> (StatusCode, Value) {
    let (status, defs) = call(app, "GET", "/v1/definitions", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{defs}");
    let base = defs["model_revision"].as_u64().unwrap_or(0);
    let body = json!({ "base_revision": base, "steps": [step] }).to_string();
    call(app, "POST", "/v1/model/commit", Some(HUMAN), Some(&body)).await
}

#[tokio::test]
async fn catalog_key_with_underscore_is_reachable_on_scoped_data_routes() {
    let (_db, app) = app().await;
    let key = "test_a";
    let (status, saved) = commit_catalog(
        &app,
        &catalog_step(key, None, "Test underscore", Some("item")),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["applied"], true);
    let (status, listed) = call(&app, "GET", "/v1/catalogs", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    assert!(
        listed
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["key"] == key),
        "{listed}"
    );
    let (status, defs) = call(
        &app,
        "GET",
        &format!("/v1/catalogs/{key}/definitions"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{defs}");
    let (status, created) = call(
        &app,
        "POST",
        &format!("/v1/catalogs/{key}/objects"),
        Some(HUMAN),
        Some(
            r#"{
                "type": "item",
                "groups": { "assortment": "root" },
                "values": { "sku": "SKU-USCORE", "name": { "sv": "Underscore" } }
            }"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{created}");
}

#[tokio::test]
async fn master_key_change_is_rejected_on_the_draft_and_on_accept() {
    let (_db, app) = app().await;
    let (status, body) = stage_and_save(
        &app,
        &catalog_step("renamed", Some("master"), "Master catalog", None),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    assert_eq!(body["code"], "catalog_key_locked");
    assert!(
        body["detail"]
            .as_str()
            .unwrap_or("")
            .contains("cannot be changed after creation"),
        "{body}"
    );
    let (status, master) = call(&app, "GET", "/v1/catalogs/master", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{master}");
    assert_eq!(master["key"], "master");
    let (status, missing) = call(&app, "GET", "/v1/catalogs/renamed", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{missing}");

    let proposal = json!({
        "title": "Rename the master catalog",
        "rows": [{
            "type_key": "model",
            "patch": catalog_step("renamed", Some("master"), "Master catalog", None),
        }]
    });
    let (status, filed) = call(
        &app,
        "POST",
        "/v1/proposals",
        Some(HUMAN),
        Some(&proposal.to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{filed}");
    let id = filed["id"].as_str().unwrap();
    let (status, denied) = call(
        &app,
        "POST",
        &format!("/v1/proposals/{id}/accept"),
        Some(HUMAN),
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{denied}");
    assert!(
        denied["accepted"].as_array().unwrap().is_empty(),
        "{denied}"
    );
    assert_eq!(denied["failed"][0]["code"], "catalog_key_locked");
    assert!(
        denied["failed"][0]["detail"]
            .as_str()
            .unwrap_or("")
            .contains("cannot be changed after creation"),
        "{denied}"
    );
    let (status, master) = call(&app, "GET", "/v1/catalogs/master", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{master}");
    assert_eq!(master["key"], "master");
}

#[tokio::test]
async fn source_key_change_is_rejected_and_the_same_key_can_be_renamed() {
    let (_db, app) = app().await;
    save_source(&app, "sap").await;
    let (status, denied) = stage_and_save(
        &app,
        &catalog_step("erp", Some("sap"), "SAP ERP", Some("item")),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{denied}");
    assert_eq!(denied["code"], "catalog_key_locked");
    assert!(
        denied["detail"]
            .as_str()
            .unwrap_or("")
            .contains("cannot be changed after creation"),
        "{denied}"
    );
    let (status, sap) = call(&app, "GET", "/v1/catalogs/sap", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{sap}");
    assert_eq!(sap["key"], "sap");

    let (status, saved) = stage_and_save(
        &app,
        &catalog_step("sap", None, "SAP renamed", Some("item")),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let (status, sap) = call(&app, "GET", "/v1/catalogs/sap", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{sap}");
    assert_eq!(sap["name"], "SAP renamed");
    assert_eq!(sap["key"], "sap");
}

#[tokio::test]
async fn post_catalog_stages_a_draft_or_a_proposal_and_does_not_write() {
    let (_db, app) = app().await;
    let body = json!({ "key": "sap", "name": "SAP", "type_key": "item", "editable": true });
    let (status, staged) = call(
        &app,
        "POST",
        "/v1/catalogs",
        Some(HUMAN),
        Some(&body.to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{staged}");
    assert_eq!(staged["applied"], false);
    assert_eq!(staged["staged"], true);
    let (status, missing) = call(&app, "GET", "/v1/catalogs/sap", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{missing}");

    let (status, saved) = call(
        &app,
        "POST",
        "/v1/model/draft/save",
        Some(HUMAN),
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let (status, sap) = call(&app, "GET", "/v1/catalogs/sap", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{sap}");
    assert_eq!(sap["key"], "sap");

    let (status, proposed) = call(
        &app,
        "POST",
        "/v1/catalogs",
        Some(AGENT),
        Some(&json!({ "key": "pim", "name": "PIM", "type_key": "item" }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{proposed}");
    assert_eq!(proposed["applied"], false);
    assert_eq!(proposed["needs_approval"], true);
    let proposal_id = proposed["proposal_id"].as_str().expect("proposal id");
    let (status, missing) = call(&app, "GET", "/v1/catalogs/pim", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{missing}");
    let (status, accepted) = call(
        &app,
        "POST",
        &format!("/v1/proposals/{proposal_id}/accept"),
        Some(HUMAN),
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{accepted}");
    let (status, pim) = call(&app, "GET", "/v1/catalogs/pim", Some(HUMAN), None).await;
    assert_eq!(status, StatusCode::OK, "{pim}");
    assert_eq!(pim["name"], "PIM");
}

#[tokio::test]
async fn infer_changes_nothing_until_the_proposal_is_approved() {
    let (_db, app) = app().await;
    save_source(&app, "sap").await;
    let (status, created) = call(
        &app,
        "POST",
        "/v1/catalogs/sap/objects",
        Some(HUMAN),
        Some(
            r#"{
                "type": "item",
                "groups": { "assortment": "root" },
                "values": { "sku": "SKU-9", "name": { "sv": "Stol" } }
            }"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{created}");

    let (status, inferred) = call(
        &app,
        "POST",
        "/v1/catalogs/sap/infer",
        Some(HUMAN),
        Some(r#"{"headers":["Shelf code"]}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{inferred}");
    assert_eq!(inferred["applied"], false);
    assert_eq!(inferred["needs_approval"], true);
    let proposal_id = inferred["proposal_id"].as_str().expect("infer proposal");
    let (status, defs) = call(
        &app,
        "GET",
        "/v1/catalogs/sap/definitions",
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{defs}");
    assert!(
        defs["attributes"]
            .as_array()
            .unwrap()
            .iter()
            .all(|attribute| attribute["key"] != "shelfcode"),
        "{defs}"
    );
    let (status, accepted) = call(
        &app,
        "POST",
        &format!("/v1/catalogs/sap/proposals/{proposal_id}/accept"),
        Some(HUMAN),
        Some("{}"),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{accepted}");
    let (status, defs) = call(
        &app,
        "GET",
        "/v1/catalogs/sap/definitions",
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        defs["attributes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|attribute| attribute["key"] == "shelfcode"),
        "{defs}"
    );
}

async fn unscoped(app: &axum::Router, method: &str, path: &str) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(method)
        .uri(path)
        .header("authorization", format!("Bearer {HUMAN}"))
        .body(Body::empty())
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

#[tokio::test]
async fn a_new_catalog_stores_its_type_and_rejects_another() {
    let (db, app) = app().await;
    save_source(&app, "sap").await;
    let (status, defs) = call(
        &app,
        "GET",
        "/v1/catalogs/sap/definitions",
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{defs}");
    assert!(
        defs["types"]
            .as_array()
            .unwrap()
            .iter()
            .any(|ty| ty["key"] == "item"),
        "{defs}"
    );

    let (status, created) = call(
        &app,
        "POST",
        "/v1/catalogs/sap/objects",
        Some(HUMAN),
        Some(
            r#"{
                "type": "item",
                "groups": { "assortment": "root" },
                "values": { "sku": "SKU-BOUND", "name": { "sv": "Stol" } }
            }"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let from_id = created["id"].as_str().unwrap().to_owned();

    let sap = db.store().catalog_by_key("sap").await.unwrap().unwrap();
    let scoped = db.store().with_catalog(sap.id);
    let mut model = scoped.definition_set().await.unwrap();
    let item = model.types[0].clone();
    let vendor_id = braian_model::TypeId::from_uuid(uuid::Uuid::now_v7());
    let mut vendor = item.clone();
    vendor.id = vendor_id;
    vendor.key = "vendor".into();
    vendor.structures = Some(Vec::new());
    model.types.push(vendor);
    let link_id = braian_model::TypeId::from_uuid(uuid::Uuid::now_v7());
    let mut link = item.clone();
    link.id = link_id;
    link.key = "supplies".into();
    link.kind = braian_model::TypeKind::Link;
    link.structures = Some(Vec::new());
    link.link = Some(braian_model::LinkSpec {
        from_types: vec![item.id],
        to_types: vec![item.id],
        from_type_keys: vec!["item".into()],
        to_type_keys: vec!["item".into()],
        from_label: braian_model::LinkLabel {
            key: "item".into(),
            labels: item.labels.clone(),
        },
        to_label: braian_model::LinkLabel {
            key: "other".into(),
            labels: item.labels.clone(),
        },
        from_cardinality: braian_model::Cardinality::Many,
        to_cardinality: braian_model::Cardinality::Many,
    });
    model.types.push(link);
    model.model_revision += 1;
    let actor_id = db
        .store()
        .principal_by_handle("ada")
        .await
        .unwrap()
        .expect("ada");
    scoped
        .put_definitions(
            &braian_store::Actor {
                actor: actor_id,
                on_behalf_of: None,
                kind: braian_store::BatchKind::Interactive,
                source: "test".into(),
            },
            &model,
        )
        .await
        .unwrap();

    let (status, rejected) = call(
        &app,
        "POST",
        "/v1/catalogs/sap/objects",
        Some(HUMAN),
        Some(
            r#"{
                "type": "vendor",
                "values": { "sku": "VEN-1", "name": { "sv": "Leverantör" } }
            }"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{rejected}");
    assert_eq!(rejected["code"], "catalog_type");

    let (status, second) = call(
        &app,
        "POST",
        "/v1/catalogs/sap/objects",
        Some(HUMAN),
        Some(
            r#"{
                "type": "item",
                "groups": { "assortment": "root" },
                "values": { "sku": "SKU-OTHER", "name": { "sv": "Bord" } }
            }"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{second}");
    let to_id = second["id"].as_str().unwrap();
    let (status, linked) = call(
        &app,
        "POST",
        "/v1/catalogs/sap/links",
        Some(HUMAN),
        Some(
            &json!({
                "type": "supplies",
                "from_id": from_id,
                "to_id": to_id,
                "values": {}
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{linked}");
}

#[tokio::test]
async fn unscoped_data_routes_do_not_pick_a_catalog() {
    let (_db, app) = app().await;
    for (method, path) in [
        ("GET", "/v1/objects"),
        ("GET", "/v1/definitions"),
        ("GET", "/v1/search"),
    ] {
        let (status, body) = unscoped(&app, method, path).await;
        assert_eq!(
            status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{method} {path} {body}"
        );
        assert_eq!(body["code"], "catalog_required", "{body}");
    }
    let request = Request::builder()
        .method("POST")
        .uri("/v1/objects")
        .header("authorization", format!("Bearer {HUMAN}"))
        .header("content-type", "application/json")
        .body(Body::from(r#"{"type":"item","values":{"sku":"X"}}"#))
        .unwrap();
    let response = app.oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body["code"], "catalog_required", "{body}");
}

#[tokio::test]
async fn rest_catalog_create_accepts_hyphen_and_underscore_keys() {
    let (_db, app) = app().await;
    for key in ["north-catalog", "north_catalog"] {
        let body = json!({
            "key": key,
            "name": key,
            "type_key": "item",
            "editable": true,
        });
        let (status, accepted) = call(
            &app,
            "POST",
            "/v1/catalogs",
            Some(HUMAN),
            Some(&body.to_string()),
        )
        .await;
        assert_eq!(status, StatusCode::ACCEPTED, "{accepted}");
    }
}

#[tokio::test]
async fn catalog_key_validation_matches_on_rest_draft_and_commit() {
    let (_db, app) = app().await;
    for key in ["Bad Key", "UPPER", "_leading"] {
        let body = json!({
            "key": key,
            "name": "Invalid",
            "type_key": "item",
            "editable": true,
        });
        let (status, problem) = call(
            &app,
            "POST",
            "/v1/catalogs",
            Some(HUMAN),
            Some(&body.to_string()),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{problem}");
        assert_eq!(problem["code"], "bad_key");
    }
    let (status, staged) = call(
        &app,
        "POST",
        "/v1/model/draft/steps",
        Some(HUMAN),
        Some(
            &json!({ "steps": [catalog_step("not valid", None, "Nope", Some("item"))] })
                .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{staged}");
    assert_eq!(staged["code"], "bad_key", "{staged}");
}

#[tokio::test]
async fn open_share_returns_workspace_for_token() {
    let (_db, app) = app().await;
    let workspace_id = uuid::Uuid::now_v7();
    let share_token = format!("share-route-{}", uuid::Uuid::now_v7());
    let (status, _) = call(
        &app,
        "POST",
        "/v1/workspaces",
        Some(HUMAN),
        Some(
            &json!({
                "id": workspace_id,
                "name": "Shared",
                "locked": false,
                "share_token": share_token,
                "layout": { "type": "tabs", "views": [], "active": 0 },
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let request = Request::builder()
        .method("POST")
        .uri(format!("/v1/share/{}", share_token))
        .header("authorization", format!("Bearer {HUMAN}"))
        .body(Body::empty())
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body["id"], workspace_id.to_string());
}
