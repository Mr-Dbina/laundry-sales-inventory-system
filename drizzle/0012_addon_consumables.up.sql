-- Add-ons that use stock (liquid detergent, fabcon, zonrox) deduct qty × qty_milli from the
-- linked item on each sale, like service_consumables does per load. Default 1:10 mapping
-- (100 milli-units = 0.1 unit) is written by `npm run seed` (scripts/seed-consumables.sql).
CREATE TABLE addon_consumables (
  addon_id  INTEGER NOT NULL
            CONSTRAINT fk_addon_consumables_addon_id REFERENCES addons(id) ON DELETE CASCADE ON UPDATE CASCADE,
  item_id   INTEGER NOT NULL
            CONSTRAINT fk_addon_consumables_item_id REFERENCES inventory_items(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  PRIMARY KEY (addon_id, item_id)
);
