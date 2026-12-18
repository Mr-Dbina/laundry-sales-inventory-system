import Database from 'better-sqlite3';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../src/server/db/client';
import { migrateUp } from '../src/server/db/migrate';
import { runBackup, type R2Store } from '../src/server/services/backup';

let dir: string;
let db: Db;
const NOW = Date.parse('2026-12-17T18:00:00.000Z'); // 02:00 Manila, Dec 18

/** In-memory R2 double: no network. `failPuts` makes the next N puts throw. */
function fakeR2(initial: string[] = [], failPuts = 0) {
  const objects = new Map<string, Uint8Array>(initial.map((k) => [k, new Uint8Array([1])]));
  const calls = { put: 0 };
  const store: R2Store = {
    put: async (key, body) => {
      calls.put++;
      if (failPuts-- > 0) throw new Error('R2 PUT failed with HTTP 503');
      objects.set(key, body);
    },
    list: async (prefix) => [...objects.keys()].filter((k) => k.startsWith(prefix)),
    delete: async (key) => void objects.delete(key),
  };
  return { store, objects, calls };
}

const settings = () =>
  Object.fromEntries(
    (
      db.prepare(`SELECT key, value FROM settings WHERE key LIKE 'backup.%'`).all() as {
        key: string;
        value: string;
      }[]
    ).map((r) => [r.key, r.value]),
  );

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lt-backup-'));
  db = openDb(join(dir, 'laundry.db'));
  migrateUp(db);
  db.prepare(
    `INSERT INTO users (username, display_name, password_hash, role, created_at, updated_at)
     VALUES ('admin', 'Owner', 'x', 'owner', 'x', 'x')`,
  ).run();
  // Lives only in the WAL until checkpoint: a plain file copy of laundry.db would miss it.
  db.prepare(
    `INSERT INTO orders (customer_name, service_id, service_name, weight_g, charged_weight_g,
       rate_centavos_per_kg, base_centavos, total_centavos, created_by, created_at, updated_at)
     VALUES ('Latest Customer', 1, 'Wash', 7000, 7000, 12000, 84000, 84000, 1, 'x', 'x')`,
  ).run();
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const run = (r2: R2Store | null) =>
  runBackup({ db, dir: join(dir, 'backups'), r2, retentionDays: 30, log: () => {}, now: NOW });

describe('runBackup (US-19)', () => {
  it('TEST-23: produces an openable, intact snapshot, uploads it, prunes > 30 days', async () => {
    const r2 = fakeR2([
      'daily/laundry-2026-11-17.db',
      'daily/laundry-2026-11-18.db',
      'weekly/laundry-2026-01-04.db',
    ]);
    mkdirSync(join(dir, 'backups'));
    writeFileSync(join(dir, 'backups', 'laundry-2026-11-01.db'), 'old');

    const result = await run(r2.store);
    expect(result).toMatchObject({
      ok: true,
      key: 'daily/laundry-2026-12-18.db',
      pruned: ['daily/laundry-2026-11-17.db'],
    });
    if (!result.ok) return;

    const snap = new Database(result.file, { readonly: true, fileMustExist: true });
    expect(snap.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(
      snap.prepare(`SELECT customer_name AS n FROM orders ORDER BY id DESC LIMIT 1`).get(),
    ).toEqual({
      n: 'Latest Customer',
    });
    snap.close();

    expect(Buffer.from(r2.objects.get(result.key)!).equals(readFileSync(result.file))).toBe(true);
    expect([...r2.objects.keys()].sort()).toEqual([
      'daily/laundry-2026-11-18.db',
      'daily/laundry-2026-12-18.db',
      'weekly/laundry-2026-01-04.db',
    ]);
    expect(existsSync(join(dir, 'backups', 'laundry-2026-11-01.db'))).toBe(false);
    expect(existsSync(`${result.file}-wal`)).toBe(false);
    expect(settings()).toEqual({
      'backup.last_success_at': '2026-12-17T18:00:00.000Z',
      'backup.last_size_bytes': String(result.sizeBytes),
      'backup.last_status': 'ok',
      'backup.last_error': '',
    });
  });

  it('retries a failed upload once', async () => {
    const r2 = fakeR2([], 1);
    expect((await run(r2.store)).ok).toBe(true);
    expect(r2.calls.put).toBe(2);
  });

  it('records failure without throwing when R2 keeps failing', async () => {
    const r2 = fakeR2([], 5);
    const result = await run(r2.store);
    expect(result).toEqual({ ok: false, error: 'R2 PUT failed with HTTP 503' });
    expect(r2.calls.put).toBe(2);
    expect(settings()).toMatchObject({
      'backup.last_status': 'failed',
      'backup.last_error': 'R2 PUT failed with HTTP 503',
    });
    expect(settings()['backup.last_success_at']).toBeUndefined();
    // The database stays usable.
    expect(db.prepare('SELECT count(*) AS n FROM orders').get()).toEqual({ n: 1 });
  });

  it('records failure when R2 credentials are missing but keeps the local snapshot', async () => {
    const result = await run(null);
    expect(result.ok).toBe(false);
    expect(settings()['backup.last_status']).toBe('failed');
    expect(settings()['backup.last_error']).toMatch(/R2 credentials missing/);
    expect(existsSync(join(dir, 'backups', 'laundry-2026-12-18.db'))).toBe(true);
  });
});
