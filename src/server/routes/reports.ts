import { Hono } from 'hono';
import { z } from 'zod';
import { STATUS_LABEL } from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import { fixed, manilaStamp, toCsv } from '../lib/csv.js';
import { manilaToday } from '../lib/periods.js';
import { requirePermission } from '../middleware/auth.js';
import { parseValue } from '../middleware/validate.js';
import {
  dashboardSummary,
  generalReport,
  ordersForExport,
  paymentsByMethod,
  paymentsForExport,
  reportStatusCounts,
  salesByService,
  salesSeries,
  utangReport,
  voidedOrdersCount,
} from '../services/analytics.js';
import type { AppEnv } from '../types.js';

const date = z.iso.date();
const summaryQuery = z.object({ date: date.optional() });
const seriesQuery = z.object({
  period: z.enum(['week', 'month', 'year']).default('week'),
  anchor: date.optional(),
});
// Missing from/to default to today (Manila).
const rangeQuery = z
  .object({ from: date.optional(), to: date.optional() })
  .transform((v) => ({
    from: v.from ?? v.to ?? manilaToday(),
    to: v.to ?? v.from ?? manilaToday(),
  }))
  .refine((v) => v.from <= v.to, {
    message: 'From date must be on or before To date.',
    path: ['from'],
  });

/** API-24 to API-31: analytics.view. */
export function reportRoutes(orm: Orm) {
  const app = new Hono<AppEnv>();
  for (const p of ['/analytics/*', '/reports/*']) app.use(p, requirePermission('analytics.view'));
  const ok = <T>(data: T) => ({ success: true as const, data, error: null });

  app.get('/analytics/summary', (c) => {
    const q = parseValue(summaryQuery, c.req.query());
    return c.json(ok(dashboardSummary(orm, q.date)));
  });

  app.get('/analytics/series', (c) => {
    const q = parseValue(seriesQuery, c.req.query());
    return c.json(ok(salesSeries(orm, q.period, q.anchor)));
  });

  app.get('/reports/sales-by-service', (c) => {
    const { from, to } = parseValue(rangeQuery, c.req.query());
    const voidedOrders = voidedOrdersCount(orm, from, to);
    return c.json(ok({ from, to, rows: salesByService(orm, from, to), voidedOrders }));
  });

  app.get('/reports/general', (c) => {
    const { from, to } = parseValue(rangeQuery, c.req.query());
    return c.json(ok(generalReport(orm, from, to)));
  });

  app.get('/reports/payments-by-method', (c) => {
    const { from, to } = parseValue(rangeQuery, c.req.query());
    return c.json(ok({ from, to, ...paymentsByMethod(orm, from, to) }));
  });

  app.get('/reports/utang', (c) => c.json(ok(utangReport(orm))));

  app.get('/reports/status-counts', (c) => c.json(ok(reportStatusCounts(orm))));

  const csv = (body: string, name: string) =>
    new Response(body, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}"`,
      },
    });

  app.get('/reports/export/orders.csv', (c) => {
    const { from, to } = parseValue(rangeQuery, c.req.query());
    const rows = ordersForExport(orm, from, to).map((o) => [
      o.id,
      manilaStamp(o.createdAt),
      o.customerName,
      o.customerPhone,
      o.voidedAt ? 'Owner' : o.serviceName, // same grouping as the sales report
      fixed(o.totalCentavos, 2),
      fixed(o.paidCentavos, 2),
      fixed(o.totalCentavos - o.paidCentavos, 2),
      STATUS_LABEL[o.status].toLowerCase(),
      manilaStamp(o.claimedAt),
    ]);
    const header = [
      'Order #',
      'Created (Manila)',
      'Customer',
      'Phone',
      'Service',
      'Total (PHP)',
      'Paid (PHP)',
      'Balance (PHP)',
      'Status',
      'Claimed (Manila)',
    ];
    return csv(toCsv([header, ...rows]), `orders-${from}_${to}.csv`);
  });

  app.get('/reports/export/payments.csv', (c) => {
    const { from, to } = parseValue(rangeQuery, c.req.query());
    const rows = paymentsForExport(orm, from, to).map((p) => [
      p.id,
      p.orderId,
      manilaStamp(p.paidAt),
      p.customerName,
      p.method,
      fixed(p.amountCentavos, 2),
      p.recordedBy,
    ]);
    const header = [
      'Payment #',
      'Order #',
      'Paid (Manila)',
      'Customer',
      'Method',
      'Amount (PHP)',
      'Recorded by',
    ];
    return csv(toCsv([header, ...rows]), `payments-${from}_${to}.csv`);
  });

  return app;
}
