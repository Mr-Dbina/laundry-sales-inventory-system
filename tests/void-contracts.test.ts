import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../src/server/db/migrate';
import { customerPriceCentavos, isDropOff } from '../src/shared/pricing';
import { OWNER_PASSWORD, setupApp, STAFF_PASSWORD, pdfText } from './helpers';

// Service 13 = "Drop-off: standard wash" ₱220, 14 = "Drop-off: superwash" ₱235, 16 = self-service ₱160.
let t: Awaited<ReturnType<typeof setupApp>>;
let owner: string;
let staff: string;

beforeEach(async () => {
  t = await setupApp();
  owner = await t.login('admin', OWNER_PASSWORD);
  staff = await t.login('maria', STAFF_PASSWORD);
});
afterEach(() => t.cleanup());

const call = async (method: string, path: string, body?: unknown, cookie = owner) => {
  const res = await t.request(method, path, body, cookie);
  return { status: res.status, body: (await res.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const create = async (over: Record<string, unknown> = {}) =>
  (await call('POST', '/orders', { customerName: 'Aling Nena', serviceId: 13, ...over })).body.data;
const stock = () =>
  t.db.prepare('SELECT id, quantity_milli AS q FROM inventory_items ORDER BY id').all();
const pay = (id: number, amountCentavos: number) =>
  call('POST', `/orders/${id}/payments`, { amountCentavos, method: 'cash' });

describe('void order', () => {
  it('partial order: money goes to 0, stock stays deducted, reports show it as Owner', async () => {
    const { id } = await create();
    const sold = await create({ customerName: 'Ben' });
    await pay(id, 10000);
    await pay(sold.id, 5000);
    const before = stock();

    const res = await call('POST', `/orders/${id}/void`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      totalCentavos: 0,
      paidCentavos: 0,
      balanceCentavos: 0,
      paymentState: 'voided',
    });
    expect(stock()).toEqual(before);
    expect(before).not.toContainEqual({ id: 1, q: 0 }); // something was deducted

    const sales = (await call('GET', '/reports/sales-by-service')).body.data;
    expect(sales).toMatchObject({
      voidedOrders: 1,
      rows: [{ serviceName: 'Drop-off: standard wash', orders: 1, salesCentavos: 22000 }],
    });
    expect((await call('GET', '/reports/payments-by-method')).body.data.totalCentavos).toBe(5000);
    const utang = (await call('GET', '/reports/utang')).body.data;
    expect(utang.map((o: { id: number }) => o.id)).toEqual([sold.id]);
    const sum = (await call('GET', '/analytics/summary')).body.data;
    expect(sum).toMatchObject({
      salesTodayCentavos: 22000,
      ordersToday: 1,
      customersToday: 1,
      unpaid: { count: 1 },
      paid: { count: 0 },
    });
    const series = (await call('GET', '/analytics/series')).body.data;
    expect(series).toMatchObject({ totalSalesCentavos: 22000, totalOrders: 1 });

    const ids = async (state: string) =>
      (await call('GET', `/orders?paymentState=${state}`)).body.data.items.map(
        (o: { id: number }) => o.id,
      );
    expect(await ids('voided')).toEqual([id]);
    expect(await ids('paid')).toEqual([]);
    expect(await ids('unpaid')).toEqual([]);
    expect(await ids('partial')).toEqual([sold.id]);

    const orders = await pdfText(
      await t.request('GET', '/reports/export/orders.pdf', undefined, owner),
    );
    expect(orders).toMatch(/Aling Nena\n+Owner\n0\.00\n0\.00\n0\.00/);
    const pays = await pdfText(
      await t.request('GET', '/reports/export/payments.pdf', undefined, owner),
    );
    expect(pays).not.toContain('Aling Nena');
  });

  it('works on a paid order, once, then locks its money but not its status', async () => {
    const { id } = await create();
    await pay(id, 22000);
    expect((await call('POST', `/orders/${id}/void`)).status).toBe(200);
    for (const res of [
      await call('POST', `/orders/${id}/void`),
      await pay(id, 100),
      await call('POST', `/orders/${id}/adjustments`, { direction: 'add', amountCentavos: 100 }),
      await call('PATCH', `/orders/${id}`, { loads: 2 }),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ORDER_VOIDED');
    }
    const claimed = await call('PATCH', `/orders/${id}/status`, { status: 'claimed' });
    expect(claimed.body.data).toMatchObject({ status: 'claimed', paymentState: 'voided' });
    const audit = t.db
      .prepare(`SELECT details_json FROM audit_log WHERE action = 'order.voided'`)
      .pluck()
      .all() as string[];
    expect(audit.map((d) => JSON.parse(d))).toEqual([
      { oldTotalCentavos: 22000, oldPaidCentavos: 22000 },
    ]);
  });
});

describe('delete order', () => {
  it('is soft: gone from lists, detail and reports; rows and stock stay', async () => {
    const { id } = await create();
    await pay(id, 10000);
    const before = stock();
    expect((await call('DELETE', `/orders/${id}`)).status).toBe(200);
    expect((await call('GET', `/orders/${id}`)).status).toBe(404);
    expect((await call('DELETE', `/orders/${id}`)).status).toBe(404);
    expect((await pay(id, 100)).status).toBe(404);
    expect((await call('GET', '/orders')).body.data.total).toBe(0);
    expect((await call('GET', '/reports/utang')).body.data).toEqual([]);
    expect((await call('GET', '/reports/sales-by-service')).body.data).toMatchObject({
      rows: [],
      voidedOrders: 0,
    });
    expect((await call('GET', '/reports/payments-by-method')).body.data.totalCentavos).toBe(0);
    expect((await call('GET', '/reports/status-counts')).body.data.received).toBe(0);
    expect((await call('GET', '/analytics/summary')).body.data).toMatchObject({
      ordersToday: 0,
      unpaid: { count: 0 },
      unclaimed: { count: 0 },
    });
    expect(stock()).toEqual(before);
    expect(t.db.prepare('SELECT count(*) FROM orders').pluck().get()).toBe(1);
    expect(t.db.prepare('SELECT count(*) FROM payments').pluck().get()).toBe(1);
  });
});

describe('contracts', () => {
  const acme = {
    customerName: 'Acme Office',
    prices: [{ serviceId: 13, priceCentavos: 18000 }],
  };

  it('prices drop-off for the matching customer only; others and self-service pay shop price', async () => {
    expect((await call('POST', '/contracts', acme)).status).toBe(201);
    expect((await call('GET', '/contracts', undefined, staff)).body.data).toMatchObject([acme]);
    const price = async (customerName: string, serviceId: number) =>
      (await create({ customerName, serviceId, loads: 2 })).totalCentavos;
    expect(await price('  acme   OFFICE ', 13)).toBe(36000);
    expect(await price('Acme Office', 14)).toBe(47000); // no contract price for this service
    expect(await price('Acme Office', 16)).toBe(32000); // self-service
    expect(await price('Acme', 13)).toBe(44000);
  });

  it('editing or removing a contract keeps past order prices', async () => {
    const { id } = (await call('POST', '/contracts', acme)).body.data;
    const old = await create({ customerName: 'Acme Office' });
    const put = await call('PUT', `/contracts/${id}`, {
      ...acme,
      prices: [{ serviceId: 14, priceCentavos: 20000 }],
    });
    expect(put.body.data.prices).toEqual([{ serviceId: 14, priceCentavos: 20000 }]);
    // Edit order: same service keeps its price, a switched one uses the contract.
    const more = await call('PATCH', `/orders/${old.id}`, { loads: 2 });
    expect(more.body.data.totalCentavos).toBe(36000);
    const other = await call('PATCH', `/orders/${old.id}`, { serviceId: 14 });
    expect(other.body.data.totalCentavos).toBe(40000);

    expect((await call('DELETE', `/contracts/${id}`)).status).toBe(200);
    expect((await call('DELETE', `/contracts/${id}`)).status).toBe(404);
    expect((await call('GET', '/contracts')).body.data).toEqual([]);
    expect((await call('GET', `/orders/${old.id}`)).body.data.order.totalCentavos).toBe(40000);
    expect((await create({ customerName: 'Acme Office' })).totalCentavos).toBe(22000);
    expect((await call('POST', '/contracts', acme)).status).toBe(201); // name is free again
  });

  it('rejects self-service, zero or missing prices, unknown services, and a second contract', async () => {
    const post = async (over: object) =>
      (await call('POST', '/contracts', { ...acme, ...over })).status;
    expect(await post({ prices: [{ serviceId: 16, priceCentavos: 100 }] })).toBe(400);
    expect(await post({ prices: [{ serviceId: 13, priceCentavos: 0 }] })).toBe(400);
    expect(await post({ prices: [] })).toBe(400);
    expect(await post({ prices: [{ serviceId: 999, priceCentavos: 100 }] })).toBe(404);
    expect(await post({ customerName: ' ' })).toBe(400);
    expect(await post({})).toBe(201);
    expect(await post({ customerName: 'ACME  office' })).toBe(409);
  });

  it('drop-off is read from the service name', () => {
    expect(isDropOff('Drop-off: standard wash')).toBe(true);
    expect(isDropOff('Self-service: wash + soap')).toBe(false);
    const c = [{ id: 1, ...acme }];
    const s = { id: 13, name: 'Self-service: wash', pricePerLoadCentavos: 8000 };
    expect(customerPriceCentavos(s, 'Acme Office', c)).toBe(8000);
  });
});

describe('migration 0019', () => {
  it('keeps every order; rollback restores the money of a voided order', async () => {
    const { id } = await create();
    await call('POST', `/orders/${id}/adjustments`, { direction: 'deduct', amountCentavos: 2000 });
    await pay(id, 10000);
    await call('POST', `/orders/${id}/void`);
    migrateDown(t.db, 1);
    const row = () =>
      t.db.prepare('SELECT total_centavos AS total, paid_centavos AS paid FROM orders').all();
    expect(row()).toEqual([{ total: 20000, paid: 10000 }]);
    expect(migrateUp(t.db)).toEqual(['0019_void_delete_contracts']);
    expect(row()).toEqual([{ total: 20000, paid: 10000 }]);
  });
});
