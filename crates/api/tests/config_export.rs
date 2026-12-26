//! Config-as-code export and its JSON Schema.

mod common;
use common::{call_bytes as call, load_env};
use std::io::{Cursor, Read};

use axum::http::StatusCode;
use braian_api::router;
use braian_store::testing::TestDb;
use serde_json::{Value, json};

const TOKENS: &str = "ada:human:token-ada";
const HUMAN: &str = "token-ada";

async fn seed_extras(db: &TestDb) {
    let who = db
        .store()
        .principal_by_handle("ada")
        .await
        .unwrap()
        .expect("ada");
    db.store()
        .create_catalog(
            &braian_store::Actor {
                actor: who,
                on_behalf_of: None,
                kind: braian_store::BatchKind::Interactive,
                source: "test".into(),
            },
            braian_store::CatalogId::new(),
            "sap",
            "SAP ERP",
            "item",
            true,
        )
        .await
        .unwrap();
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

    let mut defs: braian_model::DefinitionSet =
        serde_json::from_str(include_str!("../../../testdata/rules/definitions.json")).unwrap();
    defs.value_lists = serde_json::from_value(json!([{
        "id": "018f0000-0000-7000-8000-000000000600",
        "key": "colors",
        "labels": { "en": "Colors" },
        "options": [
            { "code": "red", "labels": { "en": "Red" } },
            { "code": "blue", "labels": { "en": "Blue" } }
        ]
    }]))
    .unwrap();
    db.store().put_definitions(&actor, &defs).await.unwrap();
    (db, app)
}

#[tokio::test]
async fn export_serves_yaml_json_and_zip() {
    let (_db, app) = app().await;

    let (status, headers, body) =
        call(&app, "GET", "/v1/config/export", Some(HUMAN), &[], None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers.get("content-type").map(String::as_str),
        Some("application/yaml")
    );
    let yaml = String::from_utf8(body).unwrap();
    assert!(yaml.contains("apiVersion: braian.io/v1"), "{yaml}");
    assert!(yaml.contains("kind: Model"), "{yaml}");
    assert!(yaml.contains("kind: ValueList"), "{yaml}");
    assert!(yaml.contains("kind: UnitFamily"), "{yaml}");
    assert!(yaml.contains("key: item"), "{yaml}");
    assert!(!yaml.contains("018f0000-"), "ids leaked into YAML: {yaml}");

    let (status, headers, body) = call(
        &app,
        "GET",
        "/v1/config/export",
        Some(HUMAN),
        &[("accept", "application/json")],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers.get("content-type").map(String::as_str),
        Some("application/json")
    );
    let documents: Vec<Value> = serde_json::from_slice(&body).unwrap();
    let kinds: Vec<&str> = documents
        .iter()
        .filter_map(|document| document["kind"].as_str())
        .collect();
    assert!(kinds.contains(&"Model"));
    assert!(kinds.contains(&"ValueList"));
    assert!(kinds.contains(&"UnitFamily"));
    let model = documents
        .iter()
        .find(|document| document["kind"] == "Model")
        .unwrap();
    assert!(
        model["types"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["key"] == "item")
    );
    assert!(
        !String::from_utf8_lossy(&body).contains("018f0000-"),
        "ids leaked into JSON"
    );

    let (status, headers, body) = call(
        &app,
        "GET",
        "/v1/config/export?format=zip",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers.get("content-type").map(String::as_str),
        Some("application/zip")
    );
    let mut archive = zip::ZipArchive::new(Cursor::new(body)).unwrap();
    let names: Vec<String> = (0..archive.len())
        .map(|index| archive.by_index(index).unwrap().name().to_owned())
        .collect();
    assert!(names.contains(&"model/model.yaml".to_owned()), "{names:?}");
    assert!(
        names.contains(&"value-lists/colors.yaml".to_owned()),
        "{names:?}"
    );
    assert!(names.contains(&"units/mass.yaml".to_owned()), "{names:?}");
    let mut model = archive.by_name("model/model.yaml").unwrap();
    let mut text = String::new();
    model.read_to_string(&mut text).unwrap();
    assert!(text.contains("key: item"), "{text}");
}

#[tokio::test]
async fn schema_is_served_and_requires_a_token() {
    let (_db, app) = app().await;

    let (status, headers, body) =
        call(&app, "GET", "/v1/config/schema", Some(HUMAN), &[], None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers.get("content-type").map(String::as_str),
        Some("application/schema+json")
    );
    let schema: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(
        schema["$schema"],
        "https://json-schema.org/draft/2020-12/schema"
    );
    assert!(schema["$defs"]["ModelDocument"].is_object());

    let (status, _, _) = call(&app, "GET", "/v1/config/schema", None, &[], None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, _) = call(&app, "GET", "/v1/config/export", None, &[], None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn export_includes_catalogs() {
    let (db, app) = app().await;
    seed_extras(&db).await;

    let (status, _, body) = call(&app, "GET", "/v1/config/export", Some(HUMAN), &[], None).await;
    assert_eq!(status, StatusCode::OK);
    let yaml = String::from_utf8(body).unwrap();
    assert!(yaml.contains("kind: Catalog"), "{yaml}");
    assert!(!yaml.contains("kind: MergeProfile"), "{yaml}");
    assert!(!yaml.contains("kind: Ownership"), "{yaml}");
    assert!(yaml.contains("key: master"), "{yaml}");
    assert!(yaml.contains("typeKey: item"), "{yaml}");
    assert!(!yaml.contains("018f1000-"), "ids leaked into YAML: {yaml}");

    let (status, _, body) = call(
        &app,
        "GET",
        "/v1/config/export?format=json",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let documents: Vec<Value> = serde_json::from_slice(&body).unwrap();
    let kinds: Vec<&str> = documents
        .iter()
        .filter_map(|document| document["kind"].as_str())
        .collect();
    assert!(kinds.contains(&"Catalog"), "{kinds:?}");
    assert!(!kinds.contains(&"MergeProfile"), "{kinds:?}");
    assert!(!kinds.contains(&"Ownership"), "{kinds:?}");
    assert!(
        !String::from_utf8_lossy(&body).contains("018f1000-"),
        "ids leaked into JSON"
    );

    let (status, _, body) = call(
        &app,
        "GET",
        "/v1/config/export?format=zip",
        Some(HUMAN),
        &[],
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let mut archive = zip::ZipArchive::new(Cursor::new(body)).unwrap();
    let names: Vec<String> = (0..archive.len())
        .map(|index| archive.by_index(index).unwrap().name().to_owned())
        .collect();
    assert!(
        names.contains(&"catalogs/master.yaml".to_owned()),
        "{names:?}"
    );
    assert!(names.contains(&"catalogs/sap.yaml".to_owned()), "{names:?}");
    assert!(
        names
            .iter()
            .all(|name| !name.starts_with("merge-profiles/")),
        "{names:?}"
    );
    assert!(
        names.iter().all(|name| !name.starts_with("ownership/")),
        "{names:?}"
    );
}
