CREATE TABLE inventory_movements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id     INTEGER NOT NULL
              CONSTRAINT fk_movements_item_id REFERENCES inventory_items(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  delta_milli INTEGER NOT NULL CHECK (delta_milli <> 0),
  reason      TEXT    NOT NULL CHECK (reason IN ('sale','restock','adjustment')),
  order_id    INTEGER NULL
              CONSTRAINT fk_movements_order_id REFERENCES orders(id) ON DELETE SET NULL ON UPDATE CASCADE,
  note        TEXT    NULL CHECK (note IS NULL OR length(note) <= 200),
  created_by  INTEGER NOT NULL
              CONSTRAINT fk_movements_created_by REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  created_at  TEXT    NOT NULL,
  CONSTRAINT ck_movements_sale_order CHECK (
    (reason = 'sale' AND order_id IS NOT NULL) OR
    (reason <> 'sale' AND order_id IS NULL)
  ),
  CONSTRAINT ck_movements_adjustment_note CHECK (
    reason <> 'adjustment' OR (note IS NOT NULL AND length(note) >= 1)
  )
);
CREATE INDEX idx_movements_item_created ON inventory_movements(item_id, created_at DESC);
CREATE INDEX idx_movements_order_id ON inventory_movements(order_id);

CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id     INTEGER NOT NULL
               CONSTRAINT fk_audit_actor_id REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  action       TEXT    NOT NULL CHECK (length(action) BETWEEN 1 AND 60),
  entity_type  TEXT    NOT NULL CHECK (entity_type IN ('order','user','service','item','payment','adjustment','settings')),
  entity_id    INTEGER NULL,
  details_json TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(details_json)),
  created_at   TEXT    NOT NULL
);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id, created_at DESC);
