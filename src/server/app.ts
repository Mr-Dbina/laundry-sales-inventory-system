import { Hono } from 'hono';
import type { Db } from './db/client.js';
import { AppError } from './errors.js';
import type { Logger } from './logger.js';
import { requestLog } from './middleware/request-log.js';
import { healthRoutes } from './routes/health.js';

export function createApp({ db, log, version }: { db: Db; log: Logger; version: string }) {
  const app = new Hono();
  app.use('/api/*', requestLog(log));
  app.route('/api/v1', healthRoutes(db, version));

  app.notFound((c) =>
    c.json(
      {
        success: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Not found.', details: [] },
      },
      404,
    ),
  );
  app.onError((err, c) => {
    if (err instanceof AppError) {
      const error = { code: err.code, message: err.message, details: err.details };
      return c.json({ success: false, data: null, error }, err.status);
    }
    log('error', 'unhandled', { path: c.req.path, message: err.message, stack: err.stack });
    const error = {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
      details: [],
    };
    return c.json({ success: false, data: null, error }, 500);
  });
  return app;
}
