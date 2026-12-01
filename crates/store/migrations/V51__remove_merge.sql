-- Merge is no longer part of the core. Drop the merge tables and the objects
-- a merge run created. Catalogs, objects as a table, and definition_revisions
-- stay. changes.origin stays as history.
--
-- A merge-created object is one whose earliest create change carries a complete
-- merge origin: profile, profile_revision, source_catalog, source_object and
-- source_key. A later merge patch on a pre-existing object, or an origin that
-- is missing or incomplete, leaves the object.

CREATE OR REPLACE FUNCTION braian_is_merge_origin(origin jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT origin IS NOT NULL
        AND jsonb_typeof(origin) = 'object'
        AND jsonb_typeof(origin->'profile') = 'string'
        AND length(origin->>'profile') > 0
        AND jsonb_typeof(origin->'profile_revision') = 'number'
        AND jsonb_typeof(origin->'source_catalog') = 'string'
        AND length(origin->>'source_catalog') > 0
        AND jsonb_typeof(origin->'source_object') = 'string'
        AND length(origin->>'source_object') > 0
        AND jsonb_typeof(origin->'source_key') = 'string'
        AND length(origin->>'source_key') > 0;
$$;

CREATE OR REPLACE FUNCTION braian_remove_merge_created_objects()
RETURNS TABLE(object_id uuid, object_key text)
LANGUAGE plpgsql AS $$
DECLARE
    rec record;
BEGIN
    FOR rec IN
        SELECT o.id, o.key
        FROM objects o
        JOIN LATERAL (
            SELECT c.origin
            FROM changes c
            WHERE c.object_id = o.id AND c.op = 'create'
            ORDER BY c.seq ASC
            LIMIT 1
        ) created ON true
        WHERE braian_is_merge_origin(created.origin)
        ORDER BY o.key NULLS LAST, o.id
    LOOP
        DELETE FROM links
        WHERE links.object_id = rec.id OR links.from_id = rec.id OR links.to_id = rec.id;
        DELETE FROM object_values WHERE object_values.object_id = rec.id;
        DELETE FROM object_structures WHERE object_structures.object_id = rec.id;
        DELETE FROM objects WHERE objects.id = rec.id;
        object_id := rec.id;
        object_key := COALESCE(rec.key, '');
        RAISE NOTICE 'removed merge-created object id=% key=%', object_id, object_key;
        RETURN NEXT;
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION braian_strip_view_ids(node jsonb, drop_ids text[])
RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    kind text;
    child jsonb;
    children jsonb := '[]'::jsonb;
    views jsonb := '[]'::jsonb;
    view_id text;
    active integer;
    i integer := 0;
    kept integer := 0;
    chosen integer;
    fallback integer := 0;
BEGIN
    IF node IS NULL OR jsonb_typeof(node) <> 'object' THEN
        RETURN node;
    END IF;
    kind := node->>'type';
    IF kind = 'split' THEN
        FOR child IN
            SELECT value FROM jsonb_array_elements(COALESCE(node->'children', '[]'::jsonb))
        LOOP
            children := children || jsonb_build_array(braian_strip_view_ids(child, drop_ids));
        END LOOP;
        RETURN jsonb_set(node, '{children}', children);
    ELSIF kind = 'tabs' THEN
        active := COALESCE((node->>'active')::integer, 0);
        FOR view_id IN
            SELECT value FROM jsonb_array_elements_text(COALESCE(node->'views', '[]'::jsonb))
        LOOP
            IF view_id = ANY (drop_ids) THEN
                i := i + 1;
                CONTINUE;
            END IF;
            views := views || jsonb_build_array(to_jsonb(view_id));
            IF i = active THEN
                chosen := kept;
            ELSIF i < active THEN
                fallback := kept;
            END IF;
            kept := kept + 1;
            i := i + 1;
        END LOOP;
        IF kept = 0 THEN
            chosen := 0;
        ELSE
            chosen := COALESCE(chosen, LEAST(fallback, kept - 1));
        END IF;
        node := jsonb_set(node, '{views}', views);
        node := jsonb_set(node, '{active}', to_jsonb(chosen));
        RETURN node;
    ELSE
        RETURN node;
    END IF;
END;
$$;

DO $$
DECLARE
    drop_ids text[];
    removed record;
    removed_count integer := 0;
BEGIN
    SELECT COALESCE(array_agg(DISTINCT id), ARRAY[]::text[])
    INTO drop_ids
    FROM (
        SELECT id::text AS id
        FROM views
        WHERE type_key IN ('merge_profiles', 'ownership_rules', 'merge_runs')
        UNION
        SELECT unnest(ARRAY[
            '018f2000-0000-7000-8000-000000000803',
            '018f2000-0000-7000-8000-000000000804',
            '018f2000-0000-7000-8000-000000000805'
        ])
    ) ids;

    UPDATE workspaces
    SET layout = braian_strip_view_ids(layout, drop_ids)
    WHERE layout IS NOT NULL;

    UPDATE workspace_states
    SET document = jsonb_set(
        document,
        '{layout}',
        braian_strip_view_ids(document->'layout', drop_ids)
    )
    WHERE document ? 'layout';

    DELETE FROM views
    WHERE type_key IN ('merge_profiles', 'ownership_rules', 'merge_runs')
       OR id::text = ANY (drop_ids);
    DELETE FROM view_types
    WHERE key IN ('merge_profiles', 'ownership_rules', 'merge_runs');

    UPDATE proposal_rows
    SET status = 'rejected'
    WHERE status = 'pending'
      AND patch->>'op' IN (
          'upsert_merge_profile',
          'delete_merge_profile',
          'set_ownership_rules'
      );

    UPDATE model_drafts
    SET steps = COALESCE((
        SELECT jsonb_agg(item.step ORDER BY item.ord)
        FROM jsonb_array_elements(steps) WITH ORDINALITY AS item(step, ord)
        WHERE COALESCE(item.step->>'op', '') NOT IN (
            'upsert_merge_profile',
            'delete_merge_profile',
            'set_ownership_rules'
        )
    ), '[]'::jsonb)
    WHERE EXISTS (
        SELECT 1
        FROM jsonb_array_elements(steps) AS step
        WHERE step->>'op' IN (
            'upsert_merge_profile',
            'delete_merge_profile',
            'set_ownership_rules'
        )
    );

    -- Drop merge tables before deleting objects so their foreign keys are gone.
    DROP TABLE IF EXISTS merge_links;
    DROP TABLE IF EXISTS merge_run_rows;
    DROP TABLE IF EXISTS merge_profile_revisions;
    DROP TABLE IF EXISTS merge_profiles;
    DROP TABLE IF EXISTS ownership_revisions;
    DROP TABLE IF EXISTS consumer_cursor;

    FOR removed IN SELECT * FROM braian_remove_merge_created_objects() LOOP
        removed_count := removed_count + 1;
    END LOOP;
    RAISE NOTICE 'removed % merge-created object(s)', removed_count;
END $$;

DROP FUNCTION braian_strip_view_ids(jsonb, text[]);
