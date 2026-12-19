-- Shop sign (owner, 2026-12-19): self-service dryer extension is ₱25, not ₱35.
-- Only changes the seeded price; an owner edit in Settings is kept. Old orders keep their snapshot.
UPDATE addons SET price_centavos = 2500, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE name = 'Dryer extension (self-service)' AND price_centavos = 3500;
