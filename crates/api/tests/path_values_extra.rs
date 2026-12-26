//! Extra pathValues coverage: all + first must not share one response key.
mod common;
use axum::http::StatusCode;
use braian_store::testing::TestDb;
use common::call;

const TOKENS: &str = "ada:human:token-ada;bot:agent@ada:token-bot";
const HUMAN: &str = "token-ada";

async fn app() -> (TestDb, axum::Router) {
    common::app_with_defs(TOKENS).await
}

#[tokio::test]
async fn path_values_keys_all_and_first_separately() {
    let (_db, app) = app().await;
    let (status, _, host) = call(
        &app,
        "POST",
        "/v1/objects",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(r#"{"type":"item","values":{"sku":"HOST-AF","name":{"sv":"Host"}}}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{host}");
    let mut peer_ids = Vec::new();
    for (sku, grams) in [("P1", "400"), ("P2", "450"), ("P3", "500")] {
        let (status, _, peer) = call(
            &app,
            "POST",
            "/v1/objects",
            Some(HUMAN),
            &[("content-type", "application/json")],
            Some(&format!(
                r#"{{"type":"item","values":{{"sku":"{sku}","name":{{"sv":"{sku}"}},"weight":{{"value":"{grams}","unit":"g"}}}}}}"#
            )),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{peer}");
        peer_ids.push(peer["id"].as_str().unwrap().to_owned());
    }
    let (status, _, link_type) = call(
        &app,
        "POST",
        "/v1/link-types",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(
            r#"{"key":"af_peer","label":"AF","from_types":["item"],"to_types":["item"],"from_key":"articles","from_label":"Articles","to_key":"products","to_label":"Products","from_cardinality":"many","to_cardinality":"many"}"#,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{link_type}");
    let host_id = host["id"].as_str().unwrap();
    for peer_id in &peer_ids {
        let (status, _, linked) = call(
            &app,
            "POST",
            "/v1/links",
            Some(HUMAN),
            &[("content-type", "application/json")],
            Some(&format!(
                r#"{{"type":"af_peer","from_id":"{host_id}","to_id":"{peer_id}"}}"#
            )),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{linked}");
    }
    let all_key = "products>weight#cardinality:all|unit:kg";
    let first_key = "products>weight#cardinality:first|unit:kg";
    let (status, _, body) = call(
        &app,
        "POST",
        "/v1/objects:pathValues",
        Some(HUMAN),
        &[("content-type", "application/json")],
        Some(&format!(
            r#"{{"ids":["{host_id}"],"paths":[
              {{"path":"products>weight","key":"{all_key}","cardinality":"all","unit":"kg"}},
              {{"path":"products>weight","key":"{first_key}","cardinality":"first","unit":"kg"}}
            ],"type":"item","lang":"en"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let all_cells = body["values"][host_id][all_key].as_array().unwrap();
    let first_cells = body["values"][host_id][first_key].as_array().unwrap();
    assert_eq!(all_cells.len(), 3, "all must keep every peer: {body}");
    assert_eq!(first_cells.len(), 1, "first must truncate: {body}");
    assert_ne!(all_cells, first_cells, "{body}");
}
