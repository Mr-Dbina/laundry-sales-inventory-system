import Database from 'better-sqlite3';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type Db } from '../src/server/db/client';
import { migrateUp } from '../src/server/db/migrate';
import { backupDue, r2Store, runBackup, type R2Store } from '../src/server/services/backup';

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
       price_centavos_per_load, base_centavos, total_centavos, created_by, created_at, updated_at)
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

  it('TEST-24: restore drill opens the snapshot as the live DB and reads the latest order', async () => {
    const result = await run(fakeR2().store);
    if (!result.ok) throw new Error(result.error);
    const restored = join(dir, 'restore', 'laundry.db');
    mkdirSync(join(dir, 'restore'));
    copyFileSync(result.file, restored);

    const live = openDb(restored);
    try {
      expect(live.pragma('integrity_check', { simple: true })).toBe('ok');
      expect(migrateUp(live)).toHaveLength(0); // schema already current
      expect(
        live.prepare(`SELECT customer_name AS n FROM orders ORDER BY id DESC LIMIT 1`).get(),
      ).toEqual({ n: 'Latest Customer' });
    } finally {
      live.close();
    }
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

describe('r2Store (mocked fetch, no network)', () => {
  const cfg = {
    endpoint: 'https://acct.r2.example/',
    bucket: 'lt',
    keyId: 'KEYID',
    secret: 'TOPSECRET',
  };
  afterEach(() => vi.unstubAllGlobals());

  it('signs PUT, LIST, DELETE against endpoint/bucket and parses listed keys', async () => {
    const seen: { method: string; url: string; auth: string | null }[] = [];
    vi.stubGlobal('fetch', async (req: Request) => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.get('authorization') });
      const xml =
        '<R><Contents><Key>daily/a.db</Key></Contents><Contents><Key>daily/b.db</Key></Contents></R>';
      return new Response(req.method === 'GET' ? xml : null, { status: 200 });
    });
    const s = r2Store(cfg);
    await s.put('daily/x.db', new Uint8Array([1]));
    expect(await s.list('daily/')).toEqual(['daily/a.db', 'daily/b.db']);
    await s.delete('daily/a.db');

    expect(seen.map((r) => `${r.method} ${r.url}`)).toEqual([
      'PUT https://acct.r2.example/lt/daily/x.db',
      'GET https://acct.r2.example/lt?list-type=2&prefix=daily%2F',
      'DELETE https://acct.r2.example/lt/daily/a.db',
    ]);
    for (const r of seen) expect(r.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=KEYID\//);
  });

  it('errors carry only the HTTP status, never credentials', async () => {
    vi.stubGlobal('fetch', async () => new Response('denied', { status: 403 }));
    const err = await r2Store(cfg)
      .put('k', new Uint8Array([1]))
      .catch((e: Error) => e);
    expect((err as Error).message).toBe('R2 PUT failed with HTTP 403');
    expect((err as Error).message).not.toMatch(/TOPSECRET|KEYID/);
  });
});

describe('backupDue: once per shop day, from 02:00 Manila', () => {
  const due = (last: string | null, now: string) => backupDue(last, Date.parse(now));
  it('is due when none ever succeeded', () => {
    expect(due(null, '2026-12-17T10:00:00Z')).toBe(true);
  });
  it('waits until 02:00 Manila (18:00 UTC), then is due', () => {
    expect(due('2026-12-16T18:00:00Z', '2026-12-17T17:59:59Z')).toBe(false);
    expect(due('2026-12-16T18:00:00Z', '2026-12-17T18:00:00Z')).toBe(true);
  });
  it('is not due again the same day after a late catch-up', () => {
    expect(due('2026-12-18T03:00:00Z', '2026-12-18T17:00:00Z')).toBe(false);
  });
});
