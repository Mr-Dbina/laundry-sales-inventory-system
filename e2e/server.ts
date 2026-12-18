// E2E server: fresh temp DB (never data/laundry.db), owner + staff, built SPA from dist/web.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server/app';
import { openDb } from '../src/server/db/client';
import { migrateUp } from '../src/server/db/migrate';
import { hashPassword } from '../src/server/services/password';
import { DEFAULT_STAFF_PERMISSIONS } from '../src/shared/permissions';

const E2E_PORT = 3199;

// Fixed path wiped at start: on Windows Playwright hard-kills this process, so the signal
// cleanup below never runs; a per-run mkdtemp dir would leak every run. Port 3199 already
// limits this to one E2E server at a time.
const dir = join(tmpdir(), 'lt-e2e');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir);
const db = openDb(join(dir, 'e2e.db'));
migrateUp(db);
const now = new Date().toISOString();
const insert = db.prepare(
  `INSERT INTO users (username, display_name, password_hash, role, permissions_json, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`,
);
insert.run('admin', 'Owner', await hashPassword('owner-pass-1'), 'owner', '{}', now, now);
insert.run(
  'maria',
  'Maria',
  await hashPassword('staff-pass-1'),
  'staff',
  JSON.stringify(DEFAULT_STAFF_PERMISSIONS),
  now,
  now,
);

const app = createApp({ db, log: () => {}, version: 'e2e' });
const spaIndex = serveStatic({ path: 'dist/web/index.html' });
app.use('/*', serveStatic({ root: 'dist/web' }));
app.get('*', (c, next) => (c.req.path.startsWith('/api/') ? next() : spaIndex(c, next)));

const server = serve({ fetch: app.fetch, port: E2E_PORT, hostname: '127.0.0.1' });
const stop = () => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
