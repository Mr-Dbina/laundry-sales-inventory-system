import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { PermissionKey } from '../../shared/permissions.js';
import type { Orm } from '../db/orm.js';
import { AppError } from '../errors.js';
import { resolveSession, SESSION_COOKIE } from '../services/sessions.js';
import type { AppEnv } from '../types.js';

/** Loads the session user (or null) for every API request. */
export const loadSession = (orm: Orm) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    const found = token ? resolveSession(orm, token) : null;
    c.set('user', found?.user ?? null);
    c.set('sessionId', found?.sessionId ?? null);
    await next();
  });

export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('user')) throw new AppError('UNAUTHORIZED', 401, 'Please sign in.');
  await next();
});

export const requireOwner = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get('user');
  if (!user) throw new AppError('UNAUTHORIZED', 401, 'Please sign in.');
  if (user.role !== 'owner')
    throw new AppError('FORBIDDEN', 403, "You don't have access to this page.");
  await next();
});

/** SEC-3: owner implicitly has every permission; staff need the key set. */
export const requirePermission = (key: PermissionKey) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user) throw new AppError('UNAUTHORIZED', 401, 'Please sign in.');
    if (!user.permissions[key])
      throw new AppError('FORBIDDEN', 403, "You don't have access to this page.");
    await next();
  });
