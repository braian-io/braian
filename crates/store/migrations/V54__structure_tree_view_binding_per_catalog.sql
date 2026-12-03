-- Keyless structure trees take their structure from the workspace's own catalog.
--
-- V46 is already applied on existing databases, so its checksum cannot change.
-- Its UPDATE also never saw rows in CI: it runs during migrate, before any
-- definition or view exists, and it read the newest definition_revisions row
-- in the whole database. After the catalog split that row can belong to
-- product, item, or supplier. A view that already stores a key or an id is
-- left alone, including trees bound by the old statement.

UPDATE views AS target
SET state = target.state || jsonb_strip_nulls(jsonb_build_object(
    'structure_key', picked.key,
    'structure_id', picked.structure_id
))
FROM (
    SELECT DISTINCT ON (v.id)
        v.id AS view_id,
        structure->>'key' AS key,
        structure->>'id' AS structure_id
    FROM views AS v
    JOIN workspaces AS w ON w.id = v.workspace_id
    JOIN LATERAL (
        SELECT definitions
        FROM definition_revisions AS dr
        WHERE dr.catalog_id = w.catalog_id
        ORDER BY dr.model_revision DESC
        LIMIT 1
    ) AS latest ON true
    JOIN LATERAL jsonb_array_elements(
        COALESCE(latest.definitions->'structures', '[]'::jsonb)
    ) AS structure ON true
    WHERE w.deleted_at IS NULL
      AND v.type_key = 'structure_tree'
      AND v.deleted_at IS NULL
      AND (v.state->>'structure_key' IS NULL OR btrim(v.state->>'structure_key') = '')
      AND (v.state->>'structure_id' IS NULL OR btrim(v.state->>'structure_id') = '')
      AND structure->>'key' IS NOT NULL
      AND btrim(structure->>'key') <> ''
      AND (
        lower(btrim(v.title)) = lower(btrim(COALESCE(structure->'labels'->>'en', structure->>'key')))
        OR lower(btrim(v.title)) = lower(btrim(structure->>'key'))
      )
    ORDER BY
        v.id,
        CASE
            WHEN lower(btrim(v.title)) = lower(btrim(structure->>'key')) THEN 0
            ELSE 1
        END,
        structure->>'key'
) AS picked
WHERE target.id = picked.view_id;
