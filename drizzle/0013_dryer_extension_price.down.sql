UPDATE addons SET price_centavos = 3500, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE name = 'Dryer extension (self-service)' AND price_centavos = 2500;
