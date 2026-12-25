-- Saved views belong to a person. Private views stay with the owner.
-- Shared views are a live link for every signed-in user in the installation.
-- V59 is reserved for the Activity view.

ALTER TABLE views
    ADD COLUMN owner_id uuid REFERENCES users (id),
    ADD COLUMN visibility text NOT NULL DEFAULT 'private',
    ADD COLUMN share_token text;

UPDATE views AS v
SET owner_id = w.owner_id
FROM workspaces AS w
WHERE v.workspace_id = w.id
  AND v.owner_id IS NULL;

-- Views whose workspace is gone still need an owner before NOT NULL.
UPDATE views
SET owner_id = (SELECT id FROM users ORDER BY created_at, id LIMIT 1)
WHERE owner_id IS NULL
  AND EXISTS (SELECT 1 FROM users);

ALTER TABLE views
    ALTER COLUMN owner_id SET NOT NULL;

ALTER TABLE views
    ADD CONSTRAINT views_visibility_check
    CHECK (visibility IN ('private', 'shared'));

CREATE UNIQUE INDEX views_share_token_active
    ON views (share_token)
    WHERE share_token IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX views_shared_live
    ON views (visibility, owner_id)
    WHERE visibility = 'shared' AND deleted_at IS NULL;

CREATE INDEX views_owner_live
    ON views (owner_id)
    WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION views_assign_owner() RETURNS trigger AS $$
BEGIN
    IF NEW.owner_id IS NULL THEN
        SELECT owner_id INTO NEW.owner_id
        FROM workspaces
        WHERE id = NEW.workspace_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER views_assign_owner
    BEFORE INSERT ON views
    FOR EACH ROW
    EXECUTE FUNCTION views_assign_owner();
