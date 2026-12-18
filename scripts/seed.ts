// Re-inserts Doc 4 §10.1 reference data (12 services incl. self-service, default settings). Safe to run repeatedly.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { openDb } from '../src/server/db/client.js';
import { MIGRATIONS_DIR, migrateUp } from '../src/server/db/migrate.js';

const db = openDb(loadConfig().DATABASE_PATH);
migrateUp(db);
for (const f of ['0008_seed_services_settings.up.sql', '0009_seed_self_service.up.sql'])
  db.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
const { n } = db.prepare('SELECT count(*) AS n FROM services').get() as { n: number };
console.log(`Seed done. Services: ${n}.`);
db.close();
