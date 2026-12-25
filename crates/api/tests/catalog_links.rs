//! A link may point at an object in another catalog. The link row stays in the
//! source catalog. The peer is resolved by object id and its own type key.

use axum::body::Body;
use axum::http::{Request, StatusCode};
use braian_api::router;
use braian_store::testing::TestDb;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;

const TOKENS: &str = "ada:human:token-ada;bot:agent@ada:token-bot";
const HUMAN: &str = "token-ada";
const ITEM: &str = "018f0000-0000-7000-8000-000000000200";
const PART: &str = "018f0000-0000-7000-8000-000000000210";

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
    let mut raw: Value =
        serde_json::from_str(include_str!("../../../testdata/rules/definitions.json")).unwrap();
    let mut part = raw["types"][0].clone();
    part["id"] = json!(PART);
    part["key"] = json!("part");
    part["labels"] = json!({ "sv": "Del" });
    raw["types"].as_array_mut().unwrap().push(part);
    raw["types"].as_array_mut().unwrap().push(link_type(
        "018f0000-0000-7000-8000-000000000220",
        "item_parts",
        ITEM,
        PART,
        "one",
    ));
    raw["types"].as_array_mut().unwrap().push(link_type(
        "018f0000-0000-7000-8000-000000000221",
        "item_item",
        ITEM,
        ITEM,
        "many",
    ));
    let defs: braian_model::DefinitionSet = serde_json::from_value(raw).unwrap();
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

fn link_type(id: &str, key: &str, from: &str, to: &str, to_cardinality: &str) -> Value {
    json!({
        "id": id,
        "key": key,
        "labels": { "sv": key },
        "key_attribute": "018f0000-0000-7000-8000-000000000100",
        "attributes": ["018f0000-0000-7000-8000-000000000100"],
        "structures": [],
        "kind": "link",
        "link": {
            "from_types": [from],
            "to_types": [to],
            "from_label": { "key": "from_end", "labels": { "sv": "From" } },
            "to_label": { "key": "to_end", "labels": { "sv": "To" } },
            "from_cardinality": "many",
            "to_cardinality": to_cardinality
        }
    })
}

async fn save_catalogs(app: &axum::Router) {
    let body = json!({
        "steps": [
            { "op": "upsert_catalog", "catalog": { "key": "widgets", "name": "Widgets", "editable": true, "type_key": "item" } },
            { "op": "upsert_catalog", "catalog": { "key": "more", "name": "More widgets", "editable": true, "type_key": "item" } },
            { "op": "upsert_catalog", "catalog": { "key": "parts", "name": "Parts", "editable": true, "type_key": "part" } }
        ]
    })
    .to_string();
    let (status, staged) = call(
        app,
        "POST",
        "/v1/model/draft/steps",
        Some(HUMAN),
        Some(&body),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{staged}");
    let (status, saved) = call(app, "POST", "/v1/model/draft/save", Some(HUMAN), Some("{}")).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
}

async fn create_object(app: &axum::Router, catalog: &str, type_key: &str, sku: &str) -> Value {
    let body = json!({
        "type": type_key,
        "groups": { "assortment": "root" },
        "values": { "sku": sku, "name": { "sv": sku } }
    })
    .to_string();
    let (status, created) = call(
        app,
        "POST",
        &format!("/v1/catalogs/{catalog}/objects"),
        Some(HUMAN),
        Some(&body),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{created}");
    created
}

fn peer<'a>(object: &'a Value, link_type: &str) -> &'a Value {
    let links = object["links"]
        .as_array()
        .unwrap_or_else(|| panic!("links on {object}"));
    let side = links
        .iter()
        .find(|side| side["link_type"] == link_type)
        .unwrap_or_else(|| panic!("missing {link_type} on {object}"));
    &side["links"][0]
}

#[tokio::test]
async fn a_link_can_point_at_an_object_in_another_catalog() {
    let (_db, app) = app().await;
    save_catalogs(&app).await;

    let (status, defs) = call(
        &app,
        "GET",
        "/v1/catalogs/widgets/definitions",
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{defs}");
    let types = defs["types"].as_array().unwrap();
    assert!(types.iter().all(|ty| ty["key"] != "part"), "{defs}");
    let spec = types
        .iter()
        .find(|ty| ty["key"] == "item_parts")
        .unwrap_or_else(|| panic!("item_parts was not copied: {defs}"));
    assert_eq!(spec["link"]["to_type_keys"][0], "part", "{spec}");

    // Parts is the target catalog. It knows the inbound link type (so a part can
    // offer the relation) and still refuses to store the link object.
    let (status, parts_defs) = call(
        &app,
        "GET",
        "/v1/catalogs/parts/definitions",
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{parts_defs}");
    let parts_types = parts_defs["types"].as_array().unwrap();
    assert!(
        parts_types.iter().all(|ty| ty["key"] != "item"),
        "{parts_defs}"
    );
    assert!(
        parts_types.iter().any(|ty| ty["key"] == "item_parts"),
        "inbound item_parts was not copied: {parts_defs}"
    );

    let item = create_object(&app, "widgets", "item", "W-1").await;
    let part = create_object(&app, "parts", "part", "P-1").await;
    let item_id = item["id"].as_str().unwrap();
    let part_id = part["id"].as_str().unwrap();

    // Parts is the target catalog. It knows the inbound link type (so a part can
    // offer the relation) and still refuses to store the link object.
    let (status, parts_defs) = call(
        &app,
        "GET",
        "/v1/catalogs/parts/definitions",
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{parts_defs}");
    let parts_types = parts_defs["types"].as_array().unwrap();
    assert!(
        parts_types.iter().all(|ty| ty["key"] != "item"),
        "{parts_defs}"
    );
    assert!(
        parts_types.iter().any(|ty| ty["key"] == "item_parts"),
        "inbound item_parts was not copied: {parts_defs}"
    );

    let (status, rejected) = call(
        &app,
        "POST",
        "/v1/catalogs/parts/links",
        Some(HUMAN),
        Some(&json!({ "type": "item_parts", "from_id": item_id, "to_id": part_id }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{rejected}");
    assert_eq!(rejected["code"], "link_rejected", "{rejected}");
    assert!(
        rejected["detail"]
            .as_str()
            .unwrap_or("")
            .contains("source object's catalog"),
        "{rejected}"
    );

    let (status, misplaced) = call(
        &app,
        "POST",
        "/v1/catalogs/more/links",
        Some(HUMAN),
        Some(&json!({ "type": "item_parts", "from_id": item_id, "to_id": part_id }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{misplaced}");
    assert_eq!(misplaced["code"], "link_rejected", "{misplaced}");
    assert!(
        misplaced["detail"]
            .as_str()
            .unwrap_or("")
            .contains("source object's catalog"),
        "{misplaced}"
    );

    let (status, linked) = call(
        &app,
        "POST",
        "/v1/catalogs/widgets/links",
        Some(HUMAN),
        Some(&json!({ "type": "item_parts", "from_id": item_id, "to_id": part_id }).to_string()),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{linked}");
    assert_eq!(linked["catalog"], "widgets", "{linked}");
    let link_id = linked["id"].as_str().unwrap();

    let (status, from_object) = call(
        &app,
        "GET",
        &format!("/v1/objects/{item_id}"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{from_object}");
    assert_eq!(from_object["catalog"], "widgets");
    let from_peer = peer(&from_object, "item_parts");
    assert_eq!(from_peer["peer_id"], part_id);
    assert_eq!(from_peer["peer_type"], "part");
    assert_eq!(from_peer["peer_catalog"], "parts");

    let (status, to_object) = call(
        &app,
        "GET",
        &format!("/v1/objects/{part_id}"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{to_object}");
    assert_eq!(to_object["catalog"], "parts");
    let to_peer = peer(&to_object, "item_parts");
    assert_eq!(to_peer["peer_id"], item_id);
    assert_eq!(to_peer["peer_type"], "item");
    assert_eq!(to_peer["peer_catalog"], "widgets");
    assert_eq!(to_peer["peer_name"], "W-1");
    assert_eq!(to_peer["id"], link_id);

    let (status, listed) = call(
        &app,
        "GET",
        &format!("/v1/catalogs/parts/links?object={part_id}"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    assert_eq!(listed[0]["link_type"], "item_parts");
    assert_eq!(listed[0]["links"][0]["peer_catalog"], "widgets");
    assert_eq!(listed[0]["links"][0]["peer_name"], "W-1");

    let other = create_object(&app, "widgets", "item", "W-2").await;
    let (status, blocked) = call(
        &app,
        "POST",
        "/v1/catalogs/widgets/links",
        Some(HUMAN),
        Some(
            &json!({
                "type": "item_parts",
                "from_id": other["id"].as_str().unwrap(),
                "to_id": part_id
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{blocked}");
    assert!(
        blocked["detail"]
            .as_str()
            .unwrap_or("")
            .contains("one link"),
        "{blocked}"
    );

    let left = create_object(&app, "widgets", "item", "W-3").await;
    let right = create_object(&app, "widgets", "item", "W-4").await;
    let (status, same) = call(
        &app,
        "POST",
        "/v1/catalogs/widgets/links",
        Some(HUMAN),
        Some(
            &json!({
                "type": "item_item",
                "from_id": left["id"].as_str().unwrap(),
                "to_id": right["id"].as_str().unwrap()
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{same}");
    let (status, left_object) = call(
        &app,
        "GET",
        &format!("/v1/objects/{}", left["id"].as_str().unwrap()),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{left_object}");
    assert_eq!(
        peer(&left_object, "item_item")["peer_id"],
        right["id"].as_str().unwrap()
    );
    assert_eq!(peer(&left_object, "item_item")["peer_catalog"], "widgets");

    let (status, deleted) = call(
        &app,
        "DELETE",
        &format!("/v1/objects/{part_id}"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{deleted}");
    assert!(deleted["seq"].is_number(), "{deleted}");
    let (status, after) = call(
        &app,
        "GET",
        &format!("/v1/objects/{item_id}"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{after}");
    let after_links = after["links"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    assert!(
        after_links
            .iter()
            .all(|side| side["link_type"] != "item_parts"),
        "{after}"
    );
    let (status, gone) = call(
        &app,
        "GET",
        &format!("/v1/objects/{link_id}"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::GONE, "{gone}");

    let same_id = same["id"].as_str().unwrap();
    let (status, removed) = call(
        &app,
        "DELETE",
        &format!("/v1/catalogs/widgets/links/{same_id}"),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{removed}");
    let (status, right_object) = call(
        &app,
        "GET",
        &format!("/v1/objects/{}", right["id"].as_str().unwrap()),
        Some(HUMAN),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{right_object}");
    let right_links = right_object["links"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    assert!(
        right_links
            .iter()
            .all(|side| side["link_type"] != "item_item"),
        "{right_object}"
    );
}
