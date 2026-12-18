-- Fails (FK RESTRICT) once orders reference these services; that is intended.
DELETE FROM services WHERE name IN (
  'Self-service: wash, dry + soap', 'Self-service: wash, dry (no soap)', 'Self-service: wash + soap',
  'Self-service: wash only (no soap)', 'Self-service: dry only'
);
