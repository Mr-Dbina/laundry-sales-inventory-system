import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { STATUS_LABEL } from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import { fixed, manilaStamp, tablePdf, type PdfColumn } from '../lib/pdf.js';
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

const METHOD_LABEL = { cash: 'Cash', gcash: 'GCash' } as const;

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

  const pdf = async (
    c: Context<AppEnv>,
    name: string,
    title: string,
    subtitle: string,
    columns: PdfColumn[],
    rows: (string | number | null)[][],
  ) =>
    c.body(new Uint8Array(await tablePdf(title, subtitle, columns, rows)), 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${name}.pdf"`,
    });

  app.get('/reports/export/orders.pdf', (c) => {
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
      STATUS_LABEL[o.status],
      manilaStamp(o.claimedAt),
    ]);
    const columns: PdfColumn[] = [
      { header: 'Order #', width: 6 },
      { header: 'Created', width: 11 },
      { header: 'Customer', width: 15 },
      { header: 'Phone', width: 10 },
      { header: 'Service', width: 16 },
      { header: 'Total (PHP)', width: 8, align: 'right' },
      { header: 'Paid (PHP)', width: 8, align: 'right' },
      { header: 'Balance (PHP)', width: 9, align: 'right' },
      { header: 'Status', width: 8 },
      { header: 'Claimed', width: 11 },
    ];
    return pdf(c, `orders-${from}_${to}`, 'Orders', `${from} to ${to}`, columns, rows);
  });

  app.get('/reports/export/payments.pdf', (c) => {
    const { from, to } = parseValue(rangeQuery, c.req.query());
    const rows = paymentsForExport(orm, from, to).map((p) => [
      p.id,
      p.orderId,
      manilaStamp(p.paidAt),
      p.customerName,
      METHOD_LABEL[p.method],
      fixed(p.amountCentavos, 2),
      p.recordedBy,
    ]);
    const columns: PdfColumn[] = [
      { header: 'Payment #', width: 8 },
      { header: 'Order #', width: 8 },
      { header: 'Paid on', width: 14 },
      { header: 'Customer', width: 24 },
      { header: 'Method', width: 10 },
      { header: 'Amount (PHP)', width: 12, align: 'right' },
      { header: 'Recorded by', width: 16 },
    ];
    return pdf(c, `payments-${from}_${to}`, 'Payments', `${from} to ${to}`, columns, rows);
  });

  app.get('/reports/export/general.pdf', (c) => {
    const { from, to } = parseValue(rangeQuery, c.req.query());
    const rows = generalReport(orm, from, to).map((r) => [
      r.customerName,
      manilaStamp(r.createdAt)!.slice(0, 10),
      r.serviceName,
      r.voided
        ? 'Owner'
        : r.methods.map((m) => METHOD_LABEL[m as keyof typeof METHOD_LABEL]).join(' / ') ||
          'Not paid',
      fixed(r.paidCentavos, 2),
    ]);
    const columns: PdfColumn[] = [
      { header: 'Name', width: 24 },
      { header: 'Date', width: 12 },
      { header: 'Service', width: 26 },
      { header: 'Payment Method', width: 16 },
      { header: 'Total Service Payment (PHP)', width: 18, align: 'right' },
    ];
    return pdf(c, `general-${from}_${to}`, 'General report', `${from} to ${to}`, columns, rows);
  });

  app.get('/reports/export/not-paid.pdf', (c) => {
    const today = manilaToday();
    const rows = utangReport(orm).map((o) => [
      o.id,
      o.customerName,
      o.phone,
      fixed(o.balanceCentavos, 2),
    ]);
    const columns: PdfColumn[] = [
      { header: 'Order #', width: 10 },
      { header: 'Customer', width: 40 },
      { header: 'Phone', width: 20 },
      { header: 'Balance (PHP)', width: 16, align: 'right' },
    ];
    return pdf(c, `not-paid-${today}`, 'Not paid', `As of ${today}`, columns, rows);
  });

  return app;
}
