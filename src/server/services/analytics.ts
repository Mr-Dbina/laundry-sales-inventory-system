import { and, asc, desc, eq, gte, lt, sql, type SQL } from 'drizzle-orm';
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
    gte(orders.createdAt, manilaDayStartUtc(from)),
    lt(orders.createdAt, manilaNextDayStartUtc(to)),
  );
const paidIn = (from: string, to: string) =>
  and(
    gte(payments.paidAt, manilaDayStartUtc(from)),
    lt(payments.paidAt, manilaNextDayStartUtc(to)),
  );
const manilaDay = sql<string>`date(${orders.createdAt}, '+8 hours')`;

const sumSales = (orm: Orm, from: string, to: string) =>
  orm
    .select({
      salesCentavos: sql<number>`coalesce(sum(${orders.totalCentavos}), 0)`,
      orders: sql<number>`count(*)`,
    })
    .from(orders)
    .where(createdIn(from, to))
    .get()!;

function statusCounts(orm: Orm) {
  const rows = orm
    .select({ status: orders.status, n: sql<number>`count(*)` })
    .from(orders)
    .groupBy(orders.status)
    .all();
  const counts: Record<OrderStatus, number> = { received: 0, claimed: 0 };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}

/** Count and the 5 newest orders matching `where` (all orders without it). */
function newestOrders(orm: Orm, where?: SQL) {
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
  const collected = orm
    .select({ n: sql<number>`coalesce(sum(${payments.amountCentavos}), 0)` })
    .from(payments)
    .where(paidIn(date, date))
    .get()!.n;
  const utang = orm
    .select({ n: sql<number>`coalesce(sum(${orders.totalCentavos} - ${orders.paidCentavos}), 0)` })
    .from(orders)
    .where(sql`${orders.totalCentavos} > ${orders.paidCentavos}`)
    .get()!.n;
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
    collectedTodayCentavos: collected,
    utangCentavos: utang,
    // Partly paid orders count as unpaid.
    unpaid: newestOrders(orm, sql`${orders.totalCentavos} > ${orders.paidCentavos}`),
    paid: newestOrders(orm, sql`${orders.paidCentavos} >= ${orders.totalCentavos}`),
    lowStockCount,
    recentOrders: newestOrders(orm).orders,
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
    .where(createdIn(range.from, range.to))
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
    .where(createdIn(from, to))
    .groupBy(orders.serviceName)
    .orderBy(desc(sql`sum(${orders.totalCentavos})`), asc(orders.serviceName))
    .all();

/** API-27. */
export function paymentsByMethod(orm: Orm, from: string, to: string) {
  const rows = orm
    .select({ method: payments.method, n: sql<number>`sum(${payments.amountCentavos})` })
    .from(payments)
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
    .where(sql`${orders.totalCentavos} > ${orders.paidCentavos}`)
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
