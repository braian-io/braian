-- An object can sit in several groups of one structure. Existing rows keep
-- their single membership; the wider key only allows more rows.

ALTER TABLE object_structures DROP CONSTRAINT object_structures_pkey;
ALTER TABLE object_structures ADD PRIMARY KEY (object_id, structure_id, group_id);
