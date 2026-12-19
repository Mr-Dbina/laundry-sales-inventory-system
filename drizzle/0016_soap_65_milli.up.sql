-- Owner, 2026-12-19: soap use is 65 milli-units (0.065 pc, 65 mL of a 1,000 mL pc) per load or
-- add-on, so 1 pc covers ~15 loads. Only the old default (67) changes; owner-set amounts are kept.
UPDATE service_consumables SET qty_milli = 65
WHERE qty_milli = 67 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'pcs' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));
UPDATE addon_consumables SET qty_milli = 65
WHERE qty_milli = 67 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'pcs' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));

-- The shop's 3 soaps were adjusted to 10 pcs after 0015 had already turned 10 L into 1 pc. Set them
-- back to 1 pc through the ledger (-9 pcs adjustment, attributed to the first owner). Exact 10 pcs
-- only, and only when an owner exists to author the movement.
INSERT INTO inventory_movements (item_id, delta_milli, reason, note, created_by, created_at)
SELECT i.id, -9000, 'adjustment', 'MIG-16: 10 pcs back to 1 pc',
  (SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM inventory_items i
WHERE i.is_active = 1 AND i.unit = 'pcs' AND i.quantity_milli = 10000
  AND lower(i.name) IN ('liquid detergent', 'fabcon', 'zonrox')
  AND EXISTS (SELECT 1 FROM users WHERE role = 'owner');
UPDATE inventory_items
SET quantity_milli = 1000, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id IN (SELECT item_id FROM inventory_movements WHERE note = 'MIG-16: 10 pcs back to 1 pc');
