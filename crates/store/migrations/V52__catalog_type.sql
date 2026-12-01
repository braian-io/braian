-- One object type per catalog. `kind` (master/source) is gone, and there is
-- no default catalog: `braian_catalog()` requires the session setting.
--
-- `type_key` stays null on rows that already exist. The installation catalog
-- (018f1000-0000-7000-8000-000000000001) holds several types; enforcing one
-- type there waits for the later split. A null type means "not enforced".
-- New catalogs set `type_key` in the application.

ALTER TABLE catalogs ADD COLUMN IF NOT EXISTS type_key text;

DROP INDEX IF EXISTS catalogs_one_master;

ALTER TABLE catalogs DROP COLUMN IF EXISTS kind;

CREATE OR REPLACE FUNCTION braian_catalog() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE
    raw text;
BEGIN
    raw := NULLIF(current_setting('braian.catalog', true), '');
    IF raw IS NULL THEN
        RAISE EXCEPTION 'catalog_required'
            USING ERRCODE = 'P0001',
                  HINT = 'set braian.catalog before reading or writing catalog data';
    END IF;
    RETURN raw::uuid;
END;
$$;
