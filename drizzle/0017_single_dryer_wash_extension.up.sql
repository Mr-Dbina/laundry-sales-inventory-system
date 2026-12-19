-- Owner, 2026-12-19: one Dryer extension (₱25) for both drop-off and self-service, plus a new Wash
-- extension (₱25). Both are time only: no addon_consumables row, so no stock is deducted.
-- The two old dryer rows are deactivated, not deleted: past orders keep their add-on snapshot.
-- They stay in the table, so `npm run seed` (which re-runs 0011) cannot re-insert them.
UPDATE addons SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE is_active = 1 AND name IN ('Dryer extension (self-service)', 'Dryer extension (drop-off)');

INSERT INTO addons (name, price_centavos, sort_order, created_at, updated_at) VALUES
  ('Dryer extension', 2500, 4, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Wash extension',  2500, 5, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;
