import { createHash, randomBytes } from 'node:crypto';
import { and, eq, lt, ne } from 'drizzle-orm';
import { ALL_PERMISSIONS, PERMISSION_KEYS, type Permissions } from '../../shared/permissions.js';
import type { Orm } from '../db/orm.js';
import { sessions, users } from '../db/schema.js';
import type { SessionUser } from '../types.js';

export const SESSION_COOKIE = 'lt_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // SEC-2: 7 days
const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;

// SEC-2: the cookie carries a 256-bit token; only its SHA-256 is stored.
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function parsePermissions(json: string): Permissions {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(json) as Record<string, unknown>;
  } catch {
    // CHECK json_valid makes this unreachable; fall back to no permissions.
  }
  return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, raw[k] === true])) as Permissions;
}

export function toSessionUser(row: typeof users.$inferSelect): SessionUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    permissions: row.role === 'owner' ? ALL_PERMISSIONS : parsePermissions(row.permissionsJson),
  };
}

export function createSession(orm: Orm, userId: number) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  orm
    .insert(sessions)
    .values({
      id: hashToken(token),
      userId,
      expiresAt: expiresAt.toISOString(),
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
    })
    .run();
  return { token, expiresAt };
}

/** Returns the active user for a cookie token, or null if missing, expired, or deactivated. */
export function resolveSession(orm: Orm, token: string) {
  const id = hashToken(token);
  const row = orm
    .select()
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .get();
  if (!row) return null;
  const now = Date.now();
  if (Date.parse(row.sessions.expiresAt) <= now) {
    orm.delete(sessions).where(eq(sessions.id, id)).run();
    return null;
  }
  if (!row.users.isActive) return null;
  if (now - Date.parse(row.sessions.lastSeenAt) > LAST_SEEN_THROTTLE_MS) {
    orm
      .update(sessions)
      .set({ lastSeenAt: new Date(now).toISOString() })
      .where(eq(sessions.id, id))
      .run();
  }
  return { sessionId: id, user: toSessionUser(row.users) };
}

export const deleteSession = (orm: Orm, sessionId: string) =>
  orm.delete(sessions).where(eq(sessions.id, sessionId)).run();

/** Logs a user out everywhere, optionally keeping one session (the caller's own). */
export function deleteUserSessions(orm: Orm, userId: number, keepSessionId?: string | null) {
  const where = keepSessionId
    ? and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId))
    : eq(sessions.userId, userId);
  orm.delete(sessions).where(where).run();
}

export const purgeExpiredSessions = (orm: Orm) =>
  orm.delete(sessions).where(lt(sessions.expiresAt, new Date().toISOString())).run();
