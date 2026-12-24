// Drizzle table definitions for typed queries. The SQL in drizzle/*.up.sql is the source of
// truth for constraints; tests/schema.test.ts fails if columns here drift from the database.
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['owner', 'staff'] })
    .notNull()
    .default('staff'),
  permissionsJson: text('permissions_json').notNull().default('{}'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  lastLoginAt: text('last_login_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
});

export const services = sqliteTable('services', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  pricePerLoadCentavos: integer('price_centavos_per_load').notNull(),
  includesSoap: integer('includes_soap', { mode: 'boolean' }).notNull().default(false),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const inventoryItems = sqliteTable('inventory_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  quantityMilli: integer('quantity_milli').notNull().default(0),
  lowStockThresholdMilli: integer('low_stock_threshold_milli').notNull().default(0),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const serviceConsumables = sqliteTable(
  'service_consumables',
  {
    serviceId: integer('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    itemId: integer('item_id')
      .notNull()
      .references(() => inventoryItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    qtyMilli: integer('qty_milli').notNull(),
  },
  (t) => [primaryKey({ columns: [t.serviceId, t.itemId] })],
);

export const orders = sqliteTable('orders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clientRequestId: text('client_request_id').unique(),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone'),
  serviceId: integer('service_id')
    .notNull()
    .references(() => services.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  serviceName: text('service_name').notNull(),
  includesSoap: integer('includes_soap', { mode: 'boolean' }).notNull().default(false),
  weightG: integer('weight_g').notNull(),
  chargedWeightG: integer('charged_weight_g').notNull(), // legacy (old 7 kg minimum), not priced
  pricePerLoadCentavos: integer('price_centavos_per_load').notNull(),
  loads: integer('loads').notNull().default(1),
  baseCentavos: integer('base_centavos').notNull(),
  totalCentavos: integer('total_centavos').notNull(),
  paidCentavos: integer('paid_centavos').notNull().default(0),
  status: text('status', { enum: ['received', 'claimed'] })
    .notNull()
    .default('received'),
  note: text('note'),
  createdBy: integer('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  claimedAt: text('claimed_at'),
  voidedAt: text('voided_at'),
  deletedAt: text('deleted_at'),
});

export const contracts = sqliteTable('contracts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  customerName: text('customer_name').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
});

export const contractPrices = sqliteTable(
  'contract_prices',
  {
    contractId: integer('contract_id')
      .notNull()
      .references(() => contracts.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    serviceId: integer('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    priceCentavos: integer('price_centavos').notNull(),
  },
  (t) => [primaryKey({ columns: [t.contractId, t.serviceId] })],
);

export const addons = sqliteTable('addons', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  priceCentavos: integer('price_centavos').notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const orderAddons = sqliteTable(
  'order_addons',
  {
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    addonId: integer('addon_id')
      .notNull()
      .references(() => addons.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    addonName: text('addon_name').notNull(),
    priceCentavos: integer('price_centavos').notNull(),
    qty: integer('qty').notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.addonId] })],
);

export const addonConsumables = sqliteTable(
  'addon_consumables',
  {
    addonId: integer('addon_id')
      .notNull()
      .references(() => addons.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    itemId: integer('item_id')
      .notNull()
      .references(() => inventoryItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    qtyMilli: integer('qty_milli').notNull(),
  },
  (t) => [primaryKey({ columns: [t.addonId, t.itemId] })],
);

export const orderAdjustments = sqliteTable('order_adjustments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  orderId: integer('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  amountCentavos: integer('amount_centavos').notNull(),
  reason: text('reason').notNull(),
  createdBy: integer('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  createdAt: text('created_at').notNull(),
});

export const payments = sqliteTable('payments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  orderId: integer('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  amountCentavos: integer('amount_centavos').notNull(),
  method: text('method', { enum: ['cash', 'gcash'] }).notNull(),
  paidAt: text('paid_at').notNull(),
  recordedBy: integer('recorded_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  clientRequestId: text('client_request_id').unique(),
  createdAt: text('created_at').notNull(),
});

export const inventoryMovements = sqliteTable('inventory_movements', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  itemId: integer('item_id')
    .notNull()
    .references(() => inventoryItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  deltaMilli: integer('delta_milli').notNull(),
  reason: text('reason', { enum: ['sale', 'restock', 'adjustment'] }).notNull(),
  orderId: integer('order_id').references(() => orders.id, {
    onDelete: 'set null',
    onUpdate: 'cascade',
  }),
  note: text('note'),
  createdBy: integer('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  createdAt: text('created_at').notNull(),
});

export const auditLog = sqliteTable('audit_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  actorId: integer('actor_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
  action: text('action').notNull(),
  entityType: text('entity_type', {
    enum: ['order', 'user', 'service', 'item', 'payment', 'adjustment', 'settings'],
  }).notNull(),
  entityId: integer('entity_id'),
  detailsJson: text('details_json').notNull().default('{}'),
  createdAt: text('created_at').notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});
