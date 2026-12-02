-- One-time rename of the installation catalog. The API rejects a key change
-- (`catalog_key_locked`). This migration is the exception: the row
-- 018f1000-0000-7000-8000-000000000001 becomes the Product catalog.
--
-- It applies only when the session has `braian.demo_catalog_split` = on.
-- A normal migrate leaves the key `master` and the name `Master catalog`,
-- so existing demo data is unchanged. `braian split-demo-catalogs` runs the
-- same update itself, because this file does not run a second time.
-- `type_key` stays null until that command moves articles and suppliers out.

UPDATE catalogs
SET key = 'product',
    name = CASE WHEN name = 'Master catalog' THEN 'Product' ELSE name END
WHERE id = '018f1000-0000-7000-8000-000000000001'
  AND key = 'master'
  AND current_setting('braian.demo_catalog_split', true) = 'on';
