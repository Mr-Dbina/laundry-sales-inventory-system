import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app';
import { openDb } from '../src/server/db/client';

const dir = mkdtempSync(join(tmpdir(), 'lt-'));
const db = openDb(join(dir, 'test.db'));
const app = createApp({ db, log: () => {}, version: '0.0.0-test' });

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('GET /api/v1/health', () => {
  it('returns 200 with db ok', async () => {
    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { status: 'ok', db: 'ok', version: '0.0.0-test' },
      error: null,
    });
  });

  it('uses WAL and foreign keys', () => {
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('returns the standard 404 shape for unknown API routes', async () => {
    const res = await app.request('/api/v1/nope');
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('NOT_FOUND');
  });

  it('returns 503 when the database is closed', async () => {
    const d2 = openDb(':memory:');
    const app2 = createApp({ db: d2, log: () => {}, version: 'x' });
    d2.close();
    expect((await app2.request('/api/v1/health')).status).toBe(503);
  });
});
