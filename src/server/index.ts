import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db/client.js';
import { createLogger } from './logger.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const log = createLogger(config.LOG_DIR);
// shortcut: version read from cwd package.json; the service must start in the project folder.
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const db = openDb(config.DATABASE_PATH);
const app = createApp({
  db,
  log,
  version,
  cookieSecure: config.COOKIE_SECURE,
  trustProxy: config.TRUST_PROXY,
});

if (config.NODE_ENV === 'production') {
  const spaIndex = serveStatic({ path: 'dist/web/index.html' });
  app.use('/*', serveStatic({ root: 'dist/web' }));
  // SPA fallback: unknown non-API paths load the React app; /api keeps its JSON 404.
  app.get('*', (c, next) => (c.req.path.startsWith('/api/') ? next() : spaIndex(c, next)));
}

const server = serve({ fetch: app.fetch, port: config.PORT }, () =>
  log('info', 'server.start', { port: config.PORT, env: config.NODE_ENV, version }),
);
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    log('error', 'server.port_in_use', { port: config.PORT });
    console.error(`Port ${config.PORT} is already in use. Stop the other process or change PORT.`);
  } else {
    log('error', 'server.error', { message: err.message });
  }
  process.exit(1);
});
