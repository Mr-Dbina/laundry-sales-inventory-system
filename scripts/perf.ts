// NFR-1 / TR-1 benchmark: seeds 15,000 orders into a temp DB, times core API calls through the
// full app stack (auth, middleware, JSON), prints p50/p95, deletes the DB. Never touches DATABASE_PATH.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server/app.js';
import { openDb } from '../src/server/db/client.js';
import { migrateUp } from '../src/server/db/migrate.js';
import { manilaToday } from '../src/server/lib/periods.js';
import { createLoginLimiter } from '../src/server/middleware/login-limit.js';
import { createWriteLimiter } from '../src/server/middleware/security.js';
import { hashPassword } from '../src/server/services/password.js';

const ORDERS = 15_000;
const RUNS = 50;
const STATUSES = ['received', 'washing', 'ready', 'claimed'] as const;
const NAMES = ['Maria Santos', 'Jose Reyes', 'Ana Cruz', 'Juan Dela Cruz', 'Liza Garcia'];

const dir = mkdtempSync(join(tmpdir(), 'lt-perf-'));
const db = openDb(join(dir, 'perf.db'));
let failed = false;
try {
  migrateUp(db);
  const iso = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (username, display_name, password_hash, role, permissions_json, created_at, updated_at)
     VALUES ('admin', 'Owner', ?, 'owner', '{}', ?, ?)`,
  ).run(await hashPassword('perf-pass-1'), iso, iso);

  // Deterministic spread over the past 365 days; mix of statuses and payment states.
  const order = db.prepare(
    `INSERT INTO orders (customer_name, service_id, service_name, weight_g, charged_weight_g,
       rate_centavos_per_kg, base_centavos, total_centavos, paid_centavos, status, created_by,
       created_at, updated_at, claimed_at)
     VALUES (?, 1, 'Wash, dry, fold + soap', ?, ?, 12000, ?, ?, ?, ?, 1, ?, ?, ?)`,
  );
  const payment = db.prepare(
    `INSERT INTO payments (order_id, amount_centavos, method, paid_at, recorded_by, created_at)
     VALUES (?, ?, ?, ?, 1, ?)`,
  );
  const t0 = Date.now();
  db.transaction(() => {
    for (let i = 0; i < ORDERS; i++) {
      const at = new Date(t0 - ((i * 2_102_400) % (365 * 86_400_000))).toISOString();
      const weight = 3000 + ((i * 137) % 9000);
      const charged = Math.max(weight, 7000);
      const total = Math.round((charged * 12000) / 1000);
      const paid = i % 10 === 0 ? 0 : i % 10 === 1 ? Math.floor(total / 2) : total;
      const id = Number(
        order.run(
          `${NAMES[i % NAMES.length]} ${i}`,
          weight,
          charged,
          total,
          total,
          paid,
          STATUSES[i % 4],
          at,
          at,
          i % 4 === 3 ? at : null,
        ).lastInsertRowid,
      );
      if (paid > 0) payment.run(id, paid, i % 3 ? 'cash' : 'gcash', at, at);
    }
  })();
  db.exec('ANALYZE');
  console.log(`Seeded ${ORDERS} orders in ${Date.now() - t0} ms`);

  const app = createApp({
    db,
    log: () => {},
    version: 'perf',
    limiter: createLoginLimiter(),
    writeLimiter: createWriteLimiter(),
  });
  const login = await app.request('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'perf-pass-1' }),
  });
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const today = manilaToday();
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;

  // [label, path, p95 budget ms]: dashboard < 1 s, everything else < 2 s (NFR-1).
  const cases: [string, string, number][] = [
    ['dashboard summary', '/analytics/summary', 1000],
    ['series week', '/analytics/series?period=week', 1000],
    ['series month', '/analytics/series?period=month', 1000],
    ['series year', '/analytics/series?period=year', 1000],
    ['orders list', '/orders', 2000],
    ['orders search', '/orders?q=Santos', 2000],
    ['orders unpaid', '/orders?paymentState=unpaid', 2000],
    ['sales by service 1y', `/reports/sales-by-service?from=${yearAgo}&to=${today}`, 2000],
    ['utang report', '/reports/utang', 2000],
  ];
  const pct = (sorted: number[], p: number) =>
    sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;

  console.log('endpoint             p50 ms   p95 ms   budget');
  for (const [label, path, budget] of cases) {
    const times: number[] = [];
    for (let r = 0; r < RUNS + 3; r++) {
      const s = performance.now();
      const res = await app.request(`/api/v1${path}`, { headers: { Cookie: cookie } });
      await res.arrayBuffer();
      if (res.status !== 200) throw new Error(`${path}: HTTP ${res.status}`);
      if (r >= 3) times.push(performance.now() - s); // first 3 are warm-up
    }
    times.sort((a, b) => a - b);
    const p95 = pct(times, 95);
    const pass = p95 < budget;
    failed ||= !pass;
    console.log(
      `${label.padEnd(20)} ${pct(times, 50).toFixed(1).padStart(6)}   ${p95.toFixed(1).padStart(6)}   <${budget} ${pass ? 'PASS' : 'FAIL'}`,
    );
  }
} finally {
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? 'NFR-1: FAIL' : 'NFR-1: PASS');
process.exit(failed ? 1 : 0);
