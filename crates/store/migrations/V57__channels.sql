-- Publication channels: an assortment, the fields a consumer may read, and
-- the completeness rules that decide whether an object is ready.
--
-- Track E owns V56. This file is V57 so a merge of that track still runs
-- V55 -> V56 -> V57.

CREATE TABLE channels (
    id uuid PRIMARY KEY,
    catalog_id uuid NOT NULL REFERENCES catalogs (id),
    key text NOT NULL,
    name text NOT NULL,
    assortment_id uuid NOT NULL REFERENCES assortments (id),
    languages text[] NOT NULL DEFAULT '{en}',
    fields jsonb NOT NULL DEFAULT '[]',
    rules jsonb NOT NULL DEFAULT '[]',
    mode text NOT NULL DEFAULT 'auto' CHECK (mode IN ('auto', 'manual')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (catalog_id, key)
);

CREATE TRIGGER braian_stamp_catalog
    BEFORE INSERT ON channels
    FOR EACH ROW EXECUTE FUNCTION braian_stamp_catalog();

CREATE TABLE channel_publications (
    channel_id uuid NOT NULL REFERENCES channels (id) ON DELETE CASCADE,
    object_id uuid NOT NULL REFERENCES objects (id) ON DELETE CASCADE,
    status text NOT NULL CHECK (status IN ('published', 'incomplete', 'removed')),
    published_version bigint,
    published_seq bigint,
    payload jsonb,
    missing jsonb NOT NULL DEFAULT '[]',
    evaluated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (channel_id, object_id)
);

-- Feed readers take every row that still has a last valid payload and has not
-- been removed. `incomplete` rows stay in this index so a live storefront keeps
-- the previous SKU while an editor fills a required field again.
CREATE INDEX channel_publications_feed
    ON channel_publications (channel_id, published_seq, object_id)
    WHERE payload IS NOT NULL AND status <> 'removed';

CREATE INDEX channel_publications_object ON channel_publications (object_id);
