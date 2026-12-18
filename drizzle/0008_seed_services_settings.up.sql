-- Doc 4 §10.1 reference data. A8: example rates; owner replaces before go-live.
-- Repeatable: also run by `npm run seed`; ON CONFLICT DO NOTHING keys on the unique name/key.
INSERT INTO services (name, includes_soap, rate_centavos_per_kg, sort_order, created_at, updated_at) VALUES
  ('Wash, dry, fold + soap',    1, 12000, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Wash, dry + soap',          1, 11000, 2, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Wash + soap',               1,  9000, 3, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Dry only',                  0,  7000, 4, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Wash, dry, fold (no soap)', 0, 11000, 5, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Wash, dry (no soap)',       0, 10000, 6, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Wash only (no soap)',       0,  8000, 7, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;

INSERT INTO settings (key, value, updated_at) VALUES
  ('shop.name', 'My Laundry Shop', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('app.theme_default', 'dark', strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;
