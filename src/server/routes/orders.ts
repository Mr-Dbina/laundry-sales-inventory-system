import { Hono } from 'hono';
import { z } from 'zod';
import {
  MAX_ADDON_QTY,
  MAX_LOADS,
  MAX_WEIGHT_G,
  MIN_WEIGHT_G,
  ORDER_STATUSES,
} from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import { requireAuth, requireOwner, requirePermission } from '../middleware/auth.js';
import { parseBody, parseValue } from '../middleware/validate.js';
import { addAdjustment } from '../services/adjustments.js';
import {
  changeStatus,
  createOrder,
  editOrder,
  getOrderDetail,
  listOrders,
} from '../services/orders.js';
import { recordPayment } from '../services/payments.js';
import type { AppEnv } from '../types.js';

const weightG = z
  .number()
  .int()
  .min(MIN_WEIGHT_G, 'Weight must be at least 0.01 kg.')
  .max(MAX_WEIGHT_G, 'Weight must be at most 200 kg.');
const loads = z
  .number()
  .int()
  .min(1, 'Loads must be at least 1.')
  .max(MAX_LOADS, `Loads must be at most ${MAX_LOADS}.`);
const addons = z
  .array(
    z.object({
      addonId: z.number().int().positive(),
      qty: z.number().int().min(1).max(MAX_ADDON_QTY),
    }),
  )
  .max(20)
  .refine((a) => new Set(a.map((x) => x.addonId)).size === a.length, 'Each add-on only once.');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

// Unknown keys (e.g. a client-sent price or rate) are stripped: the server prices (ADR-5).
const createSchema = z.object({
  customerName: z.string().trim().min(1, 'Customer name is required.').max(80),
  customerPhone: optionalText(20),
  serviceId: z.number().int().positive(),
  weightG,
  loads: loads.default(1),
  addons: addons.default([]),
  note: optionalText(300),
  clientRequestId: z.uuid().nullish(),
});

const manilaDate = z.iso.date();
const listSchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    status: z.enum(ORDER_STATUSES).optional(),
    paymentState: z.enum(['unpaid', 'partial', 'paid']).optional(),
    from: manilaDate.optional(),
    to: manilaDate.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: 'From date must be on or before To date.',
    path: ['from'],
  });

const statusSchema = z.object({ status: z.enum(ORDER_STATUSES) });

const editSchema = z
  .object({
    serviceId: z.number().int().positive().optional(),
    weightG: weightG.optional(),
    loads: loads.optional(),
    addons: addons.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update.');

const MAX_MONEY = 100_000_000; // ₱1,000,000 sanity cap on a single entry
const adjustmentSchema = z.object({
  amountCentavos: z
    .number()
    .int()
    .min(-MAX_MONEY)
    .max(MAX_MONEY)
    .refine((v) => v !== 0, 'Amount cannot be zero.'),
  reason: z.string().trim().min(1, 'Reason is required.').max(200),
});

const paymentSchema = z.object({
  amountCentavos: z.number().int().positive('Amount must be more than zero.').max(MAX_MONEY),
  method: z.enum(['cash', 'gcash']),
  paidAt: z.iso
    .datetime({ offset: true })
    .refine(
      (v) => Date.parse(v) <= Date.now() + 5 * 60_000,
      'Payment time cannot be in the future.',
    )
    .transform((v) => new Date(v).toISOString())
    .optional(),
  clientRequestId: z.uuid().nullish(),
});

const idSchema = z.coerce.number().int().positive();

/** API-17 to API-23. */
export function orderRoutes(orm: Orm) {
  const app = new Hono<AppEnv>();
  const orderId = (raw: string | undefined) => parseValue(idSchema, raw);
  const actor = (c: { get: (k: 'user') => AppEnv['Variables']['user'] }) => c.get('user')!.id;

  app.get('/orders', requireAuth, (c) => {
    const query = parseValue(listSchema, c.req.query());
    return c.json({ success: true, data: listOrders(orm, query), error: null });
  });

  app.post('/orders', requirePermission('orders.create'), async (c) => {
    const body = await parseBody(c, createSchema);
    const data = createOrder(orm, actor(c), body);
    return c.json({ success: true, data, error: null }, 201);
  });

  app.get('/orders/:id', requireAuth, (c) =>
    c.json({ success: true, data: getOrderDetail(orm, orderId(c.req.param('id'))), error: null }),
  );

  app.patch('/orders/:id/status', requirePermission('orders.update_status'), async (c) => {
    const id = orderId(c.req.param('id'));
    const { status } = await parseBody(c, statusSchema);
    return c.json({ success: true, data: changeStatus(orm, actor(c), id, status), error: null });
  });

  app.patch('/orders/:id', requireOwner, async (c) => {
    const id = orderId(c.req.param('id'));
    const body = await parseBody(c, editSchema);
    return c.json({ success: true, data: editOrder(orm, actor(c), id, body), error: null });
  });

  app.post('/orders/:id/adjustments', requireOwner, async (c) => {
    const id = orderId(c.req.param('id'));
    const body = await parseBody(c, adjustmentSchema);
    return c.json(
      { success: true, data: addAdjustment(orm, actor(c), id, body), error: null },
      201,
    );
  });

  app.post('/orders/:id/payments', requirePermission('payments.record'), async (c) => {
    const id = orderId(c.req.param('id'));
    const body = await parseBody(c, paymentSchema);
    return c.json(
      { success: true, data: recordPayment(orm, actor(c), id, body), error: null },
      201,
    );
  });

  return app;
}
