// npm run db:migrate            -> apply all pending migrations
// npm run db:rollback           -> revert the last migration
// npm run db:rollback -- --all  -> revert every migration
import { loadConfig } from '../src/server/config.js';
import { openDb } from '../src/server/db/client.js';
import { migrateDown, migrateUp } from '../src/server/db/migrate.js';

const { DATABASE_PATH } = loadConfig();
const db = openDb(DATABASE_PATH);
const down = process.argv.includes('down');
const ids = down ? migrateDown(db, process.argv.includes('--all') ? Infinity : 1) : migrateUp(db);
console.log(ids.length ? `${down ? 'Reverted' : 'Applied'}: ${ids.join(', ')}` : 'Nothing to do.');
db.close();
