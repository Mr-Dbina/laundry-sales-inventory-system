import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Orm } from '../db/orm.js';
import { users } from '../db/schema.js';
import { AppError } from '../errors.js';
import type { Logger } from '../logger.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { clientIp, type LoginLimiter } from '../middleware/login-limit.js';
import { parseBody } from '../middleware/validate.js';
import { hashPassword, verifyPassword } from '../services/password.js';
import {
  createSession,
  deleteSession,
  hashToken,
  purgeExpiredSessions,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  toSessionUser,
} from '../services/sessions.js';
import { changePassword, findByUsername } from '../services/users.js';
import type { AppEnv } from '../types.js';

const loginSchema = z.object({
  username: z.string().trim().min(1).max(40),
  password: z.string().min(1).max(200),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

// Verified against when the username is unknown, so both paths cost one Argon2 verify (SEC-11).
let dummyHash: Promise<string> | undefined;

export function authRoutes(deps: {
  orm: Orm;
  log: Logger;
  limiter: LoginLimiter;
  cookieSecure: boolean;
  trustProxy: boolean;
}) {
  const { orm, log, limiter, cookieSecure, trustProxy } = deps;
  const app = new Hono<AppEnv>();

  app.post('/auth/login', async (c) => {
    const ip = clientIp(c, trustProxy);
    const wait = limiter.retryAfter(ip);
    if (wait > 0) {
      c.header('Retry-After', String(wait));
      throw new AppError(
        'TOO_MANY_ATTEMPTS',
        429,
        `Too many attempts. Try again in ${wait} seconds.`,
        [{ retryAfterSeconds: wait }],
      );
    }
    const { username, password } = await parseBody(c, loginSchema);
    const row = findByUsername(orm, username);
    dummyHash ??= hashPassword('not-a-real-password');
    const ok = await verifyPassword(row?.passwordHash ?? (await dummyHash), password);
    if (!row || !ok) {
      limiter.fail(ip);
      log('warn', 'auth.login_failed', { ip });
      throw new AppError('INVALID_CREDENTIALS', 401, 'Username or password is incorrect.');
    }
    if (!row.isActive) {
      log('warn', 'auth.login_disabled', { userId: row.id });
      throw new AppError('ACCOUNT_DISABLED', 403, 'This account is deactivated.');
    }
    limiter.reset(ip);

    // Rotate: drop any session this browser already had, then issue a fresh one.
    const old = getCookie(c, SESSION_COOKIE);
    if (old) deleteSession(orm, hashToken(old));
    purgeExpiredSessions(orm);
    const { token } = createSession(orm, row.id);
    orm
      .update(users)
      .set({ lastLoginAt: new Date().toISOString() })
      .where(eq(users.id, row.id))
      .run();

    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: cookieSecure,
      path: '/',
      maxAge: SESSION_TTL_MS / 1000,
    });
    log('info', 'auth.login', { userId: row.id });
    return c.json({ success: true, data: { user: toSessionUser(row) }, error: null });
  });

  app.post('/auth/logout', requireAuth, (c) => {
    deleteSession(orm, c.get('sessionId')!);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.body(null, 204);
  });

  // Owner only: staff passwords are reset by the owner (API-7).
  app.post('/auth/change-password', requireOwner, async (c) => {
    const body = await parseBody(c, changePasswordSchema);
    await changePassword(orm, c.get('user')!.id, body, c.get('sessionId'));
    return c.body(null, 204);
  });

  app.get('/auth/me', requireAuth, (c) =>
    c.json({ success: true, data: { user: c.get('user') }, error: null }),
  );

  return app;
}
