-- V51 dropped merge tables and called braian_remove_merge_created_objects, but it
-- never cleared the legacy relations table (V3, FK to objects without cascade).
-- On databases where that table still existed, rows blocked hard-deleting
-- merge-created objects; V51 also never removed those relation rows themselves.
-- V23 normally migrates relations into links and drops the table. This migration
-- is idempotent and safe when relations is already gone.

DO $$
DECLARE
    removed record;
    removed_count integer := 0;
BEGIN
    IF to_regclass('public.relations') IS NOT NULL THEN
        -- Rows whose article_of / variant_of / related endpoints are merge-created
        -- objects (earliest create change has a complete merge origin).
        DELETE FROM relations AS r
        WHERE EXISTS (
            SELECT 1
            FROM objects AS o
            JOIN LATERAL (
                SELECT c.origin
                FROM changes AS c
                WHERE c.object_id = o.id AND c.op = 'create'
                ORDER BY c.seq ASC
                LIMIT 1
            ) AS created ON true
            WHERE braian_is_merge_origin(created.origin)
              AND (o.id = r.from_id OR o.id = r.to_id)
        );

        -- Orphans where an endpoint object is already gone.
        DELETE FROM relations AS r
        WHERE NOT EXISTS (SELECT 1 FROM objects AS o WHERE o.id = r.from_id)
           OR NOT EXISTS (SELECT 1 FROM objects AS o WHERE o.id = r.to_id);

        -- Any remaining rows are obsolete; links replaced this table in V23.
        DELETE FROM relations;

        DROP TABLE relations;
    END IF;

    FOR removed IN SELECT * FROM braian_remove_merge_created_objects() LOOP
        removed_count := removed_count + 1;
    END LOOP;
    IF removed_count > 0 THEN
        RAISE NOTICE 'V55 removed % merge-created object(s) after relation cleanup', removed_count;
    END IF;
END $$;

-- Link rows that still reference a missing endpoint after the pass above.
DELETE FROM links AS l
WHERE NOT EXISTS (SELECT 1 FROM objects AS o WHERE o.id = l.object_id)
   OR NOT EXISTS (SELECT 1 FROM objects AS o WHERE o.id = l.from_id)
   OR NOT EXISTS (SELECT 1 FROM objects AS o WHERE o.id = l.to_id);