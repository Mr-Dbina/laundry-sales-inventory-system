ALTER TABLE users DROP COLUMN deleted_at;

-- Back to litres. Stock below 0.001 L of precision is lost by the earlier divide (at most 9 milli).
UPDATE inventory_items
SET unit = 'L', quantity_milli = quantity_milli * 10, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE is_active = 1 AND unit = 'pcs' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox');
UPDATE service_consumables SET qty_milli = 100
WHERE qty_milli = 67 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'L' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));
UPDATE addon_consumables SET qty_milli = 100
WHERE qty_milli = 67 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'L' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));
