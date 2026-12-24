import { inflateSync } from 'node:zlib';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server/app';
import type { Logger } from '../src/server/logger';
import { openDb } from '../src/server/db/client';
import { migrateUp } from '../src/server/db/migrate';
import { createLoginLimiter } from '../src/server/middleware/login-limit';
import { createWriteLimiter } from '../src/server/middleware/security';
import { hashPassword } from '../src/server/services/password';
import { DEFAULT_STAFF_PERMISSIONS, type Permissions } from '../src/shared/permissions';

export const OWNER_PASSWORD = '12345678';
export const STAFF_PASSWORD = 'staff-pass-1';

/** Temp DB with migrations, one owner (admin) and one staff (maria). */
export async function setupApp(
  opts: { now?: () => number; log?: Logger; trustProxy?: boolean } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'lt-app-'));
  const db = openDb(join(dir, 'app.db'));
  migrateUp(db);
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO users (username, display_name, password_hash, role, permissions_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  insert.run('admin', 'Owner', await hashPassword(OWNER_PASSWORD), 'owner', '{}', now, now);
  insert.run(
    'maria',
    'Maria',
    await hashPassword(STAFF_PASSWORD),
    'staff',
    JSON.stringify(DEFAULT_STAFF_PERMISSIONS),
    now,
    now,
  );
  const app = createApp({
    db,
    log: opts.log ?? (() => {}),
    version: 'test',
    trustProxy: opts.trustProxy,
    limiter: createLoginLimiter(opts.now),
    writeLimiter: createWriteLimiter(opts.now),
  });

  const request = (method: string, path: string, body?: unknown, cookie?: string) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  /** Logs in and returns the `lt_session=...` cookie pair. */
  const login = async (username: string, password: string) => {
    const res = await request('POST', '/auth/login', { username, password });
    if (res.status !== 200) throw new Error(`login ${username} failed: ${res.status}`);
    return res.headers.get('set-cookie')!.split(';')[0]!;
  };

  /** Changes maria's permissions directly in the DB (there is no staff management API). */
  const setPermissions = (changes: Partial<Permissions>) =>
    db
      .prepare(`UPDATE users SET permissions_json = json_patch(permissions_json, ?) WHERE id = 2`)
      .run(JSON.stringify(changes));

  const cleanup = () => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { app, db, request, login, setPermissions, cleanup };
}

/** Text of a pdfkit PDF, one drawn line per line (pdfkit writes WinAnsi text as hex strings). */
export async function pdfText(res: Response): Promise<string> {
  const raw = Buffer.from(await res.arrayBuffer());
  if (!raw.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('not a PDF');
  let text = '';
  for (const m of raw.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const page = inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1');
    for (const [, tj] of page.matchAll(/\[([^\]]*)\] TJ/g))
      text +=
        [...tj!.matchAll(/<([0-9a-f]*)>/g)]
          .map((h) => Buffer.from(h[1]!, 'hex').toString('latin1'))
          .join('') + '\n';
  }
  return text;
}
