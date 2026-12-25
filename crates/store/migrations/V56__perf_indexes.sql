-- Track E: indexes for agent-run message lookups and catalog-scoped object lists.
-- Earlier migrations stay unchanged. These statements are idempotent.

CREATE INDEX IF NOT EXISTS agent_messages_run_kind_created
    ON agent_messages (run_id, kind, created_at DESC);

CREATE INDEX IF NOT EXISTS objects_catalog_active_id
    ON objects (catalog_id, id)
    INCLUDE (key, type_id, version)
    WHERE deleted_at IS NULL AND key IS NOT NULL;

CREATE INDEX IF NOT EXISTS objects_catalog_active_type_id
    ON objects (catalog_id, type_id, id)
    INCLUDE (key, version)
    WHERE deleted_at IS NULL AND key IS NOT NULL;
