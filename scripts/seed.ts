// Re-inserts the shop's services and add-ons (migration 0011) and the default 1:10 soap
// mapping (seed-consumables.sql). Safe to run repeatedly.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { openDb } from '../src/server/db/client.js';
import { MIGRATIONS_DIR, migrateUp } from '../src/server/db/migrate.js';

const db = openDb(loadConfig().DATABASE_PATH);
migrateUp(db);
db.exec(readFileSync(join(MIGRATIONS_DIR, '0011_seed_shop_prices.up.sql'), 'utf8'));
db.exec(readFileSync('scripts/seed-consumables.sql', 'utf8'));
const count = (t: string) =>
  (db.prepare(`SELECT count(*) AS n FROM ${t} WHERE is_active = 1`).get() as { n: number }).n;
console.log(
  `Seed done. Active services: ${count('services')}. Active add-ons: ${count('addons')}.`,
);
db.close();
