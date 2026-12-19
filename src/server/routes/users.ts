import { Hono } from 'hono';
import { z } from 'zod';
import { PERMISSION_KEYS } from '../../shared/permissions.js';
import type { Orm } from '../db/orm.js';
import { requireOwner } from '../middleware/auth.js';
import { parseBody, parseValue } from '../middleware/validate.js';
import {
  createStaff,
  deleteUser,
  listUsers,
  resetPassword,
  updateUser,
} from '../services/users.js';
import type { AppEnv } from '../types.js';

const permissionsSchema = z
  .object(Object.fromEntries(PERMISSION_KEYS.map((k) => [k, z.boolean().optional()])))
  .strict();

const createSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dot, dash, or underscore.'),
  displayName: z.string().trim().min(1).max(80),
  role: z.literal('staff').default('staff'),
  permissions: permissionsSchema.optional(),
});

const updateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    permissions: permissionsSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update.');

const idSchema = z.coerce.number().int().positive();

/** API-4 to API-7: owner only. */
export function userRoutes(orm: Orm) {
  const app = new Hono<AppEnv>();
  app.use('/users', requireOwner);
  app.use('/users/*', requireOwner);

  app.get('/users', (c) => c.json({ success: true, data: listUsers(orm), error: null }));

  app.post('/users', async (c) => {
    const body = await parseBody(c, createSchema);
    const data = await createStaff(orm, c.get('user')!.id, body);
    return c.json({ success: true, data, error: null }, 201);
  });

  app.patch('/users/:id', async (c) => {
    const id = parseValue(idSchema, c.req.param('id'));
    const body = await parseBody(c, updateSchema);
    const data = updateUser(orm, c.get('user')!.id, id, body);
    return c.json({ success: true, data, error: null });
  });

  app.delete('/users/:id', (c) => {
    const id = parseValue(idSchema, c.req.param('id'));
    return c.json({ success: true, data: deleteUser(orm, c.get('user')!.id, id), error: null });
  });

  app.post('/users/:id/reset-password', async (c) => {
    const id = parseValue(idSchema, c.req.param('id'));
    const data = await resetPassword(orm, c.get('user')!.id, id, c.get('sessionId'));
    return c.json({ success: true, data, error: null });
  });

  return app;
}
