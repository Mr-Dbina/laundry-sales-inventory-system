-- Self-service: customer runs the machines and folds. Same per-kg pricing and 7 kg minimum.
-- A8: example rates; owner replaces before go-live. Repeatable via `npm run seed`.
INSERT INTO services (name, includes_soap, rate_centavos_per_kg, sort_order, created_at, updated_at) VALUES
  ('Self-service: wash, dry + soap',    1, 9000,  8, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: wash, dry (no soap)', 0, 8000,  9, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: wash + soap',         1, 6000, 10, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: wash only (no soap)', 0, 5000, 11, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('Self-service: dry only',            0, 4000, 12, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT DO NOTHING;
