import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Db } from './db/client.js';
import { createOrm } from './db/orm.js';
import { AppError } from './errors.js';
import type { Logger } from './logger.js';
import { loadSession } from './middleware/auth.js';
import { createLoginLimiter, type LoginLimiter } from './middleware/login-limit.js';
import { requestLog } from './middleware/request-log.js';
import {
  createWriteLimiter,
  originCheck,
  securityHeaders,
  writeLimit,
  type WriteLimiter,
} from './middleware/security.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { contractRoutes } from './routes/contracts.js';
import { healthRoutes } from './routes/health.js';
import { orderRoutes } from './routes/orders.js';
import { reportRoutes } from './routes/reports.js';
import { settingsRoutes } from './routes/settings.js';
import type { AppEnv } from './types.js';

const MAX_BODY_BYTES = 64 * 1024; // largest real body (50 consumables) is ~3 KB

export type AppDeps = {
  db: Db;
  log: Logger;
  version: string;
  cookieSecure?: boolean;
  trustProxy?: boolean;
  limiter?: LoginLimiter;
  writeLimiter?: WriteLimiter;
};

export function createApp({
  db,
  log,
  version,
  cookieSecure = false,
  trustProxy = false,
  limiter,
  writeLimiter,
}: AppDeps) {
  const orm = createOrm(db);
  const app = new Hono<AppEnv>();
  app.use('*', securityHeaders);
  app.use('/api/*', requestLog(log));
  app.use('/api/*', originCheck);
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new AppError('PAYLOAD_TOO_LARGE', 413, 'Request is too large.');
      },
    }),
  );
  app.use('/api/*', loadSession(orm));
  app.use('/api/*', writeLimit(writeLimiter ?? createWriteLimiter()));
  app.route('/api/v1', healthRoutes(db, version));
  app.route(
    '/api/v1',
    authRoutes({
      orm,
      log,
      limiter: limiter ?? createLoginLimiter(),
      cookieSecure,
      trustProxy,
    }),
  );
  app.route('/api/v1', orderRoutes(orm));
  app.route('/api/v1', catalogRoutes(orm));
  app.route('/api/v1', contractRoutes(orm));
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
