-- Undo the 1 pc correction (back to 10 pcs) and the 65-milli default (back to 67).
UPDATE inventory_items
SET quantity_milli = quantity_milli + 9000, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id IN (SELECT item_id FROM inventory_movements WHERE note = 'MIG-16: 10 pcs back to 1 pc');
DELETE FROM inventory_movements WHERE note = 'MIG-16: 10 pcs back to 1 pc';
UPDATE service_consumables SET qty_milli = 67
WHERE qty_milli = 65 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'pcs' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));
UPDATE addon_consumables SET qty_milli = 67
WHERE qty_milli = 65 AND item_id IN (SELECT id FROM inventory_items
  WHERE is_active = 1 AND unit = 'pcs' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox'));
