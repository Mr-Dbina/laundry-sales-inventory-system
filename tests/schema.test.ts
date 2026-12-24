import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../src/server/db/client';
import { migrateDown, migrateUp } from '../src/server/db/migrate';
import * as schema from '../src/server/db/schema';

const TABLES = [
  'addon_consumables',
  'addons',
  'audit_log',
  'contract_prices',
  'contracts',
  'inventory_items',
  'inventory_movements',
  'order_addons',
  'order_adjustments',
  'orders',
  'payments',
  'service_consumables',
  'services',
  'sessions',
  'settings',
  'users',
];
const INDEXES = [
  'idx_adjustments_order_id',
  'idx_audit_entity',
  'idx_movements_item_created',
  'idx_movements_order_id',
  'idx_orders_created_at',
  'idx_orders_customer_name',
  'idx_orders_status',
  'idx_orders_unpaid',
  'idx_payments_order_id',
  'idx_payments_paid_at',
  'idx_sessions_expires_at',
  'idx_sessions_user_id',
  'uq_addons_name',
  'uq_contracts_active_name',
  'uq_inventory_items_active_name',
  'uq_services_name',
  'uq_users_username',
];
// Doc 4 §5 foreign keys: [child table, column, parent table, on delete]. All are ON UPDATE CASCADE.
const FKS: [string, string, string, string][] = [
  ['sessions', 'user_id', 'users', 'CASCADE'],
  ['orders', 'service_id', 'services', 'RESTRICT'],
  ['orders', 'created_by', 'users', 'RESTRICT'],
  ['service_consumables', 'service_id', 'services', 'CASCADE'],
  ['service_consumables', 'item_id', 'inventory_items', 'RESTRICT'],
  ['order_adjustments', 'order_id', 'orders', 'RESTRICT'],
  ['order_adjustments', 'created_by', 'users', 'RESTRICT'],
  ['payments', 'order_id', 'orders', 'RESTRICT'],
  ['payments', 'recorded_by', 'users', 'RESTRICT'],
  ['inventory_movements', 'item_id', 'inventory_items', 'RESTRICT'],
  ['inventory_movements', 'order_id', 'orders', 'SET NULL'],
  ['inventory_movements', 'created_by', 'users', 'RESTRICT'],
  ['audit_log', 'actor_id', 'users', 'RESTRICT'],
  ['order_addons', 'order_id', 'orders', 'RESTRICT'],
  ['order_addons', 'addon_id', 'addons', 'RESTRICT'],
  ['addon_consumables', 'addon_id', 'addons', 'CASCADE'],
  ['addon_consumables', 'item_id', 'inventory_items', 'RESTRICT'],
  ['contract_prices', 'contract_id', 'contracts', 'CASCADE'],
  ['contract_prices', 'service_id', 'services', 'RESTRICT'],
];

const NOW = '2026-12-14T02:00:00.000Z';
let dir: string;
let db: Db;

const names = (type: 'table' | 'index') =>
  (
    db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%'
         AND name <> 'schema_migrations' ORDER BY name`,
      )
      .all(type) as { name: string }[]
  ).map((r) => r.name);

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lt-schema-'));
  db = openDb(join(dir, 'schema.db'));
  migrateUp(db);
  db.prepare(
    `INSERT INTO users (username, display_name, password_hash, role, created_at, updated_at)
     VALUES ('admin', 'Owner', 'x', 'owner', ?, ?)`,
  ).run(NOW, NOW);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('migrations', () => {
  it('create all 16 tables and 17 named indexes', () => {
    expect(names('table')).toEqual(TABLES);
    expect(names('index')).toEqual(INDEXES);
  });

  it('create every foreign key from Doc 4 §5', () => {
    for (const [table, from, parent, onDelete] of FKS) {
      const fk = (
        db.prepare(`SELECT * FROM pragma_foreign_key_list(?)`).all(table) as {
          from: string;
          table: string;
          on_delete: string;
          on_update: string;
        }[]
      ).find((f) => f.from === from);
      expect(fk, `${table}.${from}`).toMatchObject({
        table: parent,
        on_delete: onDelete,
        on_update: 'CASCADE',
      });
    }
  });

  it('match the Drizzle schema column for column', () => {
    for (const t of Object.values(schema) as SQLiteTable[]) {
      const cfg = getTableConfig(t);
      const dbCols = (
        db.prepare(`SELECT name FROM pragma_table_info(?)`).all(cfg.name) as { name: string }[]
      ).map((c) => c.name);
      expect(cfg.columns.map((c) => c.name).sort(), cfg.name).toEqual(dbCols.sort());
    }
  });

  it('seed the shop prices per load and add-ons, repeatably; example services inactive', () => {
    db.exec(readFileSync('drizzle/0011_seed_shop_prices.up.sql', 'utf8'));
    const active = db
      .prepare(
        `SELECT name, includes_soap AS soap, price_centavos_per_load AS price FROM services
         WHERE is_active = 1 ORDER BY sort_order`,
      )
      .all();
    expect(active).toEqual([
      { name: 'Drop-off: standard wash', soap: 1, price: 22000 },
      { name: 'Drop-off: superwash', soap: 1, price: 23500 },
      { name: 'Self-service: wash', soap: 0, price: 8000 },
      { name: 'Self-service: wash + dry', soap: 0, price: 16000 },
      { name: 'Self-service: superwash', soap: 0, price: 9500 },
      { name: 'Self-service: superwash + dry', soap: 0, price: 17500 },
      { name: 'Self-service: dry', soap: 0, price: 8000 },
    ]);
    expect(db.prepare('SELECT count(*) AS n FROM services WHERE is_active = 0').get()).toEqual({
      n: 12,
    });
    expect(
      db
        .prepare(
          'SELECT name, price_centavos AS price, is_active AS active FROM addons ORDER BY sort_order, id',
        )
        .all(),
    ).toEqual([
      { name: 'Liquid detergent', price: 1500, active: 1 },
      { name: 'Fabcon', price: 1500, active: 1 },
      { name: 'Zonrox', price: 1500, active: 1 },
      { name: 'Dryer extension (self-service)', price: 2500, active: 0 }, // MIG-13, off in 0017
      { name: 'Dryer extension', price: 2500, active: 1 }, // 0017
      { name: 'Dryer extension (drop-off)', price: 2500, active: 0 },
      { name: 'Wash extension', price: 2500, active: 1 }, // 0017
    ]);
    expect(db.prepare("SELECT value FROM settings WHERE key = 'shop.name'").get()).toEqual({
      value: 'My Laundry Shop',
    });
  });
});

describe('constraints', () => {
  const order = (over: Record<string, unknown> = {}) => {
    const row = {
      customer_name: 'Maria',
      service_id: 1,
      service_name: 'Wash, dry, fold + soap',
      weight_g: 7350,
      charged_weight_g: 7350,
      price_centavos_per_load: 12000,
      base_centavos: 88200,
      total_centavos: 88200,
      paid_centavos: 0,
      status: 'received',
      claimed_at: null,
      created_by: 1,
      created_at: NOW,
      updated_at: NOW,
      ...over,
    };
    const cols = Object.keys(row);
    return db
      .prepare(`INSERT INTO orders (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
      .run(...Object.values(row));
  };

  it('accept a valid order', () => {
    expect(order().changes).toBe(1);
  });

  it.each([
    ['paid > total', { paid_centavos: 88201 }, /ck_orders_paid_le_total/],
    ['claimed without claimed_at', { status: 'claimed' }, /ck_orders_claimed_at/],
    ['claimed_at while not claimed', { claimed_at: NOW }, /ck_orders_claimed_at/],
    ['negative weight', { weight_g: -5 }, /CHECK constraint failed/],
    ['charged below 7 kg', { charged_weight_g: 6999 }, /CHECK constraint failed/],
    ['zero loads', { loads: 0 }, /CHECK constraint failed/],
    ['unknown status', { status: 'void' }, /CHECK constraint failed/],
    ['unknown service', { service_id: 999 }, /FOREIGN KEY constraint failed/],
  ])('reject an order with %s', (_, over, err) => {
    expect(() => order(over)).toThrow(err);
  });

  it('reject a duplicate client_request_id', () => {
    order({ client_request_id: 'abc' });
    expect(() => order({ client_request_id: 'abc' })).toThrow(/UNIQUE/);
  });

  it('reject a duplicate username in a different case', () => {
    expect(() =>
      db
        .prepare(
          `INSERT INTO users (username, display_name, password_hash, created_at, updated_at)
           VALUES ('ADMIN', 'Dup', 'x', ?, ?)`,
        )
        .run(NOW, NOW),
    ).toThrow(/UNIQUE/);
  });

  it('reject bad payments and movements', () => {
    const pay = (amount: number, method: string) =>
      db
        .prepare(
          `INSERT INTO payments (order_id, amount_centavos, method, paid_at, recorded_by, created_at)
           VALUES (1, ?, ?, ?, 1, ?)`,
        )
        .run(amount, method, NOW, NOW);
    expect(pay(100, 'cash').changes).toBe(1);
    expect(() => pay(0, 'cash')).toThrow(/CHECK/);
    expect(() => pay(100, 'card')).toThrow(/CHECK/);

    db.prepare(
      `INSERT INTO inventory_items (name, unit, created_at, updated_at) VALUES ('Detergent', 'kg', ?, ?)`,
    ).run(NOW, NOW);
    const move = (reason: string, orderId: number | null, note: string | null) =>
      db
        .prepare(
          `INSERT INTO inventory_movements (item_id, delta_milli, reason, order_id, note, created_by, created_at)
           VALUES (1, -2000, ?, ?, ?, 1, ?)`,
        )
        .run(reason, orderId, note, NOW);
    expect(move('sale', 1, null).changes).toBe(1);
    expect(() => move('sale', null, null)).toThrow(/ck_movements_sale_order/);
    expect(() => move('adjustment', null, null)).toThrow(/ck_movements_adjustment_note/);
  });

  it('allow the same item name once archived (partial unique index)', () => {
    const add = () =>
      db
        .prepare(
          `INSERT INTO inventory_items (name, unit, created_at, updated_at) VALUES ('Fabcon', 'L', ?, ?)`,
        )
        .run(NOW, NOW);
    add();
    expect(() => add()).toThrow(/UNIQUE/);
    db.exec(`UPDATE inventory_items SET is_active = 0 WHERE name = 'Fabcon'`);
    expect(add().changes).toBe(1);
  });
});

describe('up, down, up on an empty file', () => {
  it('reverts every migration and re-applies them', () => {
    const d = mkdtempSync(join(tmpdir(), 'lt-updown-'));
    const fresh = openDb(join(d, 'x.db'));
    expect(migrateUp(fresh)).toHaveLength(19);
    expect(migrateUp(fresh)).toHaveLength(0);
    expect(migrateDown(fresh, Infinity)).toHaveLength(19);
    const left = fresh
      .prepare(
        `SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'`,
      )
      .all();
    expect(left).toEqual([]);
    expect(migrateUp(fresh)).toHaveLength(19);
    fresh.close();
    rmSync(d, { recursive: true, force: true });
  });
});

describe('migration 0018 (two order statuses)', () => {
  it('turns washing and ready into received; claimed orders stay', () => {
    const d = mkdtempSync(join(tmpdir(), 'lt-0018-'));
    const old = openDb(join(d, 'x.db'));
    migrateUp(old);
    migrateDown(old, 2); // 0019, then 0018
    old
      .prepare(
        `INSERT INTO users (username, display_name, password_hash, role, created_at, updated_at)
         VALUES ('admin', 'Owner', 'x', 'owner', ?, ?)`,
      )
      .run(NOW, NOW);
    const add = old.prepare(
      `INSERT INTO orders (customer_name, service_id, service_name, weight_g, charged_weight_g,
         price_centavos_per_load, base_centavos, total_centavos, status, claimed_at, created_by, created_at, updated_at)
       VALUES ('Maria', 1, 'Wash', 8000, 8000, 100, 100, 100, ?, ?, 1, ?, ?)`,
    );
    for (const s of ['received', 'washing', 'ready', 'claimed'])
      add.run(s, s === 'claimed' ? NOW : null, NOW, NOW);
    expect(migrateUp(old)).toEqual(['0018_two_order_statuses', '0019_void_delete_contracts']);
    expect(old.prepare('SELECT status FROM orders ORDER BY id').pluck().all()).toEqual([
      'received',
      'received',
      'received',
      'claimed',
    ]);
    old.close();
    rmSync(d, { recursive: true, force: true });
  });
});

describe('scripts/create-owner.ts', () => {
  it('creates the owner once, then refuses', () => {
    const d = mkdtempSync(join(tmpdir(), 'lt-owner-'));
    const env = {
      ...process.env,
      DATABASE_PATH: join(d, 'o.db'),
      SESSION_SECRET: 'x'.repeat(32),
      OWNER_USERNAME: 'Admin',
      OWNER_PASSWORD: '12345678',
    };
    const run = () =>
      spawnSync(process.execPath, ['--import', 'tsx', 'scripts/create-owner.ts'], {
        env,
        encoding: 'utf8',
      });
    const first = run();
    expect(first.status, first.stderr).toBe(0);
    const second = run();
    expect(second.status).toBe(1);
    expect(second.stderr).toMatch(/already exists/);

    const o = openDb(env.DATABASE_PATH);
    const row = o.prepare('SELECT username, role, password_hash AS h FROM users').get() as {
      username: string;
      role: string;
      h: string;
    };
    expect(row.username).toBe('admin');
    expect(row.role).toBe('owner');
    expect(row.h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    o.close();
    rmSync(d, { recursive: true, force: true });
  }, 20000);
});
