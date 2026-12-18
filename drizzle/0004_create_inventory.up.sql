CREATE TABLE inventory_items (
  id                         INTEGER PRIMARY KEY AUTOINCREMENT,
  name                       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  unit                       TEXT    NOT NULL CHECK (length(unit) BETWEEN 1 AND 20),
  quantity_milli             INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold_milli  INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_threshold_milli >= 0),
  is_active                  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at                 TEXT    NOT NULL,
  updated_at                 TEXT    NOT NULL
);
CREATE UNIQUE INDEX uq_inventory_items_active_name ON inventory_items(lower(name)) WHERE is_active = 1;

CREATE TABLE service_consumables (
  service_id INTEGER NOT NULL
             CONSTRAINT fk_consumables_service_id REFERENCES services(id) ON DELETE CASCADE ON UPDATE CASCADE,
  item_id    INTEGER NOT NULL
             CONSTRAINT fk_consumables_item_id REFERENCES inventory_items(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  qty_milli  INTEGER NOT NULL CHECK (qty_milli > 0),
  PRIMARY KEY (service_id, item_id)
);
