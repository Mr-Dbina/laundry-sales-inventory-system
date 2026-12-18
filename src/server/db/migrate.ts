import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './client.js';

// Hand-written up/down SQL (Doc 4 §9). drizzle-kit cannot generate down migrations.
export const MIGRATIONS_DIR = 'drizzle';

type Migration = { id: string; up: string; down: string };

export function listMigrations(dir = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.up.sql'))
    .sort()
    .map((f) => {
      const id = f.slice(0, -'.up.sql'.length);
      return {
        id,
        up: readFileSync(join(dir, f), 'utf8'),
        down: readFileSync(join(dir, `${id}.down.sql`), 'utf8'),
      };
    });
}

function journal(db: Db): Set<string> {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
  );
  const rows = db.prepare('SELECT id FROM schema_migrations').all() as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

/** Applies pending migrations in order, each in its own transaction. Returns applied ids. */
export function migrateUp(db: Db, dir = MIGRATIONS_DIR): string[] {
  const done = journal(db);
  const applied: string[] = [];
  for (const m of listMigrations(dir)) {
    if (done.has(m.id)) continue;
    db.transaction(() => {
      db.exec(m.up);
      db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(
        m.id,
        new Date().toISOString(),
      );
    })();
    applied.push(m.id);
  }
  return applied;
}

/** Reverts the last `steps` applied migrations (newest first). Returns reverted ids. */
export function migrateDown(db: Db, steps = 1, dir = MIGRATIONS_DIR): string[] {
  const done = journal(db);
  const toRevert = listMigrations(dir)
    .filter((m) => done.has(m.id))
    .reverse()
    .slice(0, steps);
  for (const m of toRevert) {
    db.transaction(() => {
      db.exec(m.down);
      db.prepare('DELETE FROM schema_migrations WHERE id = ?').run(m.id);
    })();
  }
  return toRevert.map((m) => m.id);
}
