import { Hono } from 'hono';
import { z } from 'zod';
import { DIRECTIONS, signed } from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import { requireAuth, requireOwner, requirePermission } from '../middleware/auth.js';
import { parseBody, parseValue } from '../middleware/validate.js';
import {
  createService,
  listAddons,
  listServices,
  setAddonConsumables,
  setConsumables,
  updateAddon,
  updateService,
} from '../services/catalog.js';
import { createItem, deleteItem, listItems, moveStock, updateItem } from '../services/inventory.js';
import type { AppEnv } from '../types.js';

const MAX_MILLI = 1_000_000_000; // 1,000,000 units sanity cap on one entry
const idSchema = z.coerce.number().int().positive();
const milli = z.number().int().max(MAX_MILLI).min(-MAX_MILLI);

// CON-14 / FAIL-19: price > 0.
const serviceFields = {
  name: z.string().trim().min(1, 'Name is required.').max(60),
  pricePerLoadCentavos: z.number().int().positive('Price must be more than zero.').max(100_000_000),
  includesSoap: z.boolean(),
  sortOrder: z.number().int().min(0).max(10_000),
};
const serviceCreate = z.object({
  ...serviceFields,
  includesSoap: serviceFields.includesSoap.default(false),
  sortOrder: serviceFields.sortOrder.default(0),
});
const servicePatch = z
  .object({
    name: serviceFields.name.optional(),
    pricePerLoadCentavos: serviceFields.pricePerLoadCentavos.optional(),
    includesSoap: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: serviceFields.sortOrder.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update.');
const addonPatch = z
  .object({
    priceCentavos: z
      .number()
      .int()
      .positive('Price must be more than zero.')
      .max(100_000_000)
      .optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update.');
const consumablesSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.number().int().positive(),
        qtyMilli: milli.positive('Quantity must be more than zero.'),
      }),
    )
    .max(50)
    .refine((a) => new Set(a.map((i) => i.itemId)).size === a.length, 'Each item only once.'),
});

const itemFields = {
  name: z.string().trim().min(1, 'Name is required.').max(80),
  // Owner, 2026-12-19: only kg, L or pcs; any case in, stored as kg / L / pcs.
  unit: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['kg', 'l', 'pcs'], { error: 'Unit must be kg, L, or pcs.' }))
    .transform((u) => (u === 'l' ? 'L' : u)),
  lowStockThresholdMilli: milli.min(0, 'Threshold cannot be negative.'),
};
const itemCreate = z.object({
  ...itemFields,
  lowStockThresholdMilli: itemFields.lowStockThresholdMilli.default(0),
});
const itemPatch = z
  .object({
    name: itemFields.name.optional(),
    unit: itemFields.unit.optional(),
    lowStockThresholdMilli: itemFields.lowStockThresholdMilli.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update.');
const restockSchema = z.object({
  qtyMilli: milli.positive('Quantity must be more than zero.'),
  note: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
});
// The form has no reason field; the DB requires a note on adjustments, so default it.
const adjustSchema = z.object({
  direction: z.enum(DIRECTIONS),
  qtyMilli: milli.positive('Quantity must be more than zero.'),
  note: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || 'manual adjustment'),
});
const listQuery = z.object({
  includeArchived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

/** API-8 to API-16. */
export function catalogRoutes(orm: Orm) {
  const app = new Hono<AppEnv>();
  const id = (raw: string | undefined) => parseValue(idSchema, raw);
  const ok = <T>(data: T) => ({ success: true as const, data, error: null });

  app.get('/services', requireAuth, (c) => c.json(ok(listServices(orm))));

  app.post('/services', requireOwner, async (c) => {
    const body = await parseBody(c, serviceCreate);
    return c.json(ok(createService(orm, c.get('user')!.id, body)), 201);
  });

  app.patch('/services/:id', requireOwner, async (c) => {
    const sid = id(c.req.param('id'));
    const body = await parseBody(c, servicePatch);
    return c.json(ok(updateService(orm, c.get('user')!.id, sid, body)));
  });

  app.put('/services/:id/consumables', requireOwner, async (c) => {
    const sid = id(c.req.param('id'));
    const { items } = await parseBody(c, consumablesSchema);
    return c.json(ok(setConsumables(orm, c.get('user')!.id, sid, items)));
  });

  app.get('/addons', requireAuth, (c) => c.json(ok(listAddons(orm))));

  app.patch('/addons/:id', requireOwner, async (c) => {
    const aid = id(c.req.param('id'));
    const body = await parseBody(c, addonPatch);
    return c.json(ok(updateAddon(orm, c.get('user')!.id, aid, body)));
  });

  app.put('/addons/:id/consumables', requireOwner, async (c) => {
    const aid = id(c.req.param('id'));
    const { items } = await parseBody(c, consumablesSchema);
    return c.json(ok(setAddonConsumables(orm, c.get('user')!.id, aid, items)));
  });

  app.get('/inventory-items', requirePermission('inventory.view'), (c) => {
    const { includeArchived } = parseValue(listQuery, c.req.query());
    return c.json(ok(listItems(orm, includeArchived)));
  });

  app.post('/inventory-items', requirePermission('inventory.manage'), async (c) => {
    const body = await parseBody(c, itemCreate);
    return c.json(ok(createItem(orm, c.get('user')!.id, body)), 201);
  });

  app.patch('/inventory-items/:id', requirePermission('inventory.manage'), async (c) => {
    const iid = id(c.req.param('id'));
    const body = await parseBody(c, itemPatch);
    return c.json(ok(updateItem(orm, c.get('user')!.id, iid, body)));
  });

  app.delete('/inventory-items/:id', requirePermission('inventory.manage'), (c) => {
    const iid = id(c.req.param('id'));
    return c.json(ok(deleteItem(orm, c.get('user')!.id, iid)));
  });

  app.post('/inventory-items/:id/restock', requirePermission('inventory.manage'), async (c) => {
    const iid = id(c.req.param('id'));
    const { qtyMilli, note } = await parseBody(c, restockSchema);
    return c.json(ok(moveStock(orm, c.get('user')!.id, iid, 'restock', qtyMilli, note)), 201);
  });

  app.post('/inventory-items/:id/adjust', requirePermission('inventory.manage'), async (c) => {
    const iid = id(c.req.param('id'));
    const { direction, qtyMilli, note } = await parseBody(c, adjustSchema);
    const delta = signed(direction, qtyMilli);
    return c.json(ok(moveStock(orm, c.get('user')!.id, iid, 'adjustment', delta, note)), 201);
  });

  return app;
}
