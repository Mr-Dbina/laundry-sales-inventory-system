-- Shop prices per load (not per kg) plus optional add-ons (A8 resolved 2026-12-19).
-- orders.charged_weight_g is legacy (old 7 kg minimum); still written, no longer priced.
ALTER TABLE services RENAME COLUMN rate_centavos_per_kg TO price_centavos_per_load;
ALTER TABLE orders RENAME COLUMN rate_centavos_per_kg TO price_centavos_per_load;
ALTER TABLE orders ADD COLUMN loads INTEGER NOT NULL DEFAULT 1 CHECK (loads BETWEEN 1 AND 50);

CREATE TABLE addons (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  price_centavos INTEGER NOT NULL CHECK (price_centavos > 0),
  is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order     INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at     TEXT    NOT NULL,
  updated_at     TEXT    NOT NULL
);
CREATE UNIQUE INDEX uq_addons_name ON addons(lower(name));

-- Snapshot of name and price at sale time, like orders.service_name.
CREATE TABLE order_addons (
  order_id       INTEGER NOT NULL
                 CONSTRAINT fk_order_addons_order_id REFERENCES orders(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  addon_id       INTEGER NOT NULL
                 CONSTRAINT fk_order_addons_addon_id REFERENCES addons(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  addon_name     TEXT    NOT NULL CHECK (length(addon_name) BETWEEN 1 AND 60),
  price_centavos INTEGER NOT NULL CHECK (price_centavos > 0),
  qty            INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 50),
  PRIMARY KEY (order_id, addon_id)
);
