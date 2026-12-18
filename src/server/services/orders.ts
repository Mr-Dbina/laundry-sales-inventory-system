import { and, asc, desc, eq, gte, lt, sql, type SQL } from 'drizzle-orm';
import {
  basePriceCentavos,
  canTransition,
  chargedWeightG,
  paymentState,
  type OrderStatus,
  type PaymentState,
} from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import {
  inventoryItems,
  inventoryMovements,
  orderAdjustments,
  orders,
  payments,
  serviceConsumables,
  services,
  users,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { manilaDayStartUtc, manilaNextDayStartUtc } from '../lib/time.js';
import { writeAudit } from './audit.js';

type OrderRow = typeof orders.$inferSelect;

export function toOrderSummary(o: OrderRow) {
  return {
    id: o.id,
    customerName: o.customerName,
    phone: o.customerPhone,
    serviceName: o.serviceName,
    weightG: o.weightG,
    totalCentavos: o.totalCentavos,
    paidCentavos: o.paidCentavos,
    balanceCentavos: o.totalCentavos - o.paidCentavos,
    paymentState: paymentState(o.totalCentavos, o.paidCentavos),
    status: o.status,
    createdAt: o.createdAt,
    claimedAt: o.claimedAt,
  };
}

export function toOrder(o: OrderRow) {
  return {
    ...toOrderSummary(o),
    serviceId: o.serviceId,
    includesSoap: o.includesSoap,
    chargedWeightG: o.chargedWeightG,
    rateCentavosPerKg: o.rateCentavosPerKg,
    baseCentavos: o.baseCentavos,
    note: o.note,
    createdBy: o.createdBy,
    updatedAt: o.updatedAt,
  };
}

export function getOrderRow(orm: Orm, id: number): OrderRow {
  const row = orm.select().from(orders).where(eq(orders.id, id)).get();
  if (!row) throw new AppError('ORDER_NOT_FOUND', 404, 'Order not found.');
  return row;
}

function getActiveService(orm: Orm, id: number) {
  const s = orm.select().from(services).where(eq(services.id, id)).get();
  if (!s || !s.isActive)
    throw new AppError('SERVICE_NOT_FOUND', 404, 'That service is not available.');
  return s;
}

const sumAdjustments = (orm: Orm, orderId: number) =>
  orm
    .select({ total: sql<number>`coalesce(sum(${orderAdjustments.amountCentavos}), 0)` })
    .from(orderAdjustments)
    .where(eq(orderAdjustments.orderId, orderId))
    .get()?.total ?? 0;

export type CreateOrderInput = {
  customerName: string;
  customerPhone?: string | null;
  serviceId: number;
  weightG: number;
  note?: string | null;
  clientRequestId?: string | null;
};

/** API-18: one transaction for snapshot, price, soap deduction, and audit (FR-5, FR-6, TR-3). */
export function createOrder(orm: Orm, actorId: number, input: CreateOrderInput) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    if (input.clientRequestId) {
      const dup = t
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.clientRequestId, input.clientRequestId))
        .get();
      if (dup)
        throw new AppError('DUPLICATE_REQUEST', 409, 'This order was already saved.', [
          { orderId: dup.id },
        ]);
    }
    const service = getActiveService(t, input.serviceId);
    const base = basePriceCentavos(service.rateCentavosPerKg, input.weightG);
    const now = new Date().toISOString();
    const order = t
      .insert(orders)
      .values({
        clientRequestId: input.clientRequestId ?? null,
        customerName: input.customerName,
        customerPhone: input.customerPhone || null,
        serviceId: service.id,
        serviceName: service.name,
        includesSoap: service.includesSoap,
        weightG: input.weightG,
        chargedWeightG: chargedWeightG(input.weightG),
        rateCentavosPerKg: service.rateCentavosPerKg,
        baseCentavos: base,
        totalCentavos: base,
        paidCentavos: 0,
        status: 'received',
        note: input.note || null,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    // A9: no mapping, no deduction. A14: stock may go negative so a sale never blocks.
    const mapping = t
      .select()
      .from(serviceConsumables)
      .where(eq(serviceConsumables.serviceId, service.id))
      .all();
    for (const m of mapping) {
      t.update(inventoryItems)
        .set({
          quantityMilli: sql`${inventoryItems.quantityMilli} - ${m.qtyMilli}`,
          updatedAt: now,
        })
        .where(eq(inventoryItems.id, m.itemId))
        .run();
      t.insert(inventoryMovements)
        .values({
          itemId: m.itemId,
          deltaMilli: -m.qtyMilli,
          reason: 'sale',
          orderId: order.id,
          createdBy: actorId,
          createdAt: now,
        })
        .run();
    }
    writeAudit(t, actorId, 'order.created', 'order', order.id, {
      serviceId: service.id,
      weightG: order.weightG,
      totalCentavos: order.totalCentavos,
    });
    return toOrder(order);
  });
}

export type ListOrdersQuery = {
  q?: string;
  status?: OrderStatus;
  paymentState?: PaymentState;
  from?: string;
  to?: string;
  page: number;
  limit: number;
};

/** API-17: newest first; q is a name prefix or `#id` (IDX-8). */
export function listOrders(orm: Orm, query: ListOrdersQuery) {
  const where: SQL[] = [];
  const q = query.q?.trim();
  if (q) {
    const id = /^#(\d+)$/.exec(q);
    if (id) where.push(eq(orders.id, Number(id[1])));
    else {
      const escaped = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      where.push(sql`${orders.customerName} LIKE ${`${escaped}%`} ESCAPE '\\' COLLATE NOCASE`);
    }
  }
  if (query.status) where.push(eq(orders.status, query.status));
  if (query.paymentState === 'unpaid')
    where.push(sql`${orders.paidCentavos} = 0 AND ${orders.totalCentavos} > 0`);
  if (query.paymentState === 'partial')
    where.push(
      sql`${orders.paidCentavos} > 0 AND ${orders.paidCentavos} < ${orders.totalCentavos}`,
    );
  if (query.paymentState === 'paid')
    where.push(sql`${orders.paidCentavos} >= ${orders.totalCentavos}`);
  if (query.from) where.push(gte(orders.createdAt, manilaDayStartUtc(query.from)));
  if (query.to) where.push(lt(orders.createdAt, manilaNextDayStartUtc(query.to)));

  const cond = where.length ? and(...where) : undefined;
  const total =
    orm
      .select({ n: sql<number>`count(*)` })
      .from(orders)
      .where(cond)
      .get()?.n ?? 0;
  const rows = orm
    .select()
    .from(orders)
    .where(cond)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(query.limit)
    .offset((query.page - 1) * query.limit)
    .all();
  return {
    items: rows.map(toOrderSummary),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };
}

/** API-19: order with adjustments, payments, and the soap movements it caused. */
export function getOrderDetail(orm: Orm, id: number) {
  const order = getOrderRow(orm, id);
  const createdByName =
    orm.select({ n: users.displayName }).from(users).where(eq(users.id, order.createdBy)).get()
      ?.n ?? null;
  return {
    order: { ...toOrder(order), createdByName },
    adjustments: orm
      .select({
        id: orderAdjustments.id,
        amountCentavos: orderAdjustments.amountCentavos,
        reason: orderAdjustments.reason,
        createdBy: orderAdjustments.createdBy,
        createdByName: users.displayName,
        createdAt: orderAdjustments.createdAt,
      })
      .from(orderAdjustments)
      .innerJoin(users, eq(users.id, orderAdjustments.createdBy))
      .where(eq(orderAdjustments.orderId, id))
      .orderBy(asc(orderAdjustments.id))
      .all(),
    payments: orm
      .select({
        id: payments.id,
        amountCentavos: payments.amountCentavos,
        method: payments.method,
        paidAt: payments.paidAt,
        recordedBy: payments.recordedBy,
        recordedByName: users.displayName,
      })
      .from(payments)
      .innerJoin(users, eq(users.id, payments.recordedBy))
      .where(eq(payments.orderId, id))
      .orderBy(asc(payments.id))
      .all(),
    movements: orm
      .select({
        id: inventoryMovements.id,
        itemId: inventoryMovements.itemId,
        itemName: inventoryItems.name,
        unit: inventoryItems.unit,
        deltaMilli: inventoryMovements.deltaMilli,
        createdAt: inventoryMovements.createdAt,
      })
      .from(inventoryMovements)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryMovements.itemId))
      .where(eq(inventoryMovements.orderId, id))
      .orderBy(asc(inventoryMovements.id))
      .all(),
  };
}

/** API-20: forward only. The UPDATE is conditional on the status we read, so a stale or
 *  concurrent request cannot apply a transition from an outdated state. */
export function changeStatus(orm: Orm, actorId: number, id: number, to: OrderStatus) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getOrderRow(t, id);
    if (!canTransition(before.status, to))
      throw new AppError(
        'INVALID_TRANSITION',
        409,
        `Cannot change status from ${before.status} to ${to}.`,
        [{ currentStatus: before.status }],
      );
    const now = new Date().toISOString();
    const after = t
      .update(orders)
      .set({ status: to, updatedAt: now, ...(to === 'claimed' && { claimedAt: now }) })
      .where(and(eq(orders.id, id), eq(orders.status, before.status)))
      .returning()
      .get();
    if (!after)
      throw new AppError('INVALID_TRANSITION', 409, 'The order changed. Refresh and try again.');
    writeAudit(t, actorId, 'order.status_changed', 'order', id, { old: before.status, new: to });
    return toOrder(after);
  });
}

/** API-21: owner fixes service or weight while nothing is paid (FR-11). Stock movements from
 *  the original sale are left as-is; corrections go through inventory adjustments. */
export function editOrder(
  orm: Orm,
  actorId: number,
  id: number,
  input: { serviceId?: number; weightG?: number },
) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getOrderRow(t, id);
    if (before.paidCentavos > 0)
      throw new AppError(
        'ORDER_PAID',
        409,
        'This order already has a payment. Use a price adjustment instead.',
      );
    const service =
      input.serviceId !== undefined && input.serviceId !== before.serviceId
        ? getActiveService(t, input.serviceId)
        : null;
    const rate = service?.rateCentavosPerKg ?? before.rateCentavosPerKg;
    const weightG = input.weightG ?? before.weightG;
    const base = basePriceCentavos(rate, weightG);
    const total = base + sumAdjustments(t, id);
    if (total < 0)
      throw new AppError(
        'TOTAL_BELOW_PAID',
        409,
        'This would make the total lower than the amount already paid.',
      );
    const after = t
      .update(orders)
      .set({
        ...(service && {
          serviceId: service.id,
          serviceName: service.name,
          includesSoap: service.includesSoap,
          rateCentavosPerKg: service.rateCentavosPerKg,
        }),
        weightG,
        chargedWeightG: chargedWeightG(weightG),
        baseCentavos: base,
        totalCentavos: total,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(orders.id, id))
      .returning()
      .get();
    const fields = [
      'serviceId',
      'serviceName',
      'weightG',
      'baseCentavos',
      'totalCentavos',
    ] as const;
    writeAudit(t, actorId, 'order.edited', 'order', id, {
      old: Object.fromEntries(fields.map((f) => [f, before[f]])),
      new: Object.fromEntries(fields.map((f) => [f, after![f]])),
    });
    return toOrder(after!);
  });
}
