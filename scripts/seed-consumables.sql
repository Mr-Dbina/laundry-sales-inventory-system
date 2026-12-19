-- Default 1:10 soap mapping (owner, 2026-12-19): 1 unit = 10 loads, so 100 milli-units (0.1 unit)
-- per load or per add-on. Run by `npm run seed` after 0011. Repeatable: ON CONFLICT DO NOTHING
-- keeps any amount the owner already changed in Settings > Soap mapping.
INSERT INTO inventory_items (name, unit, low_stock_threshold_milli, created_at, updated_at) VALUES
  ('Liquid detergent', 'L', 2000, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Fabcon',           'L', 2000, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Zonrox',           'L', 2000, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;

-- Drop-off includes liquid detergent and fabcon: 0.1 unit of each per load.
INSERT INTO service_consumables (service_id, item_id, qty_milli)
SELECT s.id, i.id, 100 FROM services s, inventory_items i
WHERE s.name IN ('Drop-off: standard wash', 'Drop-off: superwash')
  AND i.is_active = 1 AND lower(i.name) IN ('liquid detergent', 'fabcon')
ON CONFLICT DO NOTHING;

-- Each consumable add-on deducts 0.1 unit of the item with the same name per qty.
-- Dryer extension is time only: no item, no deduction.
INSERT INTO addon_consumables (addon_id, item_id, qty_milli)
SELECT a.id, i.id, 100 FROM addons a JOIN inventory_items i ON lower(i.name) = lower(a.name)
WHERE i.is_active = 1 AND lower(a.name) IN ('liquid detergent', 'fabcon', 'zonrox')
ON CONFLICT DO NOTHING;
