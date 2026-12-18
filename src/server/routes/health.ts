import { Hono } from 'hono';
import type { Db } from '../db/client.js';

export function healthRoutes(db: Db, version: string) {
  return new Hono().get('/health', (c) => {
    try {
      db.prepare('SELECT 1').get();
      return c.json({ success: true, data: { status: 'ok', db: 'ok', version }, error: null });
    } catch {
      return c.json(
        {
          success: false,
          data: { status: 'error', db: 'error', version },
          error: { code: 'DB_UNAVAILABLE', message: 'Database is not reachable.', details: [] },
        },
        503,
      );
    }
  });
}
