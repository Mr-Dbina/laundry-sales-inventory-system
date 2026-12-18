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

// Seeded by migration 0008: service 1 = "Wash, dry, fold + soap" at ₱120.00/kg.
const newOrder = (over: Record<string, unknown> = {}) => ({
  customerName: 'Maria Santos',
  customerPhone: '09171234567',
  serviceId: 1,
  weightG: 7350,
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
  it('TEST-5: prices 7.35 kg on the server and snapshots the service', async () => {
    const { res, body } = await create();
    expect(res.status).toBe(201);
    expect(body.data).toMatchObject({
      id: 1,
      customerName: 'Maria Santos',
      serviceName: 'Wash, dry, fold + soap',
      weightG: 7350,
      chargedWeightG: 7350,
      rateCentavosPerKg: 12000,
      baseCentavos: 88200,
      totalCentavos: 88200,
      paidCentavos: 0,
      balanceCentavos: 88200,
      paymentState: 'unpaid',
      status: 'received',
    });
    expect(t.db.prepare(`SELECT action FROM audit_log`).all()).toEqual([
      { action: 'order.created' },
    ]);
  });

  it('TEST-6: charges 7 kg below the minimum', async () => {
    const { body } = await create({ weightG: 5000 });
    expect(body.data).toMatchObject({ weightG: 5000, chargedWeightG: 7000, totalCentavos: 84000 });
  });

  it('TEST-7: ignores client-supplied price and rate', async () => {
    const { body } = await create({
      totalCentavos: 1,
      baseCentavos: 1,
      rateCentavosPerKg: 1,
      paidCentavos: 88200,
      status: 'claimed',
    });
    expect(body.data).toMatchObject({
      totalCentavos: 88200,
      rateCentavosPerKg: 12000,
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

  it('TEST-9: deducts mapped soap in the same transaction and logs movements', async () => {
    const now = new Date().toISOString();
    t.db
      .prepare(
        `INSERT INTO inventory_items (name, unit, quantity_milli, created_at, updated_at) VALUES
         ('Detergent', 'kg', 10000, ?, ?), ('Fabcon', 'L', 500, ?, ?)`,
      )
      .run(now, now, now, now);
    t.db
      .prepare(
        `INSERT INTO service_consumables (service_id, item_id, qty_milli) VALUES (1, 1, 2000), (1, 2, 750)`,
      )
      .run();
    const { body } = await create();
    expect(
      t.db.prepare(`SELECT name, quantity_milli AS q FROM inventory_items ORDER BY id`).all(),
    ).toEqual([
      { name: 'Detergent', q: 8000 },
      { name: 'Fabcon', q: -250 }, // A14: negative allowed, sale not blocked
    ]);
    const detail = await json(await t.request('GET', `/orders/${body.data.id}`, undefined, staff));
    expect(detail.data.movements).toMatchObject([
      { itemName: 'Detergent', deltaMilli: -2000 },
      { itemName: 'Fabcon', deltaMilli: -750 },
    ]);
  });

  it('TEST-10: saves with no soap mapping and deducts nothing', async () => {
    const { res } = await create({ serviceId: 4 });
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
    t.db.prepare(`INSERT INTO service_consumables VALUES (1, 1, 1000)`).run();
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
    ['weight 0', { weightG: 0 }],
    ['weight 5 g', { weightG: 5 }],
    ['weight 500 kg', { weightG: 500_000 }],
    ['fractional grams', { weightG: 7350.5 }],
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
    await t.request('PATCH', '/users/2', { permissions: { 'orders.create': false } }, owner);
    expect((await create()).res.status).toBe(403);
    expect((await t.request('POST', '/orders', newOrder())).status).toBe(401);
  });
});

describe('GET /orders and /orders/:id (API-17, API-19)', () => {
  it('searches by name prefix or #id, filters, paginates newest first', async () => {
    for (const name of ['Ana Reyes', 'Maria Cruz', 'maria lopez', 'Ben 50%'])
      await create({ customerName: name });
    await t.request('POST', '/orders/1/payments', { amountCentavos: 88200, method: 'cash' }, staff);
    await t.request('POST', '/orders/2/payments', { amountCentavos: 100, method: 'gcash' }, staff);
    await t.request('PATCH', '/orders/3/status', { status: 'washing' }, staff);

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
    expect((await list('status=washing')).items).toMatchObject([{ id: 3, status: 'washing' }]);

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
      { amountCentavos: -5000, reason: 'Fold not done' },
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
      baseCentavos: 88200,
      totalCentavos: 83200,
      paidCentavos: 20000,
      balanceCentavos: 63200,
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
  it('TEST-11: moves forward with audit, allows skips, rejects backward and repeats', async () => {
    await create();
    const move = (status: string) => t.request('PATCH', '/orders/1/status', { status }, staff);

    expect((await move('washing')).status).toBe(200);
    const stale = await move('washing'); // stale page / double tap
    expect(stale.status).toBe(409);
    expect((await json(stale)).error).toMatchObject({
      code: 'INVALID_TRANSITION',
      details: [{ currentStatus: 'washing' }],
    });
    expect((await move('received')).status).toBe(409);

    const claimed = await json(await move('claimed')); // skip over ready
    expect(claimed.data.status).toBe('claimed');
    expect(claimed.data.claimedAt).toEqual(expect.any(String));
    expect(claimed.data.balanceCentavos).toBe(88200); // claimed with utang is allowed
    expect((await move('ready')).status).toBe(409);
    expect((await move('void')).status).toBe(400);

    const audit = t.db
      .prepare(`SELECT details_json AS d FROM audit_log WHERE action = 'order.status_changed'`)
      .all() as { d: string }[];
    expect(audit.map((a) => JSON.parse(a.d))).toEqual([
      { old: 'received', new: 'washing' },
      { old: 'washing', new: 'claimed' },
    ]);
  });

  it('applies only one of two simultaneous identical transitions', async () => {
    await create();
    const results = await Promise.all(
      [1, 2].map(() => t.request('PATCH', '/orders/1/status', { status: 'ready' }, staff)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('requires orders.update_status', async () => {
    await create();
    await t.request('PATCH', '/users/2', { permissions: { 'orders.update_status': false } }, owner);
    expect(
      (await t.request('PATCH', '/orders/1/status', { status: 'washing' }, staff)).status,
    ).toBe(403);
  });
});

describe('POST /orders/:id/payments (API-23)', () => {
  const pay = (body: Record<string, unknown>, cookie = staff) =>
    t.request('POST', '/orders/1/payments', { method: 'cash', ...body }, cookie);

  beforeEach(async () => {
    await create({ weightG: 7000, serviceId: 6 }); // 7 kg × ₱100 = ₱700.00
    await t.request(
      'POST',
      '/orders/1/adjustments',
      { amountCentavos: -20000, reason: 'Promo' },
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
    await t.request('PATCH', '/users/2', { permissions: { 'payments.record': false } }, owner);
    expect((await pay({ amountCentavos: 100 })).status).toBe(403);
  });
});

describe('POST /orders/:id/adjustments (API-22)', () => {
  beforeEach(async () => {
    await create(); // ₱882.00
  });
  const adjust = (body: Record<string, unknown>, cookie = owner) =>
    t.request('POST', '/orders/1/adjustments', body, cookie);

  it('TEST-15: changes the total and logs the owner and reason', async () => {
    const res = await adjust({ amountCentavos: -5000, reason: ' Fold not done ' });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.data.adjustment).toMatchObject({
      amountCentavos: -5000,
      reason: 'Fold not done',
      createdBy: 1,
    });
    expect(body.data.order).toMatchObject({ totalCentavos: 83200, balanceCentavos: 83200 });
    expect(
      (await json(await adjust({ amountCentavos: 3000, reason: 'Extra drying' }))).data.order
        .totalCentavos,
    ).toBe(86200);
    const audit = t.db
      .prepare(
        `SELECT actor_id, details_json AS d FROM audit_log WHERE action = 'order.adjusted' ORDER BY id`,
      )
      .all() as { actor_id: number; d: string }[];
    expect(audit).toHaveLength(2);
    expect(audit[0]!.actor_id).toBe(1);
    expect(JSON.parse(audit[0]!.d)).toMatchObject({
      oldTotalCentavos: 88200,
      newTotalCentavos: 83200,
    });
  });

  it('TEST-16: rejects an adjustment that drops the total below paid', async () => {
    await t.request('POST', '/orders/1/payments', { amountCentavos: 80000, method: 'cash' }, staff);
    const res = await adjust({ amountCentavos: -8201, reason: 'Too much' });
    expect(res.status).toBe(409);
    expect((await json(res)).error.code).toBe('TOTAL_BELOW_PAID');
    expect((await adjust({ amountCentavos: -8200, reason: 'Exactly to paid' })).status).toBe(201);
    expect(
      t.db.prepare(`SELECT total_centavos AS t, paid_centavos AS p FROM orders`).get(),
    ).toEqual({
      t: 80000,
      p: 80000,
    });
  });

  it('rejects zero, missing reason, and staff', async () => {
    expect((await adjust({ amountCentavos: 0, reason: 'x' })).status).toBe(400);
    expect((await adjust({ amountCentavos: -100, reason: '  ' })).status).toBe(400);
    expect((await adjust({ amountCentavos: -100, reason: 'x' }, staff)).status).toBe(403);
    expect(count('order_adjustments')).toBe(0);
  });
});

describe('PATCH /orders/:id (API-21)', () => {
  beforeEach(async () => {
    await create();
  });
  const edit = (body: Record<string, unknown>, cookie = owner) =>
    t.request('PATCH', '/orders/1', body, cookie);

  it('recomputes base and total from the new service and weight, keeps adjustments, audits', async () => {
    await t.request(
      'POST',
      '/orders/1/adjustments',
      { amountCentavos: -1000, reason: 'Promo' },
      owner,
    );
    const res = await edit({ serviceId: 6, weightG: 9000 }); // 9 kg × ₱100
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({
      serviceId: 6,
      serviceName: 'Wash, dry (no soap)',
      rateCentavosPerKg: 10000,
      weightG: 9000,
      chargedWeightG: 9000,
      baseCentavos: 90000,
      totalCentavos: 89000,
    });
    const a = t.db
      .prepare(`SELECT details_json AS d FROM audit_log WHERE action = 'order.edited'`)
      .get() as { d: string };
    expect(JSON.parse(a.d)).toMatchObject({
      old: { serviceId: 1, weightG: 7350, totalCentavos: 87200 },
      new: { serviceId: 6, weightG: 9000, totalCentavos: 89000 },
    });
  });

  it('TEST-17: blocks the edit once any payment exists', async () => {
    await t.request('POST', '/orders/1/payments', { amountCentavos: 100, method: 'cash' }, staff);
    const res = await edit({ weightG: 8000 });
    expect(res.status).toBe(409);
    expect((await json(res)).error.code).toBe('ORDER_PAID');
    expect(t.db.prepare(`SELECT weight_g AS w FROM orders`).get()).toEqual({ w: 7350 });
  });

  it('rejects staff, empty edits, and inactive services; ignores client price fields', async () => {
    expect((await edit({ weightG: 8000 }, staff)).status).toBe(403);
    expect((await edit({})).status).toBe(400);
    t.db.prepare(`UPDATE services SET is_active = 0 WHERE id = 3`).run();
    expect((await edit({ serviceId: 3 })).status).toBe(404);
    const res = await json(await edit({ weightG: 8000, totalCentavos: 1 }));
    expect(res.data.totalCentavos).toBe(96000);
  });
});
