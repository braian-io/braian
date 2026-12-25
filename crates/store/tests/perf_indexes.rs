//! V56 performance indexes exist after a fresh migrate.

use braian_store::testing::TestDb;

#[tokio::test]
async fn v56_perf_indexes_are_present() {
    let sql = include_str!("../migrations/V56__perf_indexes.sql");
    assert!(sql.contains("CREATE INDEX IF NOT EXISTS agent_messages_run_kind_created"));
    assert!(sql.contains("ON agent_messages (run_id, kind, created_at DESC)"));
    assert!(sql.contains("objects_catalog_active_id"));
    assert!(sql.contains("objects_catalog_active_type_id"));
    assert!(sql.contains("INCLUDE (key, type_id, version)"));
    assert!(sql.contains("INCLUDE (key, version)"));

    let db = TestDb::create().await;
    let (client, connection) = tokio_postgres::connect(&db.database_url(), tokio_postgres::NoTls)
        .await
        .unwrap();
    tokio::spawn(async move {
        let _ = connection.await;
    });
    let rows = client
        .query(
            "SELECT indexname, indexdef FROM pg_indexes
             WHERE indexname IN (
               'agent_messages_run_kind_created',
               'objects_catalog_active_id',
               'objects_catalog_active_type_id'
             )
             ORDER BY indexname",
            &[],
        )
        .await
        .unwrap();
    let names: Vec<String> = rows.iter().map(|row| row.get(0)).collect();
    assert_eq!(
        names,
        vec![
            "agent_messages_run_kind_created".to_string(),
            "objects_catalog_active_id".to_string(),
            "objects_catalog_active_type_id".to_string(),
        ]
    );
    let defs: Vec<String> = rows.iter().map(|row| row.get(1)).collect();
    assert!(defs[0].contains("run_id, kind, created_at DESC"));
    assert!(defs[1].contains("catalog_id, id"));
    assert!(defs[1].contains("INCLUDE (key, type_id, version)"));
    assert!(defs[2].contains("catalog_id, type_id, id"));
}
