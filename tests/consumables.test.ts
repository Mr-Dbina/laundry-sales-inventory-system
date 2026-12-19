// Soap ratio (owner, 2026-12-19): 1 pc = 10 L = 15 loads, so 67 milli-units (1/15 pc) per load for
// drop-off detergent and fabcon, and per qty for consumable add-ons. Mapping from scripts/seed-consumables.sql.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../src/server/db/migrate';
import { DEFAULT_MILLI_PER_LOAD, estimatedLoads } from '../src/shared/inventory';
import { OWNER_PASSWORD, setupApp } from './helpers';

let t: Awaited<ReturnType<typeof setupApp>>;
let owner: string;
const SEED = readFileSync('scripts/seed-consumables.sql', 'utf8');

beforeEach(async () => {
  t = await setupApp();
  owner = await t.login('admin', OWNER_PASSWORD);
  t.db.exec(SEED);
});
afterEach(() => t.cleanup());

// Services 13/14 = drop-off standard/superwash, 15 = self-service wash.
// Add-ons 1 Liquid detergent, 2 Fabcon, 3 Zonrox, 5 Dryer extension (drop-off).
const order = async (over: Record<string, unknown>) => {
  const res = await t.request(
    'POST',
    '/orders',
    {
      customerName: 'Ana',
      serviceId: 13,
      weightG: 7000,
      loads: 1,
      clientRequestId: randomUUID(),
      ...over,
    },
    owner,
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { data: { id: number } }).data.id;
};
const stock = () =>
  Object.fromEntries(
    (
      t.db.prepare(`SELECT name, quantity_milli AS q FROM inventory_items`).all() as {
        name: string;
        q: number;
      }[]
    ).map((r) => [r.name, r.q]),
  );
const itemId = (name: string) =>
  (t.db.prepare(`SELECT id FROM inventory_items WHERE name = ?`).get(name) as { id: number }).id;

describe('seed-consumables.sql', () => {
  it('maps drop-off and consumable add-ons at 67 milli, repeatably, keeping owner edits', () => {
    t.db.prepare(`UPDATE service_consumables SET qty_milli = 250 WHERE service_id = 13`).run();
    t.db.exec(SEED);
    expect(
      t.db
        .prepare(`SELECT service_id AS s, qty_milli AS q FROM service_consumables ORDER BY 1, 2`)
        .all(),
    ).toEqual([
      { s: 13, q: 250 },
      { s: 13, q: 250 },
      { s: 14, q: 67 },
      { s: 14, q: 67 },
    ]);
    expect(
      t.db
        .prepare(
          `SELECT a.name, i.name AS item, c.qty_milli AS q FROM addon_consumables c
           JOIN addons a ON a.id = c.addon_id JOIN inventory_items i ON i.id = c.item_id ORDER BY a.id`,
        )
        .all(),
    ).toEqual([
      { name: 'Liquid detergent', item: 'Liquid detergent', q: 67 },
      { name: 'Fabcon', item: 'Fabcon', q: 67 },
      { name: 'Zonrox', item: 'Zonrox', q: 67 },
    ]);
    expect(t.db.prepare(`SELECT DISTINCT unit FROM inventory_items`).all()).toEqual([
      { unit: 'pcs' },
    ]);
    expect(t.db.prepare(`SELECT count(*) AS n FROM inventory_items`).get()).toEqual({ n: 3 });
  });
});

describe('migration 0014 (litres to pcs)', () => {
  it('converts seeded soap stock at 10 L per pc and 1:10 mappings to 67, and reverts', () => {
    migrateDown(t.db, 2); // 0015, then 0014
    const units = () =>
      t.db
        .prepare(`SELECT DISTINCT unit, low_stock_threshold_milli AS th FROM inventory_items`)
        .all();
    expect(units()).toEqual([{ unit: 'L', th: 2000 }]);
    t.db.exec(`UPDATE inventory_items SET quantity_milli = 25000`); // 25 L each
    t.db.exec(`UPDATE service_consumables SET qty_milli = 250 WHERE service_id = 13`); // owner edit
    expect(migrateUp(t.db)).toHaveLength(2);
    expect(units()).toEqual([{ unit: 'pcs', th: 2000 }]);
    expect(stock()).toEqual({ 'Liquid detergent': 2500, Fabcon: 2500, Zonrox: 2500 });
    expect(
      t.db
        .prepare(`SELECT service_id AS s, qty_milli AS q FROM service_consumables ORDER BY 1, 2`)
        .all(),
    ).toEqual([
      { s: 13, q: 250 },
      { s: 13, q: 250 },
      { s: 14, q: 67 },
      { s: 14, q: 67 },
    ]);
  });
});

describe('migration 0015 (shop services on, litre soaps to pcs)', () => {
  it('re-enables switched-off shop services and converts soaps re-created in litres', () => {
    migrateDown(t.db, 1);
    t.db.exec(`UPDATE services SET is_active = 0 WHERE name LIKE 'Drop-off:%'`);
    t.db.exec(`UPDATE inventory_items SET unit = 'L', quantity_milli = 10000`); // 10 L each
    expect(migrateUp(t.db)).toEqual(['0015_reactivate_shop_services']);
    const on = t.db
      .prepare(`SELECT name FROM services WHERE is_active = 1 ORDER BY sort_order`)
      .all()
      .map((r) => (r as { name: string }).name);
    expect(on).toEqual([
      'Drop-off: standard wash',
      'Drop-off: superwash',
      'Self-service: wash',
      'Self-service: wash + dry',
      'Self-service: superwash',
      'Self-service: superwash + dry',
      'Self-service: dry',
    ]);
    expect(stock()).toEqual({ 'Liquid detergent': 1000, Fabcon: 1000, Zonrox: 1000 });
  });
});

describe('POST /orders deducts per load and per add-on', () => {
  it('1-load drop-off deducts 1/15 pc detergent + fabcon; stock may go negative', async () => {
    await order({ loads: 1 });
    expect(stock()).toEqual({ 'Liquid detergent': -67, Fabcon: -67, Zonrox: 0 });
  });

  it('3-load drop-off deducts 3/15 pc of each, one movement per item', async () => {
    const id = await order({ loads: 3 });
    expect(stock()).toEqual({ 'Liquid detergent': -201, Fabcon: -201, Zonrox: 0 });
    expect(
      t.db
        .prepare(`SELECT reason, delta_milli AS d FROM inventory_movements WHERE order_id = ?`)
        .all(id),
    ).toEqual([
      { reason: 'sale', d: -201 },
      { reason: 'sale', d: -201 },
    ]);
  });

  it('Zonrox qty 2 deducts 2/15 pc; dryer extension deducts nothing', async () => {
    await order({ serviceId: 15, addons: [{ addonId: 3, qty: 2 }] });
    expect(stock()).toEqual({ 'Liquid detergent': 0, Fabcon: 0, Zonrox: -134 });
    await order({ serviceId: 15, addons: [{ addonId: 5, qty: 3 }] });
    expect(stock()).toEqual({ 'Liquid detergent': 0, Fabcon: 0, Zonrox: -134 });
  });

  it('service and add-on use of the same item merge into one movement', async () => {
    const id = await order({ loads: 2, addons: [{ addonId: 1, qty: 1 }] });
    expect(stock()['Liquid detergent']).toBe(-201);
    expect(
      t.db
        .prepare(`SELECT count(*) AS n FROM inventory_movements WHERE order_id = ? AND item_id = ?`)
        .get(id, itemId('Liquid detergent')),
    ).toEqual({ n: 1 });
  });

  it('owner changing the ratio in Settings changes later deductions only', async () => {
    await order({ loads: 1 });
    const det = itemId('Liquid detergent');
    let res = await t.request(
      'PUT',
      '/services/13/consumables',
      { items: [{ itemId: det, qtyMilli: 200 }] },
      owner,
    );
    expect(res.status).toBe(200);
    res = await t.request(
      'PUT',
      '/addons/3/consumables',
      { items: [{ itemId: itemId('Zonrox'), qtyMilli: 50 }] },
      owner,
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { consumables: unknown[] } }).data.consumables).toEqual([
      { itemId: itemId('Zonrox'), itemName: 'Zonrox', unit: 'pcs', itemActive: true, qtyMilli: 50 },
    ]);
    await order({ loads: 2, addons: [{ addonId: 3, qty: 2 }] });
    // Fabcon no longer mapped to service 13: only the first order took it.
    expect(stock()).toEqual({ 'Liquid detergent': -467, Fabcon: -67, Zonrox: -100 });
    expect((await t.request('PUT', '/addons/99/consumables', { items: [] }, owner)).status).toBe(
      404,
    );
    expect(
      (
        await t.request(
          'PUT',
          '/addons/3/consumables',
          { items: [{ itemId: 999, qtyMilli: 1 }] },
          owner,
        )
      ).status,
    ).toBe(404);
  });
});

describe('estimated remaining loads', () => {
  it('1 pc at 1/15 pc per load is ~15 loads (rounded); empty or negative is 0', () => {
    expect(DEFAULT_MILLI_PER_LOAD).toBe(67);
    expect(estimatedLoads(1000)).toBe(15);
    expect(estimatedLoads(12500)).toBe(187); // 186.6
    expect(estimatedLoads(12550, 200)).toBe(63); // 62.75
    expect(estimatedLoads(12500, 200)).toBe(63); // 62.5 rounds half up
    expect(estimatedLoads(33, 67)).toBe(0);
    expect(estimatedLoads(0)).toBe(0);
    expect(estimatedLoads(-400)).toBe(0);
  });

  it('GET /inventory-items reports each item usage per load', async () => {
    const res = await t.request('GET', '/inventory-items', undefined, owner);
    const items = ((await res.json()) as { data: { name: string; perLoadMilli: number }[] }).data;
    expect(items.map((i) => [i.name, i.perLoadMilli])).toEqual([
      ['Fabcon', 67],
      ['Liquid detergent', 67],
      ['Zonrox', 67],
    ]);
  });
});
