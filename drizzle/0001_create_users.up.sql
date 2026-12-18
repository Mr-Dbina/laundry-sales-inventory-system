CREATE TABLE users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  username         TEXT    NOT NULL CHECK (length(username) BETWEEN 3 AND 40),
  display_name     TEXT    NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  password_hash    TEXT    NOT NULL,
  role             TEXT    NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','staff')),
  permissions_json TEXT    NOT NULL DEFAULT '{}',
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  last_login_at    TEXT    NULL,
  created_at       TEXT    NOT NULL,
  updated_at       TEXT    NOT NULL,
  CONSTRAINT ck_users_permissions_json CHECK (json_valid(permissions_json))
);
CREATE UNIQUE INDEX uq_users_username ON users(lower(username));
