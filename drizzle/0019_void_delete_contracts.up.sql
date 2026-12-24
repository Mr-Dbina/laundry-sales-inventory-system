-- Owner, 2026-12-25: void (owner's own laundry: money goes to 0, stock stays deducted) and soft
-- delete for orders, plus fixed drop-off prices for contract customers.
-- A void sets total and paid to 0 on the order; payments and adjustments rows are kept as history.
ALTER TABLE orders ADD COLUMN voided_at TEXT NULL;
ALTER TABLE orders ADD COLUMN deleted_at TEXT NULL;

CREATE TABLE contracts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT    NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 80),
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL,
  deleted_at    TEXT    NULL
);
CREATE UNIQUE INDEX uq_contracts_active_name ON contracts(lower(customer_name)) WHERE deleted_at IS NULL;

CREATE TABLE contract_prices (
  contract_id    INTEGER NOT NULL
                 CONSTRAINT fk_contract_prices_contract_id REFERENCES contracts(id) ON DELETE CASCADE ON UPDATE CASCADE,
  service_id     INTEGER NOT NULL
                 CONSTRAINT fk_contract_prices_service_id REFERENCES services(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  price_centavos INTEGER NOT NULL CHECK (price_centavos > 0),
  PRIMARY KEY (contract_id, service_id)
);
