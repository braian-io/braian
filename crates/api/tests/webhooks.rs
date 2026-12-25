//! Webhook cache: empty instances stop querying after the first load, and
//! create invalidates the cache.

use braian_api::AppState;
use braian_store::testing::TestDb;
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

#[tokio::test]
async fn webhook_cache_serves_empty_and_invalidates_after_create() {
    load_env();
    let db = TestDb::create().await;
    let state = AppState::new(db.store().clone(), Vec::new(), None);

    let first = state.webhooks.get_or_load(db.store()).await.unwrap();
    assert!(first.is_empty());
    assert_eq!(state.webhooks.snapshot().await.unwrap().len(), 0);

    db.store()
        .create_webhook(Uuid::now_v7(), "http://127.0.0.1:9/hook", "secret", None)
        .await
        .unwrap();
    let stale = state.webhooks.get_or_load(db.store()).await.unwrap();
    assert!(
        stale.is_empty(),
        "a write that skips invalidation must keep the cached empty list"
    );

    state.invalidate_webhooks().await;
    assert!(state.webhooks.snapshot().await.is_none());
    let fresh = state.webhooks.get_or_load(db.store()).await.unwrap();
    assert_eq!(fresh.len(), 1);
    assert_eq!(fresh[0].1, "http://127.0.0.1:9/hook");
}

#[tokio::test]
async fn webhook_cache_does_not_store_an_empty_list_after_a_db_error() {
    load_env();
    let db = TestDb::create().await;
    let state = AppState::new(db.store().clone(), Vec::new(), None);
    db.store()
        .create_webhook(Uuid::now_v7(), "http://127.0.0.1:9/hook", "secret", None)
        .await
        .unwrap();
    let loaded = state.webhooks.get_or_load(db.store()).await.unwrap();
    assert_eq!(loaded.len(), 1);

    let (client, connection) = tokio_postgres::connect(&db.database_url(), tokio_postgres::NoTls)
        .await
        .unwrap();
    tokio::spawn(async move {
        let _ = connection.await;
    });
    client
        .batch_execute("ALTER TABLE webhooks RENAME TO webhooks_hidden")
        .await
        .unwrap();
    state.invalidate_webhooks().await;
    let failed = state.webhooks.get_or_load(db.store()).await;
    assert!(
        failed.is_err(),
        "a missing webhooks table must fail the load"
    );
    assert!(
        state.webhooks.snapshot().await.is_none(),
        "a DB error must not cache an empty webhook list"
    );

    client
        .batch_execute("ALTER TABLE webhooks_hidden RENAME TO webhooks")
        .await
        .unwrap();
    let retried = state.webhooks.get_or_load(db.store()).await.unwrap();
    assert_eq!(retried.len(), 1);
}
