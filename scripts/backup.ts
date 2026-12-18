// `npm run backup`: nightly job (02:00 Manila via Task Scheduler, Phase 9). Runs in its own
// process, so a failure never touches the API. Exit code 1 on failure for the scheduler.
import { dirname, join } from 'node:path';
import { loadConfig } from '../src/server/config.js';
import { openDb } from '../src/server/db/client.js';
import { createLogger } from '../src/server/logger.js';
import { r2Store, runBackup } from '../src/server/services/backup.js';

const cfg = loadConfig();
const log = createLogger(cfg.LOG_DIR);
const { BACKUP_R2_ENDPOINT: endpoint, BACKUP_R2_BUCKET: bucket } = cfg;
const { BACKUP_R2_KEY_ID: keyId, BACKUP_R2_SECRET: secret } = cfg;
const r2 =
  endpoint && bucket && keyId && secret ? r2Store({ endpoint, bucket, keyId, secret }) : null;

const db = openDb(cfg.DATABASE_PATH);
const result = await runBackup({
  db,
  dir: join(dirname(cfg.DATABASE_PATH), 'backups'),
  r2,
  retentionDays: cfg.BACKUP_RETENTION_DAYS,
  log,
});
db.close();
process.exitCode = result.ok ? 0 : 1;
