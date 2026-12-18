import { createMiddleware } from 'hono/factory';
import { secureHeaders } from 'hono/secure-headers';
import { AppError } from '../errors.js';
import type { AppEnv } from '../types.js';

// SHA-256 of the inline theme script in src/web/index.html (tests/security.test.ts keeps it in sync).
export const THEME_SCRIPT_HASH = "'sha256-ZeHyMH8cOeQrUrocruMF0v2THJ0YMZ1x404ExMrlBlw='";

/** SEC-6: CSP default-src 'self' plus Hono's standard security headers. No CORS headers: same origin only. */
export const securityHeaders = secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", THEME_SCRIPT_HASH],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
  },
});

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const isWrite = (method: string) => !SAFE_METHODS.has(method);

/**
 * SEC-7: reject state-changing requests whose Origin is not this host. A missing Origin is allowed
 * (curl, scripts); browsers always send it on cross-site writes. Host-only compare, so http behind
 * the HTTPS tunnel and the Vite dev proxy (Host kept) still match.
 */
export const originCheck = createMiddleware<AppEnv>(async (c, next) => {
  const origin = c.req.header('origin');
  if (origin !== undefined && isWrite(c.req.method)) {
    let host: string | null = null;
    try {
      host = new URL(origin).host;
    } catch {
      // "null" or garbage: treated as foreign.
    }
    if (!host || host !== c.req.header('host'))
      throw new AppError('FORBIDDEN_ORIGIN', 403, 'Request blocked: unknown origin.');
  }
  await next();
});

const WRITE_WINDOW_MS = 60_000;
const MAX_WRITES = 60; // TRD 3.2: writes 60 per minute per user

// shortcut: in-memory per process, like the login limiter. Fine for one PC, one process.
export function createWriteLimiter(now: () => number = Date.now) {
  const hits = new Map<number, number[]>();
  /** Records a write; returns seconds to wait if over the limit, else 0. */
  return (userId: number): number => {
    const t = now();
    const recent = (hits.get(userId) ?? []).filter((h) => t - h < WRITE_WINDOW_MS);
    if (recent.length >= MAX_WRITES) {
      hits.set(userId, recent);
      return Math.max(1, Math.ceil((recent[0]! + WRITE_WINDOW_MS - t) / 1000));
    }
    recent.push(t);
    hits.set(userId, recent);
    return 0;
  };
}

export type WriteLimiter = ReturnType<typeof createWriteLimiter>;

/** Runs after loadSession; anonymous writes (login) have their own limiter. */
export const writeLimit = (limiter: WriteLimiter) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (user && isWrite(c.req.method)) {
      const wait = limiter(user.id);
      if (wait > 0) {
        c.header('Retry-After', String(wait));
        throw new AppError('RATE_LIMITED', 429, `Too many changes. Try again in ${wait} seconds.`, [
          { retryAfterSeconds: wait },
        ]);
      }
    }
    await next();
  });
