import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { Db } from './client.js';
import * as schema from './schema.js';

export type Orm = BetterSQLite3Database<typeof schema>;
export const createOrm = (db: Db): Orm => drizzle({ client: db, schema });
