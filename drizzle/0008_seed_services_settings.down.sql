-- Fails (FK RESTRICT) once orders reference these services; that is intended.
DELETE FROM services WHERE name IN (
  'Wash, dry, fold + soap', 'Wash, dry + soap', 'Wash + soap', 'Dry only',
  'Wash, dry, fold (no soap)', 'Wash, dry (no soap)', 'Wash only (no soap)'
);
DELETE FROM settings WHERE key IN ('shop.name', 'app.theme_default');
