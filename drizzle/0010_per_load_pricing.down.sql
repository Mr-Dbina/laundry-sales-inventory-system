DROP TABLE order_addons;
DROP TABLE addons;
ALTER TABLE orders DROP COLUMN loads;
ALTER TABLE orders RENAME COLUMN price_centavos_per_load TO rate_centavos_per_kg;
ALTER TABLE services RENAME COLUMN price_centavos_per_load TO rate_centavos_per_kg;
