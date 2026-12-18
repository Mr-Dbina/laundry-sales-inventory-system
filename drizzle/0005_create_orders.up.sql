CREATE TABLE orders (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  client_request_id     TEXT    NULL,
  customer_name         TEXT    NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 80),
  customer_phone        TEXT    NULL CHECK (customer_phone IS NULL OR length(customer_phone) <= 20),
  service_id            INTEGER NOT NULL
                        CONSTRAINT fk_orders_service_id REFERENCES services(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  service_name          TEXT    NOT NULL CHECK (length(service_name) BETWEEN 1 AND 60),
  includes_soap         INTEGER NOT NULL DEFAULT 0 CHECK (includes_soap IN (0,1)),
  weight_g              INTEGER NOT NULL CHECK (weight_g BETWEEN 10 AND 200000),
  charged_weight_g      INTEGER NOT NULL CHECK (charged_weight_g >= 7000),
  rate_centavos_per_kg  INTEGER NOT NULL CHECK (rate_centavos_per_kg > 0),
  base_centavos         INTEGER NOT NULL CHECK (base_centavos >= 0),
  total_centavos        INTEGER NOT NULL CHECK (total_centavos >= 0),
  paid_centavos         INTEGER NOT NULL DEFAULT 0 CHECK (paid_centavos >= 0),
  status                TEXT    NOT NULL DEFAULT 'received'
                        CHECK (status IN ('received','washing','ready','claimed')),
  note                  TEXT    NULL CHECK (note IS NULL OR length(note) <= 300),
  created_by            INTEGER NOT NULL
                        CONSTRAINT fk_orders_created_by REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  created_at            TEXT    NOT NULL,
  updated_at            TEXT    NOT NULL,
  claimed_at            TEXT    NULL,
  CONSTRAINT uq_orders_client_request UNIQUE (client_request_id),
  CONSTRAINT ck_orders_paid_le_total CHECK (paid_centavos <= total_centavos),
  CONSTRAINT ck_orders_claimed_at CHECK (
    (status = 'claimed' AND claimed_at IS NOT NULL) OR
    (status <> 'claimed' AND claimed_at IS NULL)
  )
);
CREATE INDEX idx_orders_created_at ON orders(created_at DESC);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_customer_name ON orders(customer_name COLLATE NOCASE);
CREATE INDEX idx_orders_unpaid ON orders(created_at) WHERE paid_centavos < total_centavos;

CREATE TABLE order_adjustments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id        INTEGER NOT NULL
                  CONSTRAINT fk_adjustments_order_id REFERENCES orders(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  amount_centavos INTEGER NOT NULL CHECK (amount_centavos <> 0),
  reason          TEXT    NOT NULL CHECK (length(reason) BETWEEN 1 AND 200),
  created_by      INTEGER NOT NULL
                  CONSTRAINT fk_adjustments_created_by REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  created_at      TEXT    NOT NULL
);
CREATE INDEX idx_adjustments_order_id ON order_adjustments(order_id);

CREATE TABLE payments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id          INTEGER NOT NULL
                    CONSTRAINT fk_payments_order_id REFERENCES orders(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  amount_centavos   INTEGER NOT NULL CHECK (amount_centavos > 0),
  method            TEXT    NOT NULL CHECK (method IN ('cash','gcash')),
  paid_at           TEXT    NOT NULL,
  recorded_by       INTEGER NOT NULL
                    CONSTRAINT fk_payments_recorded_by REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  client_request_id TEXT    NULL,
  created_at        TEXT    NOT NULL,
  CONSTRAINT uq_payments_client_request UNIQUE (client_request_id)
);
CREATE INDEX idx_payments_order_id ON payments(order_id);
CREATE INDEX idx_payments_paid_at ON payments(paid_at);
