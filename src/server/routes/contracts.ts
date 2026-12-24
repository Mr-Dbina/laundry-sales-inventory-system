import { Hono } from 'hono';
import { z } from 'zod';
import type { Orm } from '../db/orm.js';
import { requireOwner, requirePermission } from '../middleware/auth.js';
import { parseBody, parseValue } from '../middleware/validate.js';
import {
  createContract,
  deleteContract,
  listContracts,
  updateContract,
} from '../services/contracts.js';
import type { AppEnv } from '../types.js';

const idSchema = z.coerce.number().int().positive();
const contractSchema = z.object({
  customerName: z.string().trim().min(1, 'Customer name is required.').max(80),
  prices: z
    .array(
      z.object({
        serviceId: z.number().int().positive(),
        priceCentavos: z.number().int().positive('Price must be more than zero.').max(100_000_000),
      }),
    )
    .min(1, 'Enter at least one contract price.')
    .max(50)
    .refine((a) => new Set(a.map((p) => p.serviceId)).size === a.length, 'Each service only once.'),
});

export function contractRoutes(orm: Orm) {
  const app = new Hono<AppEnv>();
  const id = (raw: string | undefined) => parseValue(idSchema, raw);
  const ok = <T>(data: T) => ({ success: true as const, data, error: null });

  // Staff who take orders need the prices for the New order preview.
  app.get('/contracts', requirePermission('orders.create'), (c) => c.json(ok(listContracts(orm))));

  app.post('/contracts', requireOwner, async (c) => {
    const body = await parseBody(c, contractSchema);
    return c.json(ok(createContract(orm, c.get('user')!.id, body)), 201);
  });

  app.put('/contracts/:id', requireOwner, async (c) => {
    const cid = id(c.req.param('id'));
    const body = await parseBody(c, contractSchema);
    return c.json(ok(updateContract(orm, c.get('user')!.id, cid, body)));
  });

  app.delete('/contracts/:id', requireOwner, (c) => {
    const cid = id(c.req.param('id'));
    return c.json(ok(deleteContract(orm, c.get('user')!.id, cid)));
  });

  return app;
}
