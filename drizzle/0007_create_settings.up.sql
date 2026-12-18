CREATE TABLE settings (
  key        TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 60),
  value      TEXT NOT NULL CHECK (length(value) <= 500),
  updated_at TEXT NOT NULL
);
