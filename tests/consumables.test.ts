// 1:10 soap ratio (owner, 2026-12-19): 100 milli-units (0.1 unit) per load for drop-off
// detergent and fabcon, and per qty for consumable add-ons. Mapping from scripts/seed-consumables.sql.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
  it('maps drop-off and consumable add-ons at 100 milli, repeatably, keeping owner edits', () => {
    t.db.prepare(`UPDATE service_consumables SET qty_milli = 250 WHERE service_id = 13`).run();
    t.db.exec(SEED);
    expect(
      t.db
        .prepare(`SELECT service_id AS s, qty_milli AS q FROM service_consumables ORDER BY 1, 2`)
        .all(),
    ).toEqual([
      { s: 13, q: 250 },
      { s: 13, q: 250 },
      { s: 14, q: 100 },
      { s: 14, q: 100 },
    ]);
    expect(
      t.db
        .prepare(
          `SELECT a.name, i.name AS item, c.qty_milli AS q FROM addon_consumables c
           JOIN addons a ON a.id = c.addon_id JOIN inventory_items i ON i.id = c.item_id ORDER BY a.id`,
        )
        .all(),
    ).toEqual([
      { name: 'Liquid detergent', item: 'Liquid detergent', q: 100 },
      { name: 'Fabcon', item: 'Fabcon', q: 100 },
      { name: 'Zonrox', item: 'Zonrox', q: 100 },
    ]);
    expect(t.db.prepare(`SELECT count(*) AS n FROM inventory_items`).get()).toEqual({ n: 3 });
  });
});

describe('POST /orders deducts per load and per add-on', () => {
  it('1-load drop-off deducts 0.1 detergent + 0.1 fabcon; stock may go negative', async () => {
    await order({ loads: 1 });
    expect(stock()).toEqual({ 'Liquid detergent': -100, Fabcon: -100, Zonrox: 0 });
  });

  it('3-load drop-off deducts 0.3 of each, one movement per item', async () => {
    const id = await order({ loads: 3 });
    expect(stock()).toEqual({ 'Liquid detergent': -300, Fabcon: -300, Zonrox: 0 });
    expect(
      t.db
        .prepare(`SELECT reason, delta_milli AS d FROM inventory_movements WHERE order_id = ?`)
        .all(id),
    ).toEqual([
      { reason: 'sale', d: -300 },
      { reason: 'sale', d: -300 },
    ]);
  });

  it('Zonrox qty 2 deducts 0.2; dryer extension deducts nothing', async () => {
    await order({ serviceId: 15, addons: [{ addonId: 3, qty: 2 }] });
    expect(stock()).toEqual({ 'Liquid detergent': 0, Fabcon: 0, Zonrox: -200 });
    await order({ serviceId: 15, addons: [{ addonId: 5, qty: 3 }] });
    expect(stock()).toEqual({ 'Liquid detergent': 0, Fabcon: 0, Zonrox: -200 });
  });

  it('service and add-on use of the same item merge into one movement', async () => {
    const id = await order({ loads: 2, addons: [{ addonId: 1, qty: 1 }] });
    expect(stock()['Liquid detergent']).toBe(-300);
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
      { itemId: itemId('Zonrox'), itemName: 'Zonrox', unit: 'L', itemActive: true, qtyMilli: 50 },
    ]);
    await order({ loads: 2, addons: [{ addonId: 3, qty: 2 }] });
    // Fabcon no longer mapped to service 13: only the first order took it.
    expect(stock()).toEqual({ 'Liquid detergent': -500, Fabcon: -100, Zonrox: -100 });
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
  it('12.5 L at 0.1 L/load is ~125 loads; empty or negative is 0', () => {
    expect(DEFAULT_MILLI_PER_LOAD).toBe(100);
    expect(estimatedLoads(12500)).toBe(125);
    expect(estimatedLoads(12550, 200)).toBe(62);
    expect(estimatedLoads(0)).toBe(0);
    expect(estimatedLoads(-400)).toBe(0);
  });

  it('GET /inventory-items reports each item usage per load', async () => {
    const res = await t.request('GET', '/inventory-items', undefined, owner);
    const items = ((await res.json()) as { data: { name: string; perLoadMilli: number }[] }).data;
    expect(items.map((i) => [i.name, i.perLoadMilli])).toEqual([
      ['Fabcon', 100],
      ['Liquid detergent', 100],
      ['Zonrox', 100],
    ]);
  });
});
