// `npm run backup`: nightly job (02:00 Manila via Task Scheduler, Phase 9). Runs in its own
// process, so a failure never touches the API. Exit code 1 on failure for the scheduler.
import { loadConfig } from '../src/server/config.js';
import { openDb } from '../src/server/db/client.js';
import { createLogger } from '../src/server/logger.js';
import { runConfiguredBackup } from '../src/server/services/backup.js';

const cfg = loadConfig();
const log = createLogger(cfg.LOG_DIR);
const db = openDb(cfg.DATABASE_PATH);
const result = await runConfiguredBackup(cfg, db, log);
db.close();
process.exitCode = result.ok ? 0 : 1;
