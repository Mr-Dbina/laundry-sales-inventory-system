import { randomInt } from 'node:crypto';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { DEFAULT_STAFF_PERMISSIONS, type Permissions } from '../../shared/permissions.js';
import type { Orm } from '../db/orm.js';
import { users } from '../db/schema.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import { hashPassword, verifyPassword } from './password.js';
import { deleteUserSessions, parsePermissions } from './sessions.js';

type UserRow = typeof users.$inferSelect;

/** API shape: never includes password_hash (POL-1, Doc 4 §8). */
export function toPublicUser(row: UserRow) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    permissions: row.role === 'owner' ? null : parsePermissions(row.permissionsJson),
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
  };
}

// 16 chars without look-alikes (0/O, 1/l/I) so staff can type it from the screen (Doc 4 §10.4).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export const temporaryPassword = () =>
  Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const findByUsername = (orm: Orm, username: string) =>
  orm
    .select()
    .from(users)
    .where(sql`lower(${users.username}) = ${username.trim().toLowerCase()}`)
    .get();

function getUser(orm: Orm, id: number): UserRow {
  const row = orm.select().from(users).where(eq(users.id, id)).get();
  if (!row || row.deletedAt) throw new AppError('USER_NOT_FOUND', 404, 'User not found.');
  return row;
}

export const listUsers = (orm: Orm) =>
  orm
    .select()
    .from(users)
    .where(isNull(users.deletedAt))
    .orderBy(asc(users.id))
    .all()
    .map(toPublicUser);

/** Soft delete (owner cannot be removed): signs the user out, hides them, and frees the
 *  username by renaming it; orders, payments and audit rows keep their author. */
export function deleteUser(orm: Orm, actorId: number, id: number) {
  return orm.transaction((tx) => {
    const before = getUser(tx as Orm, id);
    if (before.role === 'owner')
      throw new AppError('OWNER_PROTECTED', 409, 'The owner account cannot be removed.');
    const now = new Date().toISOString();
    const suffix = `#${id}`;
    tx.update(users)
      .set({
        isActive: false,
        deletedAt: now,
        username: `${before.username.slice(0, 40 - suffix.length)}${suffix}`,
        updatedAt: now,
      })
      .where(eq(users.id, id))
      .run();
    deleteUserSessions(tx as Orm, id);
    writeAudit(tx as Orm, actorId, 'user.deleted', 'user', id, { username: before.username });
    return { id };
  });
}

export async function createStaff(
  orm: Orm,
  actorId: number,
  input: { username: string; displayName: string; permissions?: Partial<Permissions> },
) {
  if (findByUsername(orm, input.username))
    throw new AppError('USERNAME_TAKEN', 409, 'That username is already taken.');
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const permissions = { ...DEFAULT_STAFF_PERMISSIONS, ...input.permissions };
  const now = new Date().toISOString();
  const row = orm.transaction((tx) => {
    const created = tx
      .insert(users)
      .values({
        username: input.username.trim(),
        displayName: input.displayName.trim(),
        passwordHash,
        role: 'staff',
        permissionsJson: JSON.stringify(permissions),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    writeAudit(tx as Orm, actorId, 'user.created', 'user', created.id, {
      username: created.username,
      permissions,
    });
    return created;
  });
  return { user: toPublicUser(row), temporaryPassword: password };
}

export function updateUser(
  orm: Orm,
  actorId: number,
  id: number,
  input: { displayName?: string; permissions?: Partial<Permissions>; isActive?: boolean },
) {
  return orm.transaction((tx) => {
    const before = getUser(tx as Orm, id);
    if (before.role === 'owner' && input.isActive === false) {
      // POL-3: exactly one owner (A17); never leave the shop without an active owner.
      const owners = tx
        .select({ n: sql<number>`count(*)` })
        .from(users)
        .where(and(eq(users.role, 'owner'), eq(users.isActive, true)))
        .get();
      if ((owners?.n ?? 0) <= 1)
        throw new AppError('LAST_OWNER', 409, 'The last owner account cannot be deactivated.');
    }
    if (before.role === 'owner' && input.permissions)
      throw new AppError('VALIDATION_ERROR', 400, 'The owner always has every permission.');

    const permissions = input.permissions
      ? { ...parsePermissions(before.permissionsJson), ...input.permissions }
      : undefined;
    const after = tx
      .update(users)
      .set({
        ...(input.displayName !== undefined && { displayName: input.displayName.trim() }),
        ...(permissions && { permissionsJson: JSON.stringify(permissions) }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(users.id, id))
      .returning()
      .get();
    if (input.isActive === false) deleteUserSessions(tx as Orm, id);
    writeAudit(tx as Orm, actorId, 'user.updated', 'user', id, {
      old: pick(toPublicUser(before), input),
      new: pick(toPublicUser(after), input),
    });
    return toPublicUser(after);
  });
}

const pick = (u: ReturnType<typeof toPublicUser>, input: object) =>
  Object.fromEntries(Object.keys(input).map((k) => [k, u[k as keyof typeof u]]));

/** Sets a new temporary password and signs the user out elsewhere (runbook: leaked password). */
export async function resetPassword(
  orm: Orm,
  actorId: number,
  id: number,
  keepSessionId: string | null,
) {
  getUser(orm, id);
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  orm.transaction((tx) => {
    tx.update(users)
      .set({ passwordHash, updatedAt: new Date().toISOString() })
      .where(eq(users.id, id))
      .run();
    // Resetting your own password keeps your current session; everyone else is signed out.
    deleteUserSessions(tx as Orm, id, id === actorId ? keepSessionId : null);
    writeAudit(tx as Orm, actorId, 'user.password_reset', 'user', id);
  });
  return { temporaryPassword: password };
}

/** The user picks their own new password; every other device is signed out. */
export async function changePassword(
  orm: Orm,
  id: number,
  input: { currentPassword: string; newPassword: string },
  keepSessionId: string | null,
) {
  // 400, not 401: the web client treats 401 as an expired session.
  if (!(await verifyPassword(getUser(orm, id).passwordHash, input.currentPassword)))
    throw new AppError('WRONG_PASSWORD', 400, 'Current password is incorrect.');
  const passwordHash = await hashPassword(input.newPassword);
  orm.transaction((tx) => {
    tx.update(users)
      .set({ passwordHash, updatedAt: new Date().toISOString() })
      .where(eq(users.id, id))
      .run();
    deleteUserSessions(tx as Orm, id, keepSessionId);
    writeAudit(tx as Orm, id, 'user.password_changed', 'user', id);
  });
}
