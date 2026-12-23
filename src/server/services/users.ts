import { eq, sql } from 'drizzle-orm';
import type { Orm } from '../db/orm.js';
import { users } from '../db/schema.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import { hashPassword, verifyPassword } from './password.js';
import { deleteUserSessions } from './sessions.js';

type UserRow = typeof users.$inferSelect;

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
