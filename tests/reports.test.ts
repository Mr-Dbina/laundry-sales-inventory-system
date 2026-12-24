import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OWNER_PASSWORD, setupApp, STAFF_PASSWORD } from './helpers';

let t: Awaited<ReturnType<typeof setupApp>>;
let owner: string;
let staff: string; // default staff: analytics.view off

beforeEach(async () => {
  t = await setupApp();
  owner = await t.login('admin', OWNER_PASSWORD);
  staff = await t.login('maria', STAFF_PASSWORD);
});
afterEach(() => t.cleanup());

const json = async (res: Response) => (await res.json()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const get = async (path: string, cookie = owner) =>
  json(await t.request('GET', path, undefined, cookie));

/** Fixture order with an exact UTC created_at (service 1 snapshot). */
function order(
  createdAt: string,
  totalCentavos: number,
  o: { paid?: number; status?: string; name?: string } = {},
) {
  const r = t.db
    .prepare(
      `INSERT INTO orders (customer_name, service_id, service_name, includes_soap, weight_g, charged_weight_g,
         price_centavos_per_load, base_centavos, total_centavos, paid_centavos, status, created_by, created_at, updated_at, claimed_at)
       VALUES (?, 1, 'Wash, dry, fold + soap', 1, 7000, 7000, 12000, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .run(
      o.name ?? 'Maria',
      totalCentavos,
      totalCentavos,
      o.paid ?? 0,
      o.status ?? 'received',
      createdAt,
      createdAt,
      o.status === 'claimed' ? createdAt : null,
    );
  return Number(r.lastInsertRowid);
}
function payment(orderId: number, amount: number, method: 'cash' | 'gcash', paidAt: string) {
  t.db
    .prepare(
      `INSERT INTO payments (order_id, amount_centavos, method, paid_at, recorded_by, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
    )
    .run(orderId, amount, method, paidAt, paidAt);
}

describe('auth on analytics, reports, settings', () => {
  const analytics = [
    '/analytics/summary',
    '/analytics/series?period=week',
    '/reports/sales-by-service',
    '/reports/payments-by-method',
    '/reports/general',
    '/reports/utang',
    '/reports/status-counts',
    '/reports/export/orders.csv',
    '/reports/export/payments.csv',
  ];
  it.each(analytics)(
    'GET %s: 401 anonymous, 403 staff without analytics.view, 200 owner',
    async (p) => {
      expect((await t.request('GET', p)).status).toBe(401);
      expect((await t.request('GET', p, undefined, staff)).status).toBe(403);
      expect((await t.request('GET', p, undefined, owner)).status).toBe(200);
    },
  );

  it('staff granted analytics.view can read reports', async () => {
    t.setPermissions({ 'analytics.view': true });
    expect((await t.request('GET', '/analytics/summary', undefined, staff)).status).toBe(200);
  });

  it.each([['GET'], ['PATCH']])('%s /settings is owner only', async (m) => {
    const body = m === 'PATCH' ? { 'shop.name': 'X' } : undefined;
    expect((await t.request(m, '/settings', body)).status).toBe(401);
    expect((await t.request(m, '/settings', body, staff)).status).toBe(403);
  });
});

describe('analytics (API-24, API-25)', () => {
  it('summary returns today KPIs in Manila time', async () => {
    const a = order('2026-12-14T16:30:00.000Z', 84000, { paid: 30000 }); // Dec 15 00:30
    order('2026-12-15T15:59:00.000Z', 90000); // Dec 15 23:59
    order('2026-12-15T16:00:00.000Z', 50000); // Dec 16 00:00
    order('2026-12-10T02:00:00.000Z', 70000, { paid: 70000, status: 'claimed' });
    payment(a, 30000, 'cash', '2026-12-15T03:00:00.000Z');
    t.db
      .prepare(
        `INSERT INTO inventory_items (name, unit, quantity_milli, low_stock_threshold_milli, is_active, created_at, updated_at)
       VALUES ('Low', 'kg', 1000, 1000, 1, 'x', 'x'), ('Ok', 'kg', 5000, 1000, 1, 'x', 'x'), ('Gone', 'kg', 0, 1000, 0, 'x', 'x')`,
      )
      .run();

    const { data } = await get('/analytics/summary?date=2026-12-15');
    expect(data).toMatchObject({
      date: '2026-12-15',
      salesTodayCentavos: 174000,
      ordersToday: 2,
      customersToday: 1, // Maria twice
      unpaid: { count: 3 },
      paid: { count: 1, orders: [{ balanceCentavos: 0 }] },
      unclaimed: { count: 3 },
      claimed: { count: 1, orders: [{ totalCentavos: 70000, status: 'claimed' }] },
      lowStockCount: 1,
    });
    // Newest first; the partly paid order counts as unpaid.
    expect(data.unpaid.orders.map((o: { balanceCentavos: number }) => o.balanceCentavos)).toEqual([
      50000, 90000, 54000,
    ]);
    expect(data.unclaimed.orders[0].createdAt).toBe('2026-12-15T16:00:00.000Z');
    expect(
      (await t.request('GET', '/analytics/summary?date=2026-13-01', undefined, owner)).status,
    ).toBe(400);
  });

  it('customersToday counts each name once, ignoring case and spaces, for the Manila day', async () => {
    order('2026-12-14T16:00:00.000Z', 1000, { name: 'Maria' }); // Dec 15 00:00
    order('2026-12-15T02:00:00.000Z', 1000, { name: ' maria ' });
    order('2026-12-15T15:59:00.000Z', 1000, { name: 'Jose' }); // Dec 15 23:59
    order('2026-12-15T16:00:00.000Z', 1000, { name: 'Anna' }); // Dec 16
    expect((await get('/analytics/summary?date=2026-12-15')).data.customersToday).toBe(2);
  });

  it('summary on an empty database is all zeros', async () => {
    const { data } = await get('/analytics/summary');
    expect(data).toMatchObject({
      salesTodayCentavos: 0,
      ordersToday: 0,
      customersToday: 0,
      lowStockCount: 0,
      unclaimed: { count: 0, orders: [] },
      claimed: { count: 0, orders: [] },
    });
  });

  it('TEST-21: 23:59 Manila stays on its day; 00:30 Manila moves to the next', async () => {
    order('2026-12-14T15:59:00.000Z', 10000); // Mon Dec 14 23:59 Manila (UTC still Dec 14)
    order('2026-12-14T16:30:00.000Z', 20000); // Tue Dec 15 00:30 Manila (UTC still Dec 14)
    order('2026-12-13T16:00:00.000Z', 40000); // Mon Dec 14 00:00 Manila (UTC Dec 13)
    const { data } = await get('/analytics/series?period=week&anchor=2026-12-14');
    expect(data.buckets.slice(0, 2)).toEqual([
      { key: '2026-12-14', label: 'Mon', salesCentavos: 50000, orders: 2 },
      { key: '2026-12-15', label: 'Tue', salesCentavos: 20000, orders: 1 },
    ]);
    expect((await get('/analytics/summary?date=2026-12-14')).data.salesTodayCentavos).toBe(50000);
    expect(
      (await get('/reports/sales-by-service?from=2026-12-15&to=2026-12-15')).data.rows[0]
        .salesCentavos,
    ).toBe(20000);
  });

  it('week series totals and delta vs previous week', async () => {
    order('2026-12-08T04:00:00.000Z', 40000); // previous week (Tue Dec 8)
    order('2026-12-16T04:00:00.000Z', 30000); // Wed
    order('2026-12-20T15:00:00.000Z', 30000); // Sun 23:00
    const { data } = await get('/analytics/series?period=week&anchor=2026-12-17');
    expect(data.buckets).toHaveLength(7);
    expect(data.buckets.map((b: { salesCentavos: number }) => b.salesCentavos)).toEqual([
      0, 0, 30000, 0, 0, 0, 30000,
    ]);
    expect(data).toMatchObject({
      totalSalesCentavos: 60000,
      totalOrders: 2,
      previousTotalSalesCentavos: 40000,
      deltaPercent: 50,
    });
  });

  it('month and year series, including an empty period', async () => {
    order('2027-02-28T10:00:00.000Z', 1000); // Feb 28 18:00 -> W4
    order('2027-02-28T16:30:00.000Z', 2000); // Mar 1 00:30 Manila -> not February
    const feb = (await get('/analytics/series?period=month&anchor=2027-02-01')).data;
    expect(feb.buckets.map((b: { salesCentavos: number }) => b.salesCentavos)).toEqual([
      0, 0, 0, 1000, 0,
    ]);
    expect(feb.deltaPercent).toBeNull();

    const year = (await get('/analytics/series?period=year&anchor=2027-05-05')).data;
    expect(year.buckets).toHaveLength(12);
    expect(year.buckets[1].salesCentavos).toBe(1000);
    expect(year.buckets[2].salesCentavos).toBe(2000);

    const empty = (await get('/analytics/series?period=year&anchor=2020-01-01')).data;
    expect(empty).toMatchObject({
      totalSalesCentavos: 0,
      totalOrders: 0,
      previousTotalSalesCentavos: 0,
      deltaPercent: null,
    });
    expect((await t.request('GET', '/analytics/series?period=day', undefined, owner)).status).toBe(
      400,
    );
  });
});

describe('reports (API-26 to API-29)', () => {
  it('sales by service and payments by method reflect only the range', async () => {
    const a = order('2026-12-15T02:00:00.000Z', 84000);
    const b = order('2026-12-16T02:00:00.000Z', 90000);
    order('2026-12-20T02:00:00.000Z', 99999);
    payment(a, 50000, 'cash', '2026-12-15T03:00:00.000Z');
    payment(b, 20000, 'gcash', '2026-12-16T03:00:00.000Z');
    payment(b, 10000, 'cash', '2026-12-20T03:00:00.000Z');

    const s = (await get('/reports/sales-by-service?from=2026-12-15&to=2026-12-16')).data;
    expect(s.rows).toEqual([
      { serviceName: 'Wash, dry, fold + soap', orders: 2, salesCentavos: 174000 },
    ]);
    const p = (await get('/reports/payments-by-method?from=2026-12-15&to=2026-12-16')).data;
    expect(p).toMatchObject({ cashCentavos: 50000, gcashCentavos: 20000, totalCentavos: 70000 });
    const none = (await get('/reports/payments-by-method?from=2025-01-01&to=2025-01-31')).data;
    expect(none).toMatchObject({ cashCentavos: 0, gcashCentavos: 0, totalCentavos: 0 });
    const bad = await t.request(
      'GET',
      '/reports/sales-by-service?from=2026-12-16&to=2026-12-15',
      undefined,
      owner,
    );
    expect(bad.status).toBe(400);
  });

  it('general lists each order in the range once, with its methods and total paid', async () => {
    order('2026-12-14T15:59:00.000Z', 100); // Dec 14 23:59 Manila: outside
    const a = order('2026-12-15T02:00:00.000Z', 30000, { paid: 30000, name: 'Ana' });
    payment(a, 10000, 'gcash', '2026-12-15T03:00:00.000Z');
    payment(a, 10000, 'cash', '2026-12-16T03:00:00.000Z');
    payment(a, 10000, 'cash', '2026-12-17T03:00:00.000Z');
    order('2026-12-15T03:00:00.000Z', 5000, { name: 'Ben' });
    const v = order('2026-12-15T04:00:00.000Z', 5000, { paid: 5000, name: 'Cora' });
    payment(v, 5000, 'cash', '2026-12-15T04:00:00.000Z');
    expect((await t.request('POST', `/orders/${v}/void`, undefined, owner)).status).toBe(200);
    const d = order('2026-12-15T05:00:00.000Z', 5000, { name: 'Deleted' });
    expect((await t.request('DELETE', `/orders/${d}`, undefined, owner)).status).toBe(200);

    const { data } = await get('/reports/general?from=2026-12-15&to=2026-12-15');
    const serviceName = 'Wash, dry, fold + soap';
    expect(data).toMatchObject([
      { customerName: 'Cora', serviceName, methods: [], paidCentavos: 0, voided: true },
      { customerName: 'Ben', serviceName, methods: [], paidCentavos: 0, voided: false },
      { customerName: 'Ana', methods: ['cash', 'gcash'], paidCentavos: 30000, voided: false },
    ]);
    expect(data[2].createdAt).toBe('2026-12-15T02:00:00.000Z');
  });

  it('utang is oldest first with ageDays; status counts cover every status', async () => {
    order('2026-12-17T02:00:00.000Z', 5000, { name: 'Newer' });
    order('2026-12-01T02:00:00.000Z', 8000, { paid: 3000, name: 'Older', status: 'claimed' });
    order('2026-12-05T02:00:00.000Z', 1000, { paid: 1000 });
    const u = (await get('/reports/utang')).data;
    expect(u.map((r: { customerName: string }) => r.customerName)).toEqual(['Older', 'Newer']);
    expect(u[0]).toMatchObject({ balanceCentavos: 5000 });
    expect(u[0].ageDays - u[1].ageDays).toBe(16);
    expect((await get('/reports/status-counts')).data).toEqual({
      received: 2,
      claimed: 1,
    });
  });
});

describe('CSV exports (API-30, API-31)', () => {
  it('TEST-22: BOM, CRLF, quoting, and formula injection neutralized', async () => {
    const id = order('2026-12-14T16:30:00.000Z', 88200, { name: "=CMD|' /C calc'!A0" });
    order('2026-12-15T02:00:00.000Z', 1000, { name: 'Cruz, "Ana"' });
    order('2026-12-15T03:00:00.000Z', 1000, { name: '+639171234567' });
    order('2026-12-15T04:00:00.000Z', 1000, { name: '-2+3' });
    order('2026-12-15T05:00:00.000Z', 1000, { name: '@SUM(A1)' });
    payment(id, 50000, 'gcash', '2026-12-15T01:00:00.000Z');

    const res = await t.request(
      'GET',
      '/reports/export/orders.csv?from=2026-12-15&to=2026-12-15',
      undefined,
      owner,
    );
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="orders-2026-12-15_2026-12-15.csv"',
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(text.startsWith('\uFEFFOrder #,')).toBe(true);
    const lines = text.slice(1).split('\r\n');
    expect(lines).toHaveLength(7); // header + 5 rows + trailing empty
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
    expect(lines[1]).toBe(
      `${id},2026-12-15 00:30,'=CMD|' /C calc'!A0,,"Wash, dry, fold + soap",882.00,0.00,882.00,received,`,
    );
    expect(lines[2]).toContain('"Cruz, ""Ana"""');
    expect(lines[3]).toContain(",'+639171234567,");
    expect(lines[4]).toContain(",'-2+3,");
    expect(lines[5]).toContain(",'@SUM(A1),");

    const pay = await t.request(
      'GET',
      '/reports/export/payments.csv?from=2026-12-15&to=2026-12-15',
      undefined,
      owner,
    );
    expect(pay.headers.get('content-disposition')).toBe(
      'attachment; filename="payments-2026-12-15_2026-12-15.csv"',
    );
    const ptext = await pay.text();
    expect(ptext.split('\r\n')[1]).toBe(
      `1,${id},2026-12-15 09:00,'=CMD|' /C calc'!A0,gcash,500.00,Owner`,
    );
  });

  it('an empty range exports only the header', async () => {
    const res = await t.request(
      'GET',
      '/reports/export/payments.csv?from=2020-01-01&to=2020-01-02',
      undefined,
      owner,
    );
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer());
    expect(text).toBe(
      '\uFEFFPayment #,Order #,Paid (Manila),Customer,Method,Amount (PHP),Recorded by\r\n',
    );
  });
});

describe('settings (API-32, API-33)', () => {
  it('reads all keys and updates validated keys with audit', async () => {
    const before = (await get('/settings')).data;
    expect(before).toMatchObject({
      'shop.name': 'My Laundry Shop',
      'shop.address': null,
      'app.theme_default': 'dark',
      'backup.last_status': null,
    });
    const res = await t.request(
      'PATCH',
      '/settings',
      { 'shop.name': ' Suds ', 'shop.phone': '0917', 'app.theme_default': 'light' },
      owner,
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({
      'shop.name': 'Suds',
      'shop.phone': '0917',
      'app.theme_default': 'light',
    });
    const audit = t.db.prepare(`SELECT action, entity_type AS e FROM audit_log`).all();
    expect(audit).toEqual([{ action: 'settings.updated', e: 'settings' }]);
  });

  it.each([
    [{ 'backup.last_status': 'ok' }],
    [{ 'shop.owner': 'x' }],
    [{ 'app.theme_default': 'blue' }],
    [{ 'shop.name': '' }],
    [{ 'shop.address': 'x'.repeat(201) }],
    [{}],
  ])('rejects %j with 400', async (body) => {
    expect((await t.request('PATCH', '/settings', body, owner)).status).toBe(400);
  });
});
