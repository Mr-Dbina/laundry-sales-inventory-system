-- Real shop prices (owner, 2026-12-19). Replaces the example per-kg services from 0008/0009,
-- which are deactivated (not deleted) so any order that references them stays valid.
-- Repeatable: also run by `npm run seed`; ON CONFLICT DO NOTHING keys on the unique name.
UPDATE services SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE is_active = 1 AND name IN (
  'Wash, dry, fold + soap', 'Wash, dry + soap', 'Wash + soap', 'Dry only',
  'Wash, dry, fold (no soap)', 'Wash, dry (no soap)', 'Wash only (no soap)',
  'Self-service: wash, dry + soap', 'Self-service: wash, dry (no soap)', 'Self-service: wash + soap',
  'Self-service: wash only (no soap)', 'Self-service: dry only'
);

-- Drop-off includes liquid detergent, fabcon, dry and fold. Self-service wash + dry = wash 80 + dry 80.
INSERT INTO services (name, includes_soap, price_centavos_per_load, sort_order, created_at, updated_at) VALUES
  ('Drop-off: standard wash',       1, 22000, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Drop-off: superwash',           1, 23500, 2, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: wash',            0,  8000, 3, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: wash + dry',      0, 16000, 4, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: superwash',       0,  9500, 5, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: superwash + dry', 0, 17500, 6, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: dry',             0,  8000, 7, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;

INSERT INTO addons (name, price_centavos, sort_order, created_at, updated_at) VALUES
  ('Liquid detergent',               1500, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Fabcon',                         1500, 2, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Zonrox',                         1500, 3, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Dryer extension (self-service)', 3500, 4, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Dryer extension (drop-off)',     2500, 5, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;
