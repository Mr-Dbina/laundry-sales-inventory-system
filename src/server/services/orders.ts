import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  addonFitsService,
  basePriceCentavos,
  canTransition,
  chargedWeightG,
  customerPriceCentavos,
  loadWeightG,
  paymentState,
  STATUS_LABEL,
  type OrderStatus,
  type PaymentState,
} from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import {
  addonConsumables,
  addons,
  inventoryItems,
  inventoryMovements,
  orderAddons,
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
import { listContracts } from './contracts.js';

type OrderRow = typeof orders.$inferSelect;

export function toOrderSummary(o: OrderRow) {
  return {
    id: o.id,
    customerName: o.customerName,
    phone: o.customerPhone,
    serviceName: o.serviceName,
    totalCentavos: o.totalCentavos,
    paidCentavos: o.paidCentavos,
    balanceCentavos: o.totalCentavos - o.paidCentavos,
    paymentState: o.voidedAt ? ('voided' as const) : paymentState(o.totalCentavos, o.paidCentavos),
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
    loads: o.loads,
    pricePerLoadCentavos: o.pricePerLoadCentavos,
    baseCentavos: o.baseCentavos,
    note: o.note,
    createdBy: o.createdBy,
    updatedAt: o.updatedAt,
  };
}

export function getOrderRow(orm: Orm, id: number): OrderRow {
  const row = orm
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), isNull(orders.deletedAt)))
    .get();
  if (!row) throw new AppError('ORDER_NOT_FOUND', 404, 'Order not found.');
  return row;
}

/** For every change to an order's money: a voided order stays at ₱0.00. */
export function getBillableOrder(orm: Orm, id: number): OrderRow {
  const row = getOrderRow(orm, id);
  if (row.voidedAt) throw new AppError('ORDER_VOIDED', 409, 'This order is voided.');
  return row;
}

function getActiveService(orm: Orm, id: number) {
  const s = orm.select().from(services).where(eq(services.id, id)).get();
  if (!s || !s.isActive)
    throw new AppError('SERVICE_NOT_FOUND', 404, 'That service is not available.');
  return s;
}

export type AddonInput = { addonId: number; qty: number };
type AddonLine = { addonId: number; addonName: string; priceCentavos: number; qty: number };

/** New add-ons must be active and use today's price; ones already on the order keep their
 *  snapshot (like an unchanged service keeps its price). */
function resolveAddons(orm: Orm, input: AddonInput[], kept: AddonLine[] = []): AddonLine[] {
  const ids = input.map((a) => a.addonId);
  const rows = ids.length ? orm.select().from(addons).where(inArray(addons.id, ids)).all() : [];
  return input.map(({ addonId, qty }) => {
    const old = kept.find((k) => k.addonId === addonId);
    if (old) return { ...old, qty };
    const row = rows.find((r) => r.id === addonId);
    if (!row || !row.isActive)
      throw new AppError('ADDON_NOT_FOUND', 404, 'That add-on is not available.', [{ addonId }]);
    return { addonId, addonName: row.name, priceCentavos: row.priceCentavos, qty };
  });
}

function checkAddonsFit(lines: AddonLine[], includesSoap: boolean) {
  const bad = lines.find((l) => !addonFitsService(l.addonName, includesSoap));
  if (bad)
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `${bad.addonName} is already included in drop-off.`,
      [{ addonId: bad.addonId }],
    );
}

const addonsOf = (orm: Orm, orderId: number): AddonLine[] =>
  orm
    .select({
      addonId: orderAddons.addonId,
      addonName: orderAddons.addonName,
      priceCentavos: orderAddons.priceCentavos,
      qty: orderAddons.qty,
    })
    .from(orderAddons)
    .where(eq(orderAddons.orderId, orderId))
    .orderBy(asc(orderAddons.addonName))
    .all();

function saveAddons(orm: Orm, orderId: number, lines: AddonLine[]) {
  orm.delete(orderAddons).where(eq(orderAddons.orderId, orderId)).run();
  if (lines.length)
    orm
      .insert(orderAddons)
      .values(lines.map((l) => ({ orderId, ...l })))
      .run();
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
  loads?: number;
  addons?: AddonInput[];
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
    const loads = input.loads ?? 1;
    const lines = resolveAddons(t, input.addons ?? []);
    checkAddonsFit(lines, service.includesSoap);
    const weightG = loadWeightG(loads);
    const price = customerPriceCentavos(service, input.customerName, listContracts(t));
    const base = basePriceCentavos(price, loads, lines);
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
        weightG,
        chargedWeightG: chargedWeightG(weightG),
        pricePerLoadCentavos: price,
        loads,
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
    saveAddons(t, order.id, lines);

    // A9: no mapping, no deduction. A14: stock may go negative so a sale never blocks.
    // Service items deduct per load; add-on items per add-on qty. Same item: one movement.
    const use = new Map<number, number>();
    const add = (itemId: number, milli: number) => use.set(itemId, (use.get(itemId) ?? 0) + milli);
    for (const m of t
      .select()
      .from(serviceConsumables)
      .where(eq(serviceConsumables.serviceId, service.id))
      .all())
      add(m.itemId, m.qtyMilli * loads);
    const addonIds = lines.map((l) => l.addonId);
    if (addonIds.length)
      for (const m of t
        .select()
        .from(addonConsumables)
        .where(inArray(addonConsumables.addonId, addonIds))
        .all())
        add(m.itemId, m.qtyMilli * lines.find((l) => l.addonId === m.addonId)!.qty);
    for (const [itemId, milli] of use) {
      t.update(inventoryItems)
        .set({ quantityMilli: sql`${inventoryItems.quantityMilli} - ${milli}`, updatedAt: now })
        .where(eq(inventoryItems.id, itemId))
        .run();
      t.insert(inventoryMovements)
        .values({
          itemId,
          deltaMilli: -milli,
          reason: 'sale',
          orderId: order.id,
          createdBy: actorId,
          createdAt: now,
        })
        .run();
    }
    writeAudit(t, actorId, 'order.created', 'order', order.id, {
      serviceId: service.id,
      loads,
      addons: lines.map(({ addonId, qty }) => ({ addonId, qty })),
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
  const where: SQL[] = [isNull(orders.deletedAt)];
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
    where.push(sql`${orders.paidCentavos} >= ${orders.totalCentavos}`, isNull(orders.voidedAt));
  if (query.paymentState === 'voided') where.push(isNotNull(orders.voidedAt));
  if (query.from) where.push(gte(orders.createdAt, manilaDayStartUtc(query.from)));
  if (query.to) where.push(lt(orders.createdAt, manilaNextDayStartUtc(query.to)));

  const cond = and(...where);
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

/** API-19: order with add-ons, adjustments and payments. */
export function getOrderDetail(orm: Orm, id: number) {
  const order = getOrderRow(orm, id);
  const createdByName =
    orm.select({ n: users.displayName }).from(users).where(eq(users.id, order.createdBy)).get()
      ?.n ?? null;
  return {
    order: { ...toOrder(order), createdByName },
    addons: addonsOf(orm, id),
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
        `This order is already ${STATUS_LABEL[before.status].toLowerCase()}.`,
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

/** API-21: owner fixes service, loads or add-ons while nothing is paid (FR-11). Stock movements from
 *  the original sale are left as-is; corrections go through inventory adjustments. */
export function editOrder(
  orm: Orm,
  actorId: number,
  id: number,
  input: { serviceId?: number; loads?: number; addons?: AddonInput[] },
) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getBillableOrder(t, id);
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
    const price = service
      ? customerPriceCentavos(service, before.customerName, listContracts(t))
      : before.pricePerLoadCentavos;
    const loads = input.loads ?? before.loads;
    const weightG = loadWeightG(loads);
    const oldLines = addonsOf(t, id);
    const lines = input.addons ? resolveAddons(t, input.addons, oldLines) : oldLines;
    checkAddonsFit(lines, service?.includesSoap ?? before.includesSoap);
    const base = basePriceCentavos(price, loads, lines);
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
          pricePerLoadCentavos: price,
        }),
        weightG,
        loads,
        chargedWeightG: chargedWeightG(weightG),
        baseCentavos: base,
        totalCentavos: total,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(orders.id, id))
      .returning()
      .get();
    if (input.addons) saveAddons(t, id, lines);
    const fields = ['serviceId', 'serviceName', 'loads', 'baseCentavos', 'totalCentavos'] as const;
    writeAudit(t, actorId, 'order.edited', 'order', id, {
      old: { ...Object.fromEntries(fields.map((f) => [f, before[f]])), addons: oldLines },
      new: { ...Object.fromEntries(fields.map((f) => [f, after![f]])), addons: lines },
    });
    return toOrder(after!);
  });
}

/** Owner's own laundry: total and paid go to 0. Stock stays deducted, and the payment and
 *  adjustment rows stay as history (reports skip payments of voided orders). */
export function voidOrder(orm: Orm, actorId: number, id: number) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getBillableOrder(t, id);
    const now = new Date().toISOString();
    const after = t
      .update(orders)
      .set({ totalCentavos: 0, paidCentavos: 0, voidedAt: now, updatedAt: now })
      .where(eq(orders.id, id))
      .returning()
      .get()!;
    writeAudit(t, actorId, 'order.voided', 'order', id, {
      oldTotalCentavos: before.totalCentavos,
      oldPaidCentavos: before.paidCentavos,
    });
    return toOrder(after);
  });
}

/** Soft delete: hidden from lists, reports and sales. Stock movements are left as-is; corrections
 *  go through inventory adjustments, as with editOrder. */
export function deleteOrder(orm: Orm, actorId: number, id: number) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getOrderRow(t, id);
    const now = new Date().toISOString();
    t.update(orders).set({ deletedAt: now, updatedAt: now }).where(eq(orders.id, id)).run();
    writeAudit(t, actorId, 'order.deleted', 'order', id, {
      totalCentavos: before.totalCentavos,
      paidCentavos: before.paidCentavos,
    });
    return { id };
  });
}
