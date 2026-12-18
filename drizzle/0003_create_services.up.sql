CREATE TABLE services (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  name                 TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  rate_centavos_per_kg INTEGER NOT NULL CHECK (rate_centavos_per_kg > 0),
  includes_soap        INTEGER NOT NULL DEFAULT 0 CHECK (includes_soap IN (0,1)),
  is_active            INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order           INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
);
CREATE UNIQUE INDEX uq_services_name ON services(lower(name));
