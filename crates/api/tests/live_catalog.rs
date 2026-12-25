//! Live emit keeps a non-default catalog and does not stamp over an explicit null.

use std::time::Duration;

use braian_api::AppState;
use braian_store::testing::TestDb;
use serde_json::json;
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

async fn next_live(
    live: &mut tokio::sync::broadcast::Receiver<serde_json::Value>,
) -> serde_json::Value {
    tokio::time::timeout(Duration::from_secs(2), live.recv())
        .await
        .expect("live event")
        .expect("live channel")
}

#[tokio::test]
async fn emit_keeps_a_non_default_catalog_and_an_explicit_null() {
    load_env();
    let db = TestDb::create().await;
    let state = AppState::new(db.store().clone(), Vec::new(), None);
    let mut live = state.live.subscribe();
    let other = Uuid::now_v7();
    let default = db.store().catalog_id().as_uuid();

    state.emit(json!({
        "op": "update",
        "object_id": Uuid::now_v7(),
        "catalog_id": other,
    }));
    let scoped = next_live(&mut live).await;
    assert_eq!(scoped["catalog_id"], json!(other));
    assert_ne!(scoped["catalog_id"], json!(default));

    state.emit(json!({
        "op": "update",
        "object_id": Uuid::now_v7(),
        "catalog_id": null,
    }));
    let unknown = next_live(&mut live).await;
    assert!(unknown["catalog_id"].is_null());

    state.emit(json!({
        "op": "update",
        "object_id": Uuid::now_v7(),
    }));
    let stamped = next_live(&mut live).await;
    assert_eq!(stamped["catalog_id"], json!(default));
}
