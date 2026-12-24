import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OWNER_PASSWORD, setupApp, STAFF_PASSWORD } from './helpers';

let t: Awaited<ReturnType<typeof setupApp>>;
let owner: string;
let staff: string;

beforeEach(async () => {
  t = await setupApp();
  owner = await t.login('admin', OWNER_PASSWORD);
  staff = await t.login('maria', STAFF_PASSWORD);
});
afterEach(() => t.cleanup());

// Seeded by migration 0011: service 13 = "Drop-off: standard wash" at ₱220.00/load; 4 loads = ₱880.00.
// Add-ons: 1 Liquid detergent ₱15, 2 Fabcon ₱15, 3 Zonrox ₱15, 6 Dryer extension ₱25 (0017).
const newOrder = (over: Record<string, unknown> = {}) => ({
  customerName: 'Maria Santos',
  customerPhone: '09171234567',
  serviceId: 13,
  loads: 4,
  clientRequestId: randomUUID(),
  ...over,
});

async function create(over: Record<string, unknown> = {}, cookie = staff) {
  const res = await t.request('POST', '/orders', newOrder(over), cookie);
  return { res, body: await res.json() };
}
const count = (table: string) =>
  (t.db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
const json = async (res: Response) => (await res.json()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('POST /orders (API-18)', () => {
  it('TEST-5: prices 4 loads on the server, stores 8 kg per load, snapshots the service', async () => {
    const { res, body } = await create();
    expect(res.status).toBe(201);
    expect(body.data).toMatchObject({
      id: 1,
      customerName: 'Maria Santos',
      serviceName: 'Drop-off: standard wash',
      loads: 4,
      pricePerLoadCentavos: 22000,
      baseCentavos: 88000,
      totalCentavos: 88000,
      paidCentavos: 0,
      balanceCentavos: 88000,
      paymentState: 'unpaid',
      status: 'received',
    });
    expect(body.data).not.toHaveProperty('weightG');
    expect(t.db.prepare(`SELECT weight_g AS w FROM orders`).get()).toEqual({ w: 32000 });
    expect(t.db.prepare(`SELECT action FROM audit_log`).all()).toEqual([
      { action: 'order.created' },
    ]);
  });

  it('rejects liquid detergent and fabcon on drop-off (already included)', async () => {
    for (const addonId of [1, 2]) {
      const { res } = await create({ addons: [{ addonId, qty: 1 }] });
      expect(res.status).toBe(400);
    }
    expect(count('orders')).toBe(0);
  });

  it('TEST-6: adds add-ons at price × qty and snapshots them', async () => {
    const { res, body } = await create({
      serviceId: 16, // Self-service: wash + dry, ₱160.00/load
      loads: 2,
      addons: [
        { addonId: 1, qty: 2 },
        { addonId: 6, qty: 1 },
      ],
    });
    expect(res.status).toBe(201);
    expect(body.data).toMatchObject({ loads: 2, baseCentavos: 37500, totalCentavos: 37500 });
    const detail = await json(await t.request('GET', `/orders/${body.data.id}`, undefined, staff));
    expect(detail.data.addons).toEqual([
      { addonId: 6, addonName: 'Dryer extension', priceCentavos: 2500, qty: 1 },
      { addonId: 1, addonName: 'Liquid detergent', priceCentavos: 1500, qty: 2 },
    ]);
  });

  it('rejects unknown or inactive add-ons and saves nothing', async () => {
    t.db.prepare(`UPDATE addons SET is_active = 0 WHERE id = 3`).run();
    for (const addonId of [3, 99]) {
      const { res, body } = await create({ addons: [{ addonId, qty: 1 }] });
      expect(res.status).toBe(404);
      expect(body.error.code).toBe('ADDON_NOT_FOUND');
    }
    expect(count('orders')).toBe(0);
  });

  it('TEST-7: ignores client-supplied price and rate', async () => {
    const { body } = await create({
      totalCentavos: 1,
      baseCentavos: 1,
      pricePerLoadCentavos: 1,
      paidCentavos: 88000,
      status: 'claimed',
    });
    expect(body.data).toMatchObject({
      totalCentavos: 88000,
      pricePerLoadCentavos: 22000,
      paidCentavos: 0,
      status: 'received',
    });
  });

  it('TEST-8: rejects a duplicate clientRequestId and keeps one order', async () => {
    const id = randomUUID();
    expect((await create({ clientRequestId: id })).res.status).toBe(201);
    const dup = await create({ clientRequestId: id, customerName: 'Other' });
    expect(dup.res.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'DUPLICATE_REQUEST', details: [{ orderId: 1 }] });
    expect(count('orders')).toBe(1);
  });

  it('TEST-9: deducts mapped soap per load in the same transaction and logs movements', async () => {
    const now = new Date().toISOString();
    t.db
      .prepare(
        `INSERT INTO inventory_items (name, unit, quantity_milli, created_at, updated_at) VALUES
         ('Detergent', 'kg', 10000, ?, ?), ('Fabcon', 'L', 500, ?, ?)`,
      )
      .run(now, now, now, now);
    t.db
      .prepare(
        `INSERT INTO service_consumables (service_id, item_id, qty_milli) VALUES (13, 1, 2000), (13, 2, 750)`,
      )
      .run();
    await create(); // 4 loads
    expect(
      t.db.prepare(`SELECT name, quantity_milli AS q FROM inventory_items ORDER BY id`).all(),
    ).toEqual([
      { name: 'Detergent', q: 2000 },
      { name: 'Fabcon', q: -2500 }, // A14: negative allowed, sale not blocked
    ]);
    expect(
      t.db
        .prepare(`SELECT item_id AS i, delta_milli AS d FROM inventory_movements ORDER BY id`)
        .all(),
    ).toEqual([
      { i: 1, d: -8000 },
      { i: 2, d: -3000 },
    ]);
  });

  it('TEST-10: saves with no soap mapping and deducts nothing', async () => {
    const { res } = await create({ serviceId: 15 }); // Self-service: wash, no soap
    expect(res.status).toBe(201);
    expect(count('inventory_movements')).toBe(0);
  });

  it('rolls back the whole order if any write in the transaction fails', async () => {
    const now = new Date().toISOString();
    t.db
      .prepare(
        `INSERT INTO inventory_items (name, unit, created_at, updated_at) VALUES ('D', 'kg', ?, ?)`,
      )
      .run(now, now);
    t.db.prepare(`INSERT INTO service_consumables VALUES (13, 1, 1000)`).run();
    t.db.exec(
      `CREATE TEMP TRIGGER boom BEFORE INSERT ON inventory_movements BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    );
    const { res } = await create();
    expect(res.status).toBe(500);
    expect(count('orders')).toBe(0);
    expect(count('audit_log')).toBe(0);
    expect(t.db.prepare(`SELECT quantity_milli AS q FROM inventory_items`).get()).toEqual({ q: 0 });
  });

  it.each([
    ['blank name', { customerName: '   ' }],
    ['loads 0', { loads: 0 }],
    ['loads 51', { loads: 51 }],
    ['add-on qty 0', { addons: [{ addonId: 1, qty: 0 }] }],
    [
      'same add-on twice',
      {
        addons: [
          { addonId: 1, qty: 1 },
          { addonId: 1, qty: 2 },
        ],
      },
    ],
    ['missing service', { serviceId: undefined }],
    ['non-uuid request id', { clientRequestId: 'abc' }],
  ])('rejects %s with 400', async (_, over) => {
    const { res, body } = await create(over);
    expect(res.status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects unknown and inactive services with 404', async () => {
    expect((await create({ serviceId: 99 })).res.status).toBe(404);
    t.db.prepare(`UPDATE services SET is_active = 0 WHERE id = 2`).run();
    const { res, body } = await create({ serviceId: 2 });
    expect(res.status).toBe(404);
    expect(body.error.code).toBe('SERVICE_NOT_FOUND');
  });

  it('requires orders.create', async () => {
    t.setPermissions({ 'orders.create': false });
    expect((await create()).res.status).toBe(403);
    expect((await t.request('POST', '/orders', newOrder())).status).toBe(401);
  });
});

describe('GET /orders and /orders/:id (API-17, API-19)', () => {
  it('searches by name prefix or #id, filters, paginates newest first', async () => {
    for (const name of ['Ana Reyes', 'Maria Cruz', 'maria lopez', 'Ben 50%'])
      await create({ customerName: name });
    await t.request('POST', '/orders/1/payments', { amountCentavos: 88000, method: 'cash' }, staff);
    await t.request('POST', '/orders/2/payments', { amountCentavos: 100, method: 'gcash' }, staff);
    await t.request('PATCH', '/orders/3/status', { status: 'claimed' }, staff);

    const list = async (qs: string) =>
      (await json(await t.request('GET', `/orders?${qs}`, undefined, staff))).data;

    const maria = await list('q=MAR');
    expect(maria.items.map((o: { customerName: string }) => o.customerName)).toEqual([
      'maria lopez',
      'Maria Cruz',
    ]);
    expect((await list('q=%25')).total).toBe(0); // LIKE wildcard is escaped
    expect((await list('q=Ben%2050%25')).total).toBe(1);
    expect((await list('q=%232')).items).toMatchObject([{ id: 2 }]);
    expect((await list('paymentState=paid')).items).toMatchObject([{ id: 1 }]);
    expect((await list('paymentState=partial')).items).toMatchObject([{ id: 2 }]);
    expect((await list('paymentState=unpaid')).total).toBe(2);
    expect((await list('status=claimed')).items).toMatchObject([{ id: 3, status: 'claimed' }]);
    expect((await list('status=received')).total).toBe(3);

    const page = await list('limit=3&page=2');
    expect(page).toMatchObject({ page: 2, limit: 3, total: 4, totalPages: 2 });
    expect(page.items).toMatchObject([{ id: 1 }]);
    expect((await t.request('GET', '/orders?limit=101', undefined, staff)).status).toBe(400);
  });

  it('filters by Manila day boundaries', async () => {
    await create();
    await create();
    const set = t.db.prepare(`UPDATE orders SET created_at = ? WHERE id = ?`);
    set.run('2026-12-13T16:30:00.000Z', 1); // Dec 14, 00:30 Manila
    set.run('2026-12-13T15:59:00.000Z', 2); // Dec 13, 23:59 Manila
    const res = await json(
      await t.request('GET', '/orders?from=2026-12-14&to=2026-12-14', undefined, staff),
    );
    expect(res.data.items).toMatchObject([{ id: 1 }]);
    const bad = await t.request('GET', '/orders?from=2026-12-15&to=2026-12-14', undefined, staff);
    expect(bad.status).toBe(400);
  });

  it('returns detail with payments, adjustments, and names; 404 when missing', async () => {
    await create();
    await t.request(
      'POST',
      '/orders/1/adjustments',
      { direction: 'deduct', amountCentavos: 5000, reason: 'Fold not done' },
      owner,
    );
    await t.request(
      'POST',
      '/orders/1/payments',
      { amountCentavos: 20000, method: 'gcash' },
      staff,
    );
    const d = (await json(await t.request('GET', '/orders/1', undefined, staff))).data;
    expect(d.order).toMatchObject({
      baseCentavos: 88000,
      totalCentavos: 83000,
      paidCentavos: 20000,
      balanceCentavos: 63000,
      paymentState: 'partial',
      createdByName: 'Maria',
    });
    expect(d.adjustments).toMatchObject([
      { amountCentavos: -5000, reason: 'Fold not done', createdByName: 'Owner' },
    ]);
    expect(d.payments).toMatchObject([
      { amountCentavos: 20000, method: 'gcash', recordedByName: 'Maria' },
    ]);
    expect((await t.request('GET', '/orders/99', undefined, staff)).status).toBe(404);
    expect((await t.request('GET', '/orders/1')).status).toBe(401);
  });
});

describe('PATCH /orders/:id/status (API-20)', () => {
  it('TEST-11: claims once with audit, rejects backward, repeats and old statuses', async () => {
    await create();
    const move = (status: string) => t.request('PATCH', '/orders/1/status', { status }, staff);

    expect((await move('washing')).status).toBe(400);
    expect((await move('ready')).status).toBe(400);
    const claimed = await json(await move('claimed'));
    expect(claimed.data.status).toBe('claimed');
    expect(claimed.data.claimedAt).toEqual(expect.any(String));
    expect(claimed.data.balanceCentavos).toBe(88000); // claimed with utang is allowed

    const stale = await move('claimed'); // stale page / double tap
    expect(stale.status).toBe(409);
    expect((await json(stale)).error).toMatchObject({
      code: 'INVALID_TRANSITION',
      message: 'This order is already claimed.',
      details: [{ currentStatus: 'claimed' }],
    });
    expect((await move('received')).status).toBe(409);
    expect((await move('void')).status).toBe(400);

    const audit = t.db
      .prepare(`SELECT details_json AS d FROM audit_log WHERE action = 'order.status_changed'`)
      .all() as { d: string }[];
    expect(audit.map((a) => JSON.parse(a.d))).toEqual([{ old: 'received', new: 'claimed' }]);
  });

  it('applies only one of two simultaneous identical transitions', async () => {
    await create();
    const results = await Promise.all(
      [1, 2].map(() => t.request('PATCH', '/orders/1/status', { status: 'claimed' }, staff)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('requires orders.update_status', async () => {
    await create();
    t.setPermissions({ 'orders.update_status': false });
    expect(
      (await t.request('PATCH', '/orders/1/status', { status: 'claimed' }, staff)).status,
    ).toBe(403);
  });
});

describe('POST /orders/:id/payments (API-23)', () => {
  const pay = (body: Record<string, unknown>, cookie = staff) =>
    t.request('POST', '/orders/1/payments', { method: 'cash', ...body }, cookie);

  beforeEach(async () => {
    await create({ serviceId: 18, loads: 4 }); // 4 × ₱175 = ₱700.00
    await t.request(
      'POST',
      '/orders/1/adjustments',
      { direction: 'deduct', amountCentavos: 20000, reason: 'Promo' },
      owner,
    ); // ₱500
  });

  it('TEST-12: ₱200 cash on ₱500 leaves ₱300 and Partial; full payment makes Paid', async () => {
    const res = await pay({ amountCentavos: 20000 });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.data.payment).toMatchObject({ amountCentavos: 20000, method: 'cash' });
    expect(body.data.order).toMatchObject({
      totalCentavos: 50000,
      paidCentavos: 20000,
      balanceCentavos: 30000,
      paymentState: 'partial',
    });
    const full = await json(await pay({ amountCentavos: 30000, method: 'gcash' }));
    expect(full.data.order).toMatchObject({ balanceCentavos: 0, paymentState: 'paid' });
    expect(count('payments')).toBe(2);
    expect(
      t.db.prepare(`SELECT count(*) AS n FROM audit_log WHERE action = 'payment.recorded'`).get(),
    ).toEqual({ n: 2 });
  });

  it('TEST-13: rejects overpayment with the remaining balance', async () => {
    await pay({ amountCentavos: 20000 });
    const res = await pay({ amountCentavos: 30001 });
    expect(res.status).toBe(409);
    expect((await json(res)).error).toMatchObject({
      code: 'OVERPAYMENT',
      message: 'Amount is more than the remaining balance of ₱300.00.',
      details: [{ balanceCentavos: 30000 }],
    });
    expect(t.db.prepare(`SELECT paid_centavos AS p FROM orders`).get()).toEqual({ p: 20000 });
  });

  it('TEST-14: rejects a duplicate payment request', async () => {
    const clientRequestId = randomUUID();
    expect((await pay({ amountCentavos: 10000, clientRequestId })).status).toBe(201);
    const dup = await pay({ amountCentavos: 10000, clientRequestId });
    expect(dup.status).toBe(409);
    expect((await json(dup)).error.code).toBe('DUPLICATE_REQUEST');
    expect(count('payments')).toBe(1);
    expect(t.db.prepare(`SELECT paid_centavos AS p FROM orders`).get()).toEqual({ p: 10000 });
  });

  it('validates amount, method, and paidAt; requires payments.record', async () => {
    for (const body of [
      { amountCentavos: 0 },
      { amountCentavos: -100 },
      { amountCentavos: 10.5 },
      { amountCentavos: 100, method: 'card' },
      { amountCentavos: 100, paidAt: '2999-01-01T00:00:00Z' },
    ])
      expect((await pay(body)).status, JSON.stringify(body)).toBe(400);
    const back = await json(
      await pay({ amountCentavos: 100, paidAt: '2026-12-14T09:00:00+08:00' }),
    );
    expect(back.data.payment.paidAt).toBe('2026-12-14T01:00:00.000Z');
    expect(
      (await t.request('POST', '/orders/99/payments', { amountCentavos: 1, method: 'cash' }, staff))
        .status,
    ).toBe(404);
    t.setPermissions({ 'payments.record': false });
    expect((await pay({ amountCentavos: 100 })).status).toBe(403);
  });
});

describe('POST /orders/:id/adjustments (API-22)', () => {
  beforeEach(async () => {
    await create(); // ₱880.00
  });
  const adjust = (body: Record<string, unknown>, cookie = owner) =>
    t.request('POST', '/orders/1/adjustments', body, cookie);

  it('TEST-15: changes the total and logs the owner and reason', async () => {
    const res = await adjust({
      direction: 'deduct',
      amountCentavos: 5000,
      reason: ' Fold not done ',
    });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.data.adjustment).toMatchObject({
      amountCentavos: -5000,
      reason: 'Fold not done',
      createdBy: 1,
    });
    expect(body.data.order).toMatchObject({ totalCentavos: 83000, balanceCentavos: 83000 });
    expect(
      (await json(await adjust({ direction: 'add', amountCentavos: 3000, reason: 'Extra drying' })))
        .data.order.totalCentavos,
    ).toBe(86000);
    const audit = t.db
      .prepare(
        `SELECT actor_id, details_json AS d FROM audit_log WHERE action = 'order.adjusted' ORDER BY id`,
      )
      .all() as { actor_id: number; d: string }[];
    expect(audit).toHaveLength(2);
    expect(audit[0]!.actor_id).toBe(1);
    expect(JSON.parse(audit[0]!.d)).toMatchObject({
      oldTotalCentavos: 88000,
      newTotalCentavos: 83000,
    });
  });

  it('TEST-16: rejects an adjustment that drops the total below paid', async () => {
    await t.request('POST', '/orders/1/payments', { amountCentavos: 80000, method: 'cash' }, staff);
    const res = await adjust({ direction: 'deduct', amountCentavos: 8001, reason: 'Too much' });
    expect(res.status).toBe(409);
    expect((await json(res)).error.code).toBe('TOTAL_BELOW_PAID');
    expect(
      (await adjust({ direction: 'deduct', amountCentavos: 8000, reason: 'Exactly to paid' }))
        .status,
    ).toBe(201);
    expect(
      t.db.prepare(`SELECT total_centavos AS t, paid_centavos AS p FROM orders`).get(),
    ).toEqual({
      t: 80000,
      p: 80000,
    });
  });

  it('rejects zero, negative numbers, a missing direction, and staff', async () => {
    expect((await adjust({ direction: 'deduct', amountCentavos: -100 })).status).toBe(400);
    expect((await adjust({ amountCentavos: 100 })).status).toBe(400);
    expect((await adjust({ direction: 'add', amountCentavos: 0, reason: 'x' })).status).toBe(400);
    expect(
      (await adjust({ direction: 'deduct', amountCentavos: 100, reason: 'x' }, staff)).status,
    ).toBe(403);
    expect(count('order_adjustments')).toBe(0);
  });

  it('accepts a blank or missing reason', async () => {
    expect((await adjust({ direction: 'deduct', amountCentavos: 100, reason: '  ' })).status).toBe(
      201,
    );
    expect((await adjust({ direction: 'deduct', amountCentavos: 100 })).status).toBe(201);
    expect(t.db.prepare(`SELECT reason FROM order_adjustments`).all()).toEqual([
      { reason: 'No reason given' },
      { reason: 'No reason given' },
    ]);
  });
});

describe('PATCH /orders/:id (API-21)', () => {
  beforeEach(async () => {
    await create();
  });
  const edit = (body: Record<string, unknown>, cookie = owner) =>
    t.request('PATCH', '/orders/1', body, cookie);

  it('recomputes base and total from the new service and loads, keeps adjustments, audits', async () => {
    await t.request(
      'POST',
      '/orders/1/adjustments',
      { direction: 'deduct', amountCentavos: 1000, reason: 'Promo' },
      owner,
    );
    const res = await edit({ serviceId: 16, loads: 2 }); // 2 × ₱160
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({
      serviceId: 16,
      serviceName: 'Self-service: wash + dry',
      pricePerLoadCentavos: 16000,
      loads: 2,
      baseCentavos: 32000,
      totalCentavos: 31000,
    });
    const a = t.db
      .prepare(`SELECT details_json AS d FROM audit_log WHERE action = 'order.edited'`)
      .get() as { d: string };
    expect(JSON.parse(a.d)).toMatchObject({
      old: { serviceId: 13, loads: 4, totalCentavos: 87000 },
      new: { serviceId: 16, loads: 2, totalCentavos: 31000 },
    });
    expect(t.db.prepare(`SELECT weight_g AS w FROM orders`).get()).toEqual({ w: 16000 });
  });

  it('TEST-17: blocks the edit once any payment exists', async () => {
    await t.request('POST', '/orders/1/payments', { amountCentavos: 100, method: 'cash' }, staff);
    const res = await edit({ loads: 5 });
    expect(res.status).toBe(409);
    expect((await json(res)).error.code).toBe('ORDER_PAID');
    expect(t.db.prepare(`SELECT loads FROM orders`).get()).toEqual({ loads: 4 });
  });

  it('rejects staff, empty edits, and inactive services; ignores client price fields', async () => {
    expect((await edit({ loads: 5 }, staff)).status).toBe(403);
    expect((await edit({})).status).toBe(400);
    t.db.prepare(`UPDATE services SET is_active = 0 WHERE id = 3`).run();
    expect((await edit({ serviceId: 3 })).status).toBe(404);
    const res = await json(await edit({ loads: 5, totalCentavos: 1 }));
    expect(res.data.totalCentavos).toBe(110000);
  });

  it('replaces add-ons; ones already on the order keep their sale price', async () => {
    let res = await json(await edit({ addons: [{ addonId: 3, qty: 2 }] }));
    expect(res.data.totalCentavos).toBe(91000);
    t.db.prepare(`UPDATE addons SET is_active = 0, price_centavos = 9900 WHERE id = 3`).run();
    res = await json(await edit({ addons: [{ addonId: 3, qty: 1 }] }));
    expect(res.data.totalCentavos).toBe(89500); // snapshot ₱15, not ₱99
    expect((await edit({ addons: [{ addonId: 2, qty: 1 }] })).status).toBe(400); // fabcon: drop-off
    expect((await edit({ addons: [{ addonId: 6, qty: 1 }] })).status).toBe(200);
    expect(
      t.db.prepare(`SELECT addon_id AS id, qty FROM order_addons WHERE order_id = 1`).all(),
    ).toEqual([{ id: 6, qty: 1 }]);
    expect((await edit({ addons: [{ addonId: 3, qty: 1 }] })).status).toBe(404); // dropped, now inactive
    expect((await edit({ addons: [] })).status).toBe(200);
    expect(count('order_addons')).toBe(0);
  });
});
