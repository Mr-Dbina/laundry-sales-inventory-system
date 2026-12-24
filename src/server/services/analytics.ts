import { and, asc, desc, eq, gte, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm';
import type { OrderStatus } from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import { inventoryItems, orders, payments, users } from '../db/schema.js';
import { manilaDayStartUtc, manilaNextDayStartUtc } from '../lib/time.js';
import {
  deltaPercent,
  fillBuckets,
  manilaToday,
  periodRange,
  previousAnchor,
  type Period,
} from '../lib/periods.js';
import { toOrderSummary } from './orders.js';

// A3: every "day" is a Manila calendar day. Range filters use UTC bounds (index-friendly);
// grouping uses date(x, '+8 hours') (FAIL-7).
const createdIn = (from: string, to: string) =>
  and(
    isNull(orders.deletedAt),
    gte(orders.createdAt, manilaDayStartUtc(from)),
    lt(orders.createdAt, manilaNextDayStartUtc(to)),
  );
/** Needs a join on orders: payments of voided or deleted orders do not count. */
const paidIn = (from: string, to: string) =>
  and(
    isNull(orders.deletedAt),
    isNull(orders.voidedAt),
    gte(payments.paidAt, manilaDayStartUtc(from)),
    lt(payments.paidAt, manilaNextDayStartUtc(to)),
  );
/** Voided orders are the owner's own laundry, so they are not sales or customers. */
const soldIn = (from: string, to: string) => and(createdIn(from, to), isNull(orders.voidedAt));
const manilaDay = sql<string>`date(${orders.createdAt}, '+8 hours')`;

const sumSales = (orm: Orm, from: string, to: string) =>
  orm
    .select({
      salesCentavos: sql<number>`coalesce(sum(${orders.totalCentavos}), 0)`,
      orders: sql<number>`count(*)`,
    })
    .from(orders)
    .where(soldIn(from, to))
    .get()!;

function statusCounts(orm: Orm) {
  const rows = orm
    .select({ status: orders.status, n: sql<number>`count(*)` })
    .from(orders)
    .where(isNull(orders.deletedAt))
    .groupBy(orders.status)
    .all();
  const counts: Record<OrderStatus, number> = { received: 0, claimed: 0 };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}

/** Count and the 5 newest orders matching `match`. */
function newestOrders(orm: Orm, match: SQL) {
  const where = and(match, isNull(orders.deletedAt));
  const count = orm
    .select({ n: sql<number>`count(*)` })
    .from(orders)
    .where(where)
    .get()!.n;
  const newest = orm
    .select()
    .from(orders)
    .where(where)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(5)
    .all()
    .map(toOrderSummary);
  return { count, orders: newest };
}

/** API-24. */
export function dashboardSummary(orm: Orm, date = manilaToday()) {
  const today = sumSales(orm, date, date);
  // No customer table: a customer is a distinct name. shortcut: namesakes count once,
  // switch to a customer id if customers ever get their own records.
  const customersToday = new Set(
    orm
      .select({ name: orders.customerName })
      .from(orders)
      .where(soldIn(date, date))
      .all()
      .map((o) => o.name.trim().toLowerCase()),
  ).size;
  const lowStockCount = orm
    .select({ n: sql<number>`count(*)` })
    .from(inventoryItems)
    .where(
      and(
        eq(inventoryItems.isActive, true),
        sql`${inventoryItems.quantityMilli} <= ${inventoryItems.lowStockThresholdMilli}`,
      ),
    )
    .get()!.n;
  return {
    date,
    salesTodayCentavos: today.salesCentavos,
    ordersToday: today.orders,
    customersToday,
    // Partly paid orders count as unpaid.
    unpaid: newestOrders(orm, sql`${orders.totalCentavos} > ${orders.paidCentavos}`),
    paid: newestOrders(
      orm,
      sql`${orders.paidCentavos} >= ${orders.totalCentavos} AND ${orders.voidedAt} IS NULL`,
    ),
    unclaimed: newestOrders(orm, eq(orders.status, 'received')),
    claimed: newestOrders(orm, eq(orders.status, 'claimed')),
    lowStockCount,
  };
}

/** API-25. */
export function salesSeries(orm: Orm, period: Period, anchor = manilaToday()) {
  const range = periodRange(period, anchor);
  const days = orm
    .select({
      day: manilaDay,
      salesCentavos: sql<number>`sum(${orders.totalCentavos})`,
      orders: sql<number>`count(*)`,
    })
    .from(orders)
    .where(soldIn(range.from, range.to))
    .groupBy(manilaDay)
    .all();
  const buckets = fillBuckets(range.buckets, days);
  const totalSalesCentavos = buckets.reduce((s, b) => s + b.salesCentavos, 0);
  const prev = periodRange(period, previousAnchor(period, anchor));
  const previousTotalSalesCentavos = sumSales(orm, prev.from, prev.to).salesCentavos;
  return {
    period,
    anchor,
    from: range.from,
    to: range.to,
    buckets,
    totalSalesCentavos,
    totalOrders: buckets.reduce((s, b) => s + b.orders, 0),
    previousTotalSalesCentavos,
    deltaPercent: deltaPercent(totalSalesCentavos, previousTotalSalesCentavos),
  };
}

/** API-26: grouped by the snapshotted service name. */
export const salesByService = (orm: Orm, from: string, to: string) =>
  orm
    .select({
      serviceName: orders.serviceName,
      orders: sql<number>`count(*)`,
      salesCentavos: sql<number>`sum(${orders.totalCentavos})`,
    })
    .from(orders)
    .where(soldIn(from, to))
    .groupBy(orders.serviceName)
    .orderBy(desc(sql`sum(${orders.totalCentavos})`), asc(orders.serviceName))
    .all();

/** The "Owner — ₱0.00" line of the sales report. */
export const voidedOrdersCount = (orm: Orm, from: string, to: string) =>
  orm
    .select({ n: sql<number>`count(*)` })
    .from(orders)
    .where(and(createdIn(from, to), isNotNull(orders.voidedAt)))
    .get()!.n;

/** One row per order created in the range, newest first. Voided orders already hold 0 paid. */
export const generalReport = (orm: Orm, from: string, to: string) =>
  orm
    .select({
      id: orders.id,
      customerName: orders.customerName,
      createdAt: orders.createdAt,
      serviceName: orders.serviceName,
      paidCentavos: orders.paidCentavos,
      voided: sql<number>`${orders.voidedAt} IS NOT NULL`,
      methods: sql<string | null>`group_concat(DISTINCT ${payments.method})`,
    })
    .from(orders)
    .leftJoin(payments, eq(payments.orderId, orders.id))
    .where(createdIn(from, to))
    .groupBy(orders.id)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .all()
    .map((r) => ({
      ...r,
      voided: !!r.voided,
      methods: r.voided ? [] : (r.methods?.split(',').sort() ?? []),
    }));

/** API-27. */
export function paymentsByMethod(orm: Orm, from: string, to: string) {
  const rows = orm
    .select({ method: payments.method, n: sql<number>`sum(${payments.amountCentavos})` })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(paidIn(from, to))
    .groupBy(payments.method)
    .all();
  const cashCentavos = rows.find((r) => r.method === 'cash')?.n ?? 0;
  const gcashCentavos = rows.find((r) => r.method === 'gcash')?.n ?? 0;
  return { cashCentavos, gcashCentavos, totalCentavos: cashCentavos + gcashCentavos };
}

/** API-28: balance > 0, oldest first; age in whole Manila days. */
export function utangReport(orm: Orm, today = manilaToday()) {
  const todayMs = Date.parse(`${today}T00:00:00.000Z`);
  return orm
    .select({ row: orders, day: manilaDay })
    .from(orders)
    .where(and(sql`${orders.totalCentavos} > ${orders.paidCentavos}`, isNull(orders.deletedAt)))
    .orderBy(asc(orders.createdAt), asc(orders.id))
    .all()
    .map(({ row, day }) => ({
      ...toOrderSummary(row),
      ageDays: Math.round((todayMs - Date.parse(`${day}T00:00:00.000Z`)) / 86_400_000),
    }));
}

/** API-29. */
export const reportStatusCounts = statusCounts;

export const ordersForExport = (orm: Orm, from: string, to: string) =>
  orm
    .select()
    .from(orders)
    .where(createdIn(from, to))
    .orderBy(asc(orders.createdAt), asc(orders.id))
    .all();

export const paymentsForExport = (orm: Orm, from: string, to: string) =>
  orm
    .select({
      id: payments.id,
      orderId: payments.orderId,
      customerName: orders.customerName,
      method: payments.method,
      amountCentavos: payments.amountCentavos,
      paidAt: payments.paidAt,
      recordedBy: users.displayName,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .innerJoin(users, eq(users.id, payments.recordedBy))
    .where(paidIn(from, to))
    .orderBy(asc(payments.paidAt), asc(payments.id))
    .all();
