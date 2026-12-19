-- Undo 0017: remove the new add-ons (deactivate if an order already uses them) and turn the two
-- old dryer extensions back on.
UPDATE addons SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE name IN ('Dryer extension', 'Wash extension');
DELETE FROM addons
WHERE name IN ('Dryer extension', 'Wash extension') AND id NOT IN (SELECT addon_id FROM order_addons);
UPDATE addons SET is_active = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE name IN ('Dryer extension (self-service)', 'Dryer extension (drop-off)');
