-- Owner, 2026-12-19: soaps are counted in pieces. 1 pc = 10 L = 15 loads, so one load or one
-- add-on uses 1/15 pc ≈ 67 milli-units. Stock already entered in litres converts at 10 L per pc.
-- Only the seeded 1:10 mappings (100) change; an amount the owner set in Settings is kept.
UPDATE service_consumables SET qty_milli = 67
WHERE qty_milli = 100 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'L' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));
UPDATE addon_consumables SET qty_milli = 67
WHERE qty_milli = 100 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'L' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));
UPDATE inventory_items
SET unit = 'pcs', quantity_milli = quantity_milli / 10, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE is_active = 1 AND unit = 'L' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox');

-- Staff removal is a soft delete: orders, payments and audit rows keep their author.
ALTER TABLE users ADD COLUMN deleted_at TEXT NULL;
