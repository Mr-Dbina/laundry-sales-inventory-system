-- Owner, 2026-12-19: the Settings > Services Active switch is gone, so the 7 shop services are
-- always on. Turn back on any that were switched off with it (both Drop-off services were).
UPDATE services SET is_active = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE is_active = 0 AND name IN (
  'Drop-off: standard wash', 'Drop-off: superwash', 'Self-service: wash', 'Self-service: wash + dry',
  'Self-service: superwash', 'Self-service: superwash + dry', 'Self-service: dry'
);

-- Soaps re-created in litres after 0014 are converted to pcs again, by the same rule (10 L = 1 pc).
UPDATE inventory_items
SET unit = 'pcs', quantity_milli = quantity_milli / 10, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE is_active = 1 AND unit = 'L' AND lower(name) IN ('liquid detergent', 'fabcon', 'zonrox');
