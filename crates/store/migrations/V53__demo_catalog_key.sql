-- One-time rename of the installation catalog. The API rejects a key change
-- (`catalog_key_locked`). This migration is the exception: the row
-- 018f1000-0000-7000-8000-000000000001 becomes the Product catalog.
-- `type_key` stays null until the demo split moves articles and suppliers
-- out. An empty database (tests) keeps a null type so it can still store
-- whatever type the test installs.

UPDATE catalogs
SET key = 'product',
    name = CASE WHEN name = 'Master catalog' THEN 'Product' ELSE name END
WHERE id = '018f1000-0000-7000-8000-000000000001'
  AND key = 'master';
