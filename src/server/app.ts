import { Hono } from 'hono';
import type { Db } from './db/client.js';
import { createOrm } from './db/orm.js';
import { AppError } from './errors.js';
import type { Logger } from './logger.js';
import { loadSession } from './middleware/auth.js';
import { createLoginLimiter, type LoginLimiter } from './middleware/login-limit.js';
import { requestLog } from './middleware/request-log.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { healthRoutes } from './routes/health.js';
import { orderRoutes } from './routes/orders.js';
import { reportRoutes } from './routes/reports.js';
import { settingsRoutes } from './routes/settings.js';
import { userRoutes } from './routes/users.js';
import type { AppEnv } from './types.js';

export type AppDeps = {
  db: Db;
  log: Logger;
  version: string;
  cookieSecure?: boolean;
  limiter?: LoginLimiter;
};

export function createApp({ db, log, version, cookieSecure = false, limiter }: AppDeps) {
  const orm = createOrm(db);
  const app = new Hono<AppEnv>();
  app.use('/api/*', requestLog(log));
  app.use('/api/*', loadSession(orm));
  app.route('/api/v1', healthRoutes(db, version));
  app.route(
    '/api/v1',
    authRoutes({ orm, log, limiter: limiter ?? createLoginLimiter(), cookieSecure }),
  );
  app.route('/api/v1', userRoutes(orm));
  app.route('/api/v1', orderRoutes(orm));
  app.route('/api/v1', catalogRoutes(orm));
  app.route('/api/v1', reportRoutes(orm));
  app.route('/api/v1', settingsRoutes(orm));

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
