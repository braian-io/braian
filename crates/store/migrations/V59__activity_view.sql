-- My activity lists the signed-in person's writes and proposal decisions.
-- resolved_by records who accepted or discarded a proposal. Existing closed
-- rows stay null: the proposals table did not store that person before.

INSERT INTO view_types (key, title, builtin) VALUES
    ('activity', 'Activity', true)
ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, builtin = EXCLUDED.builtin;

ALTER TABLE proposals
    ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES principals (id);

CREATE INDEX IF NOT EXISTS changes_actor_seq
    ON changes (actor, seq DESC);

CREATE INDEX IF NOT EXISTS changes_actor_at
    ON changes (actor, at DESC, seq DESC);

CREATE INDEX IF NOT EXISTS changes_behalf_seq
    ON changes (on_behalf_of, seq DESC)
    WHERE on_behalf_of IS NOT NULL;

CREATE INDEX IF NOT EXISTS changes_behalf_at
    ON changes (on_behalf_of, at DESC, seq DESC)
    WHERE on_behalf_of IS NOT NULL;

CREATE INDEX IF NOT EXISTS proposals_resolved_by_at
    ON proposals (resolved_by, resolved_at DESC)
    WHERE resolved_by IS NOT NULL;
