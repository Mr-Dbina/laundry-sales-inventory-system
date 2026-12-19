-- Fails (FK RESTRICT) once orders reference these rows; that is intended.
DELETE FROM addons WHERE name IN (
  'Liquid detergent', 'Fabcon', 'Zonrox', 'Dryer extension (self-service)', 'Dryer extension (drop-off)'
);
DELETE FROM services WHERE name IN (
  'Drop-off: standard wash', 'Drop-off: superwash', 'Self-service: wash', 'Self-service: wash + dry',
  'Self-service: superwash', 'Self-service: superwash + dry', 'Self-service: dry'
);
UPDATE services SET is_active = 1 WHERE name IN (
  'Wash, dry, fold + soap', 'Wash, dry + soap', 'Wash + soap', 'Dry only',
  'Wash, dry, fold (no soap)', 'Wash, dry (no soap)', 'Wash only (no soap)',
  'Self-service: wash, dry + soap', 'Self-service: wash, dry (no soap)', 'Self-service: wash + soap',
  'Self-service: wash only (no soap)', 'Self-service: dry only'
);
