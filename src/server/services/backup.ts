// US-19 / FR-23 / TRD 5.6: consistent snapshot via the SQLite online backup API (never a file
// copy while WAL is active), integrity check, R2 upload, retention, status in settings.
import { AwsClient } from 'aws4fetch';
import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Config } from '../config.js';
import type { Db } from '../db/client.js';
import { createOrm } from '../db/orm.js';
import { addDays, manilaToday } from '../lib/periods.js';
import type { Logger } from '../logger.js';
import { writeSettings } from './settings.js';

export type R2Store = {
  put(key: string, body: Uint8Array<ArrayBuffer>): Promise<void>;
  list(prefix: string): Promise<string[]>;
  delete(key: string): Promise<void>;
};

export type R2Config = { endpoint: string; bucket: string; keyId: string; secret: string };

/** S3-compatible R2 client. Errors carry only the HTTP status, never credentials. */
export function r2Store(cfg: R2Config): R2Store {
  const aws = new AwsClient({
    accessKeyId: cfg.keyId,
    secretAccessKey: cfg.secret,
    service: 's3',
    region: 'auto',
  });
  const base = `${cfg.endpoint.replace(/\/+$/, '')}/${cfg.bucket}`;
  const call = async (method: string, path: string, body?: Uint8Array<ArrayBuffer>) => {
    const res = await aws.fetch(`${base}${path}`, { method, body });
    if (!res.ok) throw new Error(`R2 ${method} failed with HTTP ${res.status}`);
    return res;
  };
  return {
    put: async (key, body) => void (await call('PUT', `/${key}`, body)),
    // shortcut: reads one page (max 1000 keys); fine for 30 dailies, paginate if keys grow.
    list: async (prefix) => {
      const xml = await (
        await call('GET', `?list-type=2&prefix=${encodeURIComponent(prefix)}`)
      ).text();
      return [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]!);
    },
    delete: async (key) => void (await call('DELETE', `/${key}`)),
  };
}

const retryOnce = async <T>(fn: () => Promise<T>) => {
  try {
    return await fn();
  } catch {
    return fn(); // TRD 3.5: R2 failure is retried once
  }
};

/** True once per shop day, from 02:00 Manila, until a backup succeeds. */
export function backupDue(lastSuccessAt: string | null, now = Date.now()) {
  const day = (t: number) => manilaToday(t - 2 * 3_600_000);
  return !lastSuccessAt || day(Date.parse(lastSuccessAt)) < day(now);
}

const dateOf = (name: string) => /laundry-(\d{4}-\d{2}-\d{2})\.db$/.exec(name)?.[1];

export type BackupResult =
  | { ok: true; key: string; file: string; sizeBytes: number; pruned: string[] }
  | { ok: false; error: string };

/** Never throws: failures are logged and written to settings (FAIL-13). */
export async function runBackup(opts: {
  db: Db;
  dir: string;
  r2: R2Store | null;
  retentionDays: number;
  log: Logger;
  now?: number;
}): Promise<BackupResult> {
  const { db, dir, r2, retentionDays, log } = opts;
  const orm = createOrm(db);
  const today = manilaToday(opts.now);
  const cutoff = addDays(today, -retentionDays);
  const name = `laundry-${today}.db`;
  const file = join(dir, name);
  const key = `daily/${name}`;
  try {
    mkdirSync(dir, { recursive: true });
    rmSync(file, { force: true });
    await db.backup(file);

    const snap = new Database(file, { fileMustExist: true });
    let integrity: unknown;
    try {
      snap.pragma('journal_mode = DELETE'); // standalone file: no -wal/-shm sidecars
      integrity = snap.pragma('integrity_check', { simple: true });
    } finally {
      snap.close();
    }
    if (integrity !== 'ok')
      throw new Error(`Snapshot integrity check failed: ${String(integrity)}`);
    const sizeBytes = statSync(file).size;

    if (!r2) throw new Error('R2 credentials missing; snapshot kept locally only.');
    const body = new Uint8Array(readFileSync(file));
    await retryOnce(() => r2.put(key, body));

    const pruned: string[] = [];
    for (const k of await retryOnce(() => r2.list('daily/'))) {
      const d = dateOf(k);
      if (d && d < cutoff) {
        await retryOnce(() => r2.delete(k));
        pruned.push(k);
      }
    }
    for (const f of readdirSync(dir)) {
      const d = dateOf(f);
      if (d && d < cutoff) rmSync(join(dir, f), { force: true });
    }

    writeSettings(orm, {
      'backup.last_success_at': new Date(opts.now ?? Date.now()).toISOString(),
      'backup.last_size_bytes': String(sizeBytes),
      'backup.last_status': 'ok',
      'backup.last_error': '',
    });
    log('info', 'backup.success', { key, sizeBytes, pruned: pruned.length });
    return { ok: true, key, file, sizeBytes, pruned };
  } catch (err) {
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    log('error', 'backup.failed', { error });
    try {
      writeSettings(orm, { 'backup.last_status': 'failed', 'backup.last_error': error });
    } catch (e) {
      log('error', 'backup.status_write_failed', { error: (e as Error).message });
    }
    return { ok: false, error };
  }
}

/** runBackup with the folder, R2 bucket and retention from the environment. */
export function runConfiguredBackup(cfg: Config, db: Db, log: Logger) {
  const { BACKUP_R2_ENDPOINT: endpoint, BACKUP_R2_BUCKET: bucket } = cfg;
  const { BACKUP_R2_KEY_ID: keyId, BACKUP_R2_SECRET: secret } = cfg;
  return runBackup({
    db,
    dir: join(dirname(cfg.DATABASE_PATH), 'backups'),
    r2: endpoint && bucket && keyId && secret ? r2Store({ endpoint, bucket, keyId, secret }) : null,
    retentionDays: cfg.BACKUP_RETENTION_DAYS,
    log,
  });
}
