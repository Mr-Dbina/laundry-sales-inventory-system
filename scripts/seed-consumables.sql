-- Default soap mapping (owner, 2026-12-19): 65 milli-units (0.065 pc, 65 mL of a 1,000 mL pc)
-- per load or per add-on, so 1 pc covers ~15 loads. Run by `npm run seed` after 0011.
-- Repeatable: ON CONFLICT DO NOTHING keeps any amount the owner already changed in Settings.
INSERT INTO inventory_items (name, unit, low_stock_threshold_milli, created_at, updated_at) VALUES
  ('Liquid detergent', 'pcs', 2000, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Fabcon',           'pcs', 2000, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Zonrox',           'pcs', 2000, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;

-- Drop-off includes liquid detergent and fabcon: 0.065 pc of each per load.
INSERT INTO service_consumables (service_id, item_id, qty_milli)
SELECT s.id, i.id, 65 FROM services s, inventory_items i
WHERE s.name IN ('Drop-off: standard wash', 'Drop-off: superwash')
  AND i.is_active = 1 AND lower(i.name) IN ('liquid detergent', 'fabcon')
ON CONFLICT DO NOTHING;

-- Each consumable add-on deducts 0.065 pc of the item with the same name per qty.
-- Dryer extension and Wash extension are time only: no item, no deduction.
INSERT INTO addon_consumables (addon_id, item_id, qty_milli)
SELECT a.id, i.id, 65 FROM addons a JOIN inventory_items i ON lower(i.name) = lower(a.name)
WHERE i.is_active = 1 AND lower(a.name) IN ('liquid detergent', 'fabcon', 'zonrox')
ON CONFLICT DO NOTHING;
