// Soap ratio (owner, 2026-12-19): 65 milli-units (0.065 pc) per load, so 1 pc ≈ 15 loads, for
// drop-off detergent and fabcon, and per qty for consumable add-ons. Mapping from scripts/seed-consumables.sql.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateDown, migrateUp } from '../src/server/db/migrate';
import { DEFAULT_MILLI_PER_LOAD, estimatedLoads } from '../src/shared/inventory';
import { stockWithLoads } from '../src/web/lib/format';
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
// Add-ons 1 Liquid detergent, 2 Fabcon, 3 Zonrox, 6 Dryer extension, 7 Wash extension (0017).
const order = async (over: Record<string, unknown>) => {
  const res = await t.request(
    'POST',
    '/orders',
    {
      customerName: 'Ana',
      serviceId: 13,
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
  it('maps drop-off and consumable add-ons at 65 milli, repeatably, keeping owner edits', () => {
    t.db.prepare(`UPDATE service_consumables SET qty_milli = 250 WHERE service_id = 13`).run();
    t.db.exec(SEED);
    expect(
      t.db
        .prepare(`SELECT service_id AS s, qty_milli AS q FROM service_consumables ORDER BY 1, 2`)
        .all(),
    ).toEqual([
      { s: 13, q: 250 },
      { s: 13, q: 250 },
      { s: 14, q: 65 },
      { s: 14, q: 65 },
    ]);
    expect(
      t.db
        .prepare(
          `SELECT a.name, i.name AS item, c.qty_milli AS q FROM addon_consumables c
           JOIN addons a ON a.id = c.addon_id JOIN inventory_items i ON i.id = c.item_id ORDER BY a.id`,
        )
        .all(),
    ).toEqual([
      { name: 'Liquid detergent', item: 'Liquid detergent', q: 65 },
      { name: 'Fabcon', item: 'Fabcon', q: 65 },
      { name: 'Zonrox', item: 'Zonrox', q: 65 },
    ]);
    expect(t.db.prepare(`SELECT DISTINCT unit FROM inventory_items`).all()).toEqual([
      { unit: 'pcs' },
    ]);
    expect(t.db.prepare(`SELECT count(*) AS n FROM inventory_items`).get()).toEqual({ n: 3 });
  });
});

describe('migration 0014 (litres to pcs)', () => {
  it('converts seeded soap stock at 10 L per pc and 1:10 mappings to 67 (65 after 0016)', () => {
    migrateDown(t.db, 6); // 0019 back to 0014
    const units = () =>
      t.db
        .prepare(`SELECT DISTINCT unit, low_stock_threshold_milli AS th FROM inventory_items`)
        .all();
    expect(units()).toEqual([{ unit: 'L', th: 2000 }]);
    t.db.exec(`UPDATE inventory_items SET quantity_milli = 25000`); // 25 L each
    t.db.exec(`UPDATE service_consumables SET qty_milli = 250 WHERE service_id = 13`); // owner edit
    expect(migrateUp(t.db)).toHaveLength(6);
    expect(units()).toEqual([{ unit: 'pcs', th: 2000 }]);
    expect(stock()).toEqual({ 'Liquid detergent': 2500, Fabcon: 2500, Zonrox: 2500 });
    expect(
      t.db
        .prepare(`SELECT service_id AS s, qty_milli AS q FROM service_consumables ORDER BY 1, 2`)
        .all(),
    ).toEqual([
      { s: 13, q: 250 },
      { s: 13, q: 250 },
      { s: 14, q: 65 },
      { s: 14, q: 65 },
    ]);
  });
});

describe('migration 0015 (shop services on, litre soaps to pcs)', () => {
  it('re-enables switched-off shop services and converts soaps re-created in litres', () => {
    migrateDown(t.db, 5);
    t.db.exec(`UPDATE services SET is_active = 0 WHERE name LIKE 'Drop-off:%'`);
    t.db.exec(`UPDATE inventory_items SET unit = 'L', quantity_milli = 10000`); // 10 L each
    expect(migrateUp(t.db)).toEqual([
      '0015_reactivate_shop_services',
      '0016_soap_65_milli',
      '0017_single_dryer_wash_extension',
      '0018_two_order_statuses',
      '0019_void_delete_contracts',
    ]);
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

describe('migration 0016 (65 milli, 10 pcs back to 1 pc)', () => {
  it('moves the 67 default to 65, keeps owner edits, sets exact 10 pcs to 1 pc, and reverts', () => {
    migrateDown(t.db, 4); // 0019 back to 0016
    t.db.exec(`UPDATE service_consumables SET qty_milli = 250 WHERE service_id = 13`); // owner edit
    t.db.exec(`UPDATE inventory_items SET quantity_milli = 10000 WHERE name <> 'Zonrox'`);
    t.db.exec(`UPDATE inventory_items SET quantity_milli = 4000 WHERE name = 'Zonrox'`); // real stock
    const maps = () =>
      t.db
        .prepare(
          `SELECT qty_milli AS q FROM service_consumables UNION ALL SELECT qty_milli FROM addon_consumables`,
        )
        .all()
        .map((r) => (r as { q: number }).q)
        .sort();
    expect(maps()).toEqual([250, 250, 67, 67, 67, 67, 67]);
    expect(migrateUp(t.db)).toEqual([
      '0016_soap_65_milli',
      '0017_single_dryer_wash_extension',
      '0018_two_order_statuses',
      '0019_void_delete_contracts',
    ]);
    expect(maps()).toEqual([250, 250, 65, 65, 65, 65, 65]);
    expect(stock()).toEqual({ 'Liquid detergent': 1000, Fabcon: 1000, Zonrox: 4000 });
    expect(
      t.db
        .prepare(
          `SELECT reason, delta_milli AS d FROM inventory_movements WHERE note LIKE 'MIG-16%'`,
        )
        .all(),
    ).toEqual([
      { reason: 'adjustment', d: -9000 },
      { reason: 'adjustment', d: -9000 },
    ]);
    migrateDown(t.db, 4);
    expect(stock()).toEqual({ 'Liquid detergent': 10000, Fabcon: 10000, Zonrox: 4000 });
    expect(maps()).toEqual([250, 250, 67, 67, 67, 67, 67]);
  });
});

describe('POST /orders deducts per load and per add-on', () => {
  it('1-load drop-off deducts 0.065 pc detergent + fabcon; stock may go negative', async () => {
    await order({ loads: 1 });
    expect(stock()).toEqual({ 'Liquid detergent': -65, Fabcon: -65, Zonrox: 0 });
  });

  it('3-load drop-off deducts 3 × 0.065 pc of each, one movement per item', async () => {
    const id = await order({ loads: 3 });
    expect(stock()).toEqual({ 'Liquid detergent': -195, Fabcon: -195, Zonrox: 0 });
    expect(
      t.db
        .prepare(`SELECT reason, delta_milli AS d FROM inventory_movements WHERE order_id = ?`)
        .all(id),
    ).toEqual([
      { reason: 'sale', d: -195 },
      { reason: 'sale', d: -195 },
    ]);
  });

  it('Zonrox qty 2 deducts 2 × 0.065 pc; dryer and wash extension deduct nothing', async () => {
    await order({ serviceId: 15, addons: [{ addonId: 3, qty: 2 }] });
    expect(stock()).toEqual({ 'Liquid detergent': 0, Fabcon: 0, Zonrox: -130 });
    await order({
      serviceId: 15,
      addons: [
        { addonId: 6, qty: 3 },
        { addonId: 7, qty: 1 },
      ],
    });
    expect(stock()).toEqual({ 'Liquid detergent': 0, Fabcon: 0, Zonrox: -130 });
  });

  it('service and add-on use of the same item merge into one movement', async () => {
    t.db.exec(
      `INSERT INTO service_consumables (service_id, item_id, qty_milli) VALUES (13, ${itemId('Zonrox')}, 65)`,
    );
    const id = await order({ loads: 2, addons: [{ addonId: 3, qty: 1 }] });
    expect(stock().Zonrox).toBe(-195);
    expect(
      t.db
        .prepare(`SELECT count(*) AS n FROM inventory_movements WHERE order_id = ? AND item_id = ?`)
        .get(id, itemId('Zonrox')),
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
    expect(stock()).toEqual({ 'Liquid detergent': -465, Fabcon: -65, Zonrox: -100 });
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
  it('1 pc at 0.065 pc per load is ~15 loads (rounded); empty or negative is 0', () => {
    expect(DEFAULT_MILLI_PER_LOAD).toBe(65);
    expect(estimatedLoads(1000, 65)).toBe(15); // 15.38
    expect(estimatedLoads(1000)).toBe(15);
    expect(estimatedLoads(12500)).toBe(192); // 192.3
    expect(estimatedLoads(12550, 200)).toBe(63); // 62.75
    expect(estimatedLoads(12500, 200)).toBe(63); // 62.5 rounds half up
    expect(estimatedLoads(32, 65)).toBe(0);
    expect(estimatedLoads(0)).toBe(0);
    expect(estimatedLoads(-400)).toBe(0);
  });

  it('shows 1 pc of soap as "1 pc · ~15 loads"', () => {
    expect(stockWithLoads({ quantityMilli: 1000, unit: 'pcs', perLoadMilli: 65 })).toBe(
      '1 pc · ~15 loads',
    );
    expect(stockWithLoads({ quantityMilli: 2000, unit: 'pcs' })).toBe('2 pcs · ~31 loads');
  });

  it('GET /inventory-items reports each item usage per load', async () => {
    const res = await t.request('GET', '/inventory-items', undefined, owner);
    const items = ((await res.json()) as { data: { name: string; perLoadMilli: number }[] }).data;
    expect(items.map((i) => [i.name, i.perLoadMilli])).toEqual([
      ['Fabcon', 65],
      ['Liquid detergent', 65],
      ['Zonrox', 65],
    ]);
  });
});
