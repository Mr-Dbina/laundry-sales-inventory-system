import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OWNER_PASSWORD, setupApp, STAFF_PASSWORD } from './helpers';

let t: Awaited<ReturnType<typeof setupApp>>;
let owner: string;
let staff: string; // default staff: inventory.view on, inventory.manage and analytics.view off

beforeEach(async () => {
  t = await setupApp();
  owner = await t.login('admin', OWNER_PASSWORD);
  staff = await t.login('maria', STAFF_PASSWORD);
});
afterEach(() => t.cleanup());

const json = async (res: Response) => (await res.json()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = async (method: string, path: string, body?: unknown, cookie = owner) => {
  const res = await t.request(method, path, body, cookie);
  return { status: res.status, body: await json(res) };
};
const actions = () =>
  (t.db.prepare(`SELECT action FROM audit_log ORDER BY id`).all() as { action: string }[]).map(
    (r) => r.action,
  );
const newItem = (over: Record<string, unknown> = {}) =>
  call('POST', '/inventory-items', {
    name: 'Detergent',
    lowStockThresholdMilli: 2000,
    ...over,
  });

describe('auth on every new catalog route', () => {
  const routes: [
    string,
    string,
    unknown,
    'owner' | 'inventory.view' | 'inventory.manage' | 'any',
  ][] = [
    ['GET', '/services', undefined, 'any'],
    ['POST', '/services', { name: 'X', pricePerLoadCentavos: 100 }, 'owner'],
    ['PATCH', '/services/13', { isActive: false }, 'owner'],
    ['PUT', '/services/13/consumables', { items: [] }, 'owner'],
    ['PUT', '/addons/1/consumables', { items: [] }, 'owner'],
    ['GET', '/addons', undefined, 'any'],
    ['PATCH', '/addons/1', { priceCentavos: 2000 }, 'owner'],
    ['GET', '/inventory-items', undefined, 'inventory.view'],
    ['POST', '/inventory-items', { name: 'X' }, 'inventory.manage'],
    ['PATCH', '/inventory-items/1', { unit: 'g' }, 'inventory.manage'],
    ['POST', '/inventory-items/1/restock', { qtyMilli: 1 }, 'inventory.manage'],
    ['POST', '/inventory-items/1/adjust', { direction: 'add', qtyMilli: 1 }, 'inventory.manage'],
    ['DELETE', '/inventory-items/1', undefined, 'inventory.manage'],
  ];
  it.each(routes)(
    '%s %s: 401 without session, 403 for staff without access',
    async (m, p, b, need) => {
      expect((await t.request(m, p, b)).status).toBe(401);
      const staffStatus = (await t.request(m, p, b, staff)).status;
      if (need === 'owner' || need === 'inventory.manage') expect(staffStatus).toBe(403);
      else expect(staffStatus).not.toBe(403);
    },
  );

  it('staff without inventory.view gets 403 on GET /inventory-items', async () => {
    t.setPermissions({ 'inventory.view': false });
    expect((await t.request('GET', '/inventory-items', undefined, staff)).status).toBe(403);
  });

  it('staff with inventory.manage can manage items', async () => {
    t.setPermissions({ 'inventory.manage': true });
    expect(
      (await call('POST', '/inventory-items', { name: 'Soap', unit: 'pcs' }, staff)).status,
    ).toBe(201);
  });
});

describe('services (API-8 to API-11)', () => {
  it('lists the 7 shop services plus 12 inactive examples, sorted, any logged-in user', async () => {
    const { status, body } = await call('GET', '/services', undefined, staff);
    expect(status).toBe(200);
    expect(body.data).toHaveLength(19);
    expect(body.data.filter((s: { isActive: boolean }) => s.isActive)).toHaveLength(7);
    expect(body.data[0]).toMatchObject({
      id: 13,
      name: 'Drop-off: standard wash',
      sortOrder: 1,
      pricePerLoadCentavos: 22000,
      consumables: [],
    });
  });

  it('creates a service and rejects rate <= 0 and duplicate names', async () => {
    const ok = await call('POST', '/services', {
      name: 'Comforter',
      pricePerLoadCentavos: 15000,
      sortOrder: 8,
    });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ name: 'Comforter', includesSoap: false, isActive: true });
    expect(
      (await call('POST', '/services', { name: 'Free', pricePerLoadCentavos: 0 })).status,
    ).toBe(400);
    expect(
      (await call('POST', '/services', { name: 'Neg', pricePerLoadCentavos: -5 })).status,
    ).toBe(400);
    const dup = await call('POST', '/services', { name: 'COMFORTER', pricePerLoadCentavos: 100 });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('SERVICE_NAME_TAKEN');
  });

  it('edits rate and active state with audit; old orders keep their snapshot', async () => {
    const order = await call('POST', '/orders', {
      customerName: 'A',
      serviceId: 13,
    });
    const res = await call('PATCH', '/services/13', {
      pricePerLoadCentavos: 13000,
      isActive: false,
    });
    expect(res.body.data).toMatchObject({ pricePerLoadCentavos: 13000, isActive: false });
    expect(actions()).toContain('service.updated');
    const detail = await call('GET', `/orders/${order.body.data.id}`);
    expect(detail.body.data.order.pricePerLoadCentavos).toBe(22000);
    expect((await call('PATCH', '/services/13', { name: 'Wash + soap' })).status).toBe(409);
    expect((await call('PATCH', '/services/13', {})).status).toBe(400);
    expect((await call('PATCH', '/services/13', { pricePerLoadCentavos: 0 })).status).toBe(400);
    expect((await call('PATCH', '/services/999', { isActive: true })).status).toBe(404);
  });

  it('replaces the soap mapping atomically and new orders deduct it', async () => {
    const a = (await newItem()).body.data;
    const b = (await newItem({ name: 'Fabcon' })).body.data;
    let res = await call('PUT', '/services/13/consumables', {
      items: [
        { itemId: a.id, qtyMilli: 2000 },
        { itemId: b.id, qtyMilli: 50 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.consumables).toHaveLength(2);

    // A bad row rejects the whole request; the old mapping stays.
    res = await call('PUT', '/services/13/consumables', {
      items: [
        { itemId: a.id, qtyMilli: 1000 },
        { itemId: 999, qtyMilli: 1 },
      ],
    });
    expect(res.status).toBe(404);
    const svc = (await call('GET', '/services')).body.data[0];
    expect(svc.consumables.map((c: { qtyMilli: number }) => c.qtyMilli).sort()).toEqual([2000, 50]);

    expect(
      (await call('PUT', '/services/13/consumables', { items: [{ itemId: a.id, qtyMilli: 0 }] }))
        .status,
    ).toBe(400);
    expect(
      (
        await call('PUT', '/services/13/consumables', {
          items: [
            { itemId: a.id, qtyMilli: 1 },
            { itemId: a.id, qtyMilli: 2 },
          ],
        })
      ).status,
    ).toBe(400);

    await call('POST', '/orders', { customerName: 'A', serviceId: 13 });
    const items = (await call('GET', '/inventory-items')).body.data;
    expect(items.find((i: { id: number }) => i.id === a.id).quantityMilli).toBe(-2000);

    res = await call('PUT', '/services/13/consumables', { items: [] });
    expect(res.body.data.consumables).toEqual([]);
    expect(actions().filter((x) => x === 'service.consumables_set')).toHaveLength(2);
  });

  it('FAIL-18: an archived item stays mapped and still deducts; a new archived item is refused', async () => {
    const a = (await newItem()).body.data;
    const b = (await newItem({ name: 'Old soap' })).body.data;
    await call('PUT', '/services/13/consumables', { items: [{ itemId: a.id, qtyMilli: 1000 }] });
    await call('PATCH', `/inventory-items/${a.id}`, { isActive: false });
    await call('PATCH', `/inventory-items/${b.id}`, { isActive: false });

    const keep = await call('PUT', '/services/13/consumables', {
      items: [{ itemId: a.id, qtyMilli: 1500 }],
    });
    expect(keep.status).toBe(200);
    expect(keep.body.data.consumables[0]).toMatchObject({ itemActive: false, qtyMilli: 1500 });
    expect(
      (await call('PUT', '/services/13/consumables', { items: [{ itemId: b.id, qtyMilli: 1 }] }))
        .status,
    ).toBe(404);

    await call('POST', '/orders', { customerName: 'A', serviceId: 13 });
    const all = (await call('GET', '/inventory-items?includeArchived=true')).body.data;
    expect(all.find((i: { id: number }) => i.id === a.id).quantityMilli).toBe(-1500);
  });
});

describe('inventory (API-12 to API-16)', () => {
  it('creates an item at 0 with a Low badge; validates unit, threshold, duplicates', async () => {
    const { status, body } = await newItem();
    expect(status).toBe(201);
    expect(body.data).toMatchObject({
      quantityMilli: 0,
      lowStockThresholdMilli: 2000,
      isLow: true,
      isActive: true,
    });
    expect((await newItem({ name: 'detergent' })).status).toBe(409);
    expect(body.data.unit).toBe('pcs'); // default
    for (const unit of ['L', 'kg', 'g', ' '])
      expect((await newItem({ name: 'X', unit })).status).toBe(400);
    expect((await call('PATCH', `/inventory-items/${body.data.id}`, { unit: 'kg' })).status).toBe(
      400,
    );
    expect((await newItem({ name: 'Y', lowStockThresholdMilli: -1 })).status).toBe(400);
    expect((await newItem({ name: 'Z', lowStockThresholdMilli: 0 })).status).toBe(201);
  });

  it('archive hides from default list and frees the name', async () => {
    const a = (await newItem()).body.data;
    await call('PATCH', `/inventory-items/${a.id}`, { isActive: false });
    expect((await call('GET', '/inventory-items')).body.data).toHaveLength(0);
    expect((await call('GET', '/inventory-items?includeArchived=true')).body.data).toHaveLength(1);
    const again = await newItem();
    expect(again.status).toBe(201);
    // Re-activating the old one would clash with the new active one.
    expect((await call('PATCH', `/inventory-items/${a.id}`, { isActive: true })).status).toBe(409);
    expect((await call('GET', '/inventory-items?includeArchived=maybe')).status).toBe(400);
  });

  it('restock adds stock, writes a movement and audit in one go', async () => {
    const a = (await newItem()).body.data;
    const res = await call('POST', `/inventory-items/${a.id}/restock`, {
      qtyMilli: 10000,
      note: 'Supplier',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.item).toMatchObject({ quantityMilli: 10000, isLow: false });
    expect(res.body.data.movement).toMatchObject({
      deltaMilli: 10000,
      reason: 'restock',
      note: 'Supplier',
    });
    expect(actions()).toEqual(['item.created', 'item.restock']);
    expect((await call('POST', `/inventory-items/${a.id}/restock`, { qtyMilli: 0 })).status).toBe(
      400,
    );
    expect((await call('POST', `/inventory-items/${a.id}/restock`, { qtyMilli: -5 })).status).toBe(
      400,
    );
    expect((await call('POST', '/inventory-items/999/restock', { qtyMilli: 5 })).status).toBe(404);
  });

  it('adjust defaults the note, refuses to go below zero, and logs the reason', async () => {
    const a = (await newItem()).body.data;
    const tooMuch = await call('POST', `/inventory-items/${a.id}/adjust`, {
      direction: 'deduct',
      qtyMilli: 1,
    });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_STOCK');
    await call('POST', `/inventory-items/${a.id}/restock`, { qtyMilli: 3000 });
    const noNote = await call('POST', `/inventory-items/${a.id}/adjust`, {
      direction: 'deduct',
      qtyMilli: 1500,
    });
    expect(noNote.status).toBe(201);
    expect(noNote.body.data.movement.note).toBe('manual adjustment');
    expect(
      (
        await call('POST', `/inventory-items/${a.id}/adjust`, {
          direction: 'add',
          qtyMilli: 1500,
          note: ' ',
        })
      ).body.data.movement.note,
    ).toBe('manual adjustment');
    for (const bad of [
      { direction: 'deduct', qtyMilli: 0 },
      { direction: 'deduct', qtyMilli: -5 },
      { qtyMilli: 5 },
    ])
      expect((await call('POST', `/inventory-items/${a.id}/adjust`, bad)).status).toBe(400);
    expect(
      (
        await call('POST', `/inventory-items/${a.id}/adjust`, {
          direction: 'add',
          qtyMilli: 1,
          note: 'x'.repeat(201),
        })
      ).status,
    ).toBe(400);

    const res = await call('POST', `/inventory-items/${a.id}/adjust`, {
      direction: 'deduct',
      qtyMilli: 1500,
      note: 'spilled',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.item.quantityMilli).toBe(1500);
    const mv = t.db.prepare(`SELECT reason, delta_milli AS d, note FROM inventory_movements`).all();
    expect(mv).toEqual([
      { reason: 'restock', d: 3000, note: null },
      { reason: 'adjustment', d: -1500, note: 'manual adjustment' },
      { reason: 'adjustment', d: 1500, note: 'manual adjustment' },
      { reason: 'adjustment', d: -1500, note: 'spilled' },
    ]);
  });

  it('edit saves fields and an optional stock change together, or neither', async () => {
    const a = (await newItem()).body.data;
    const edit = (body: object) => call('PATCH', `/inventory-items/${a.id}`, body);
    const stock = (direction: string, qtyMilli: number) => ({ stock: { direction, qtyMilli } });

    expect((await edit({ name: 'Soap' })).body.data).toMatchObject({ quantityMilli: 0 });
    expect(actions()).toEqual(['item.created', 'item.updated']);
    expect((await edit({ name: 'Soap 2', ...stock('add', 3000) })).body.data).toMatchObject({
      name: 'Soap 2',
      quantityMilli: 3000,
    });
    expect((await edit(stock('deduct', 1000))).body.data.quantityMilli).toBe(2000);

    const res = await edit({ name: 'Lost', ...stock('deduct', 2001) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await call('GET', '/inventory-items')).body.data[0]).toMatchObject({
      name: 'Soap 2',
      quantityMilli: 2000,
    });
    expect((await edit(stock('add', 0))).status).toBe(400);
    expect((await edit(stock('deduct', 2000))).body.data.quantityMilli).toBe(0);
  });

  it('delete is soft: hidden, unmapped, history kept, name freed', async () => {
    const a = (await newItem()).body.data;
    await call('PUT', '/services/13/consumables', { items: [{ itemId: a.id, qtyMilli: 100 }] });
    await call('POST', `/inventory-items/${a.id}/restock`, { qtyMilli: 5000 });
    const res = await call('DELETE', `/inventory-items/${a.id}`);
    expect(res.status).toBe(200);
    expect((await call('GET', '/inventory-items')).body.data).toHaveLength(0);
    const svc = (await call('GET', '/services')).body.data.find((s: { id: number }) => s.id === 13);
    expect(svc.consumables).toEqual([]);
    expect(t.db.prepare(`SELECT count(*) AS n FROM inventory_movements`).get()).toEqual({ n: 1 });
    expect(t.db.prepare(`SELECT is_active AS a FROM inventory_items`).get()).toEqual({ a: 0 });
    expect(actions()).toContain('item.deleted');
    expect((await newItem()).status).toBe(201);
    expect((await call('DELETE', '/inventory-items/999')).status).toBe(404);
  });
});

describe('add-ons', () => {
  it('lists the 7 seeded add-ons (2 old dryer rows off since 0017); owner edits price and active state with audit', async () => {
    const list = await call('GET', '/addons', undefined, staff);
    expect(list.body.data).toHaveLength(7);
    expect(list.body.data[0]).toEqual({
      id: 1,
      name: 'Liquid detergent',
      priceCentavos: 1500,
      isActive: true,
      sortOrder: 1,
      consumables: [],
    });
    const res = await call('PATCH', '/addons/3', { priceCentavos: 2000, isActive: false });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Zonrox', priceCentavos: 2000, isActive: false });
    expect(actions()).toEqual(['addon.updated']);
    expect((await call('PATCH', '/addons/3', { priceCentavos: 0 })).status).toBe(400);
    expect((await call('PATCH', '/addons/3', { name: 'X' })).status).toBe(400);
    expect((await call('PATCH', '/addons/3', {})).status).toBe(400);
    expect((await call('PATCH', '/addons/99', { isActive: true })).status).toBe(404);
  });
});
