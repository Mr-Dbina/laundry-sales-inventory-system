import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Orm } from '../db/orm.js';
import {
  addonConsumables,
  addons,
  inventoryItems,
  serviceConsumables,
  services,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';

type ServiceRow = typeof services.$inferSelect;
export type ServiceInput = {
  name: string;
  pricePerLoadCentavos: number;
  includesSoap: boolean;
  sortOrder: number;
};
export type ServicePatch = Partial<ServiceInput & { isActive: boolean }>;

const toService = (s: ServiceRow) => ({
  id: s.id,
  name: s.name,
  pricePerLoadCentavos: s.pricePerLoadCentavos,
  includesSoap: s.includesSoap,
  isActive: s.isActive,
  sortOrder: s.sortOrder,
});

function getService(orm: Orm, id: number) {
  const s = orm.select().from(services).where(eq(services.id, id)).get();
  if (!s) throw new AppError('SERVICE_NOT_FOUND', 404, 'Service not found.');
  return s;
}

// CON-2: name unique regardless of case.
function assertNameFree(orm: Orm, name: string, exceptId?: number) {
  const clash = orm
    .select({ id: services.id })
    .from(services)
    .where(
      and(
        sql`lower(${services.name}) = lower(${name})`,
        exceptId ? ne(services.id, exceptId) : undefined,
      ),
    )
    .get();
  if (clash) throw new AppError('SERVICE_NAME_TAKEN', 409, 'A service with that name exists.');
}

function consumablesOf(orm: Orm, serviceId: number) {
  return orm
    .select({
      itemId: serviceConsumables.itemId,
      itemName: inventoryItems.name,
      unit: inventoryItems.unit,
      itemActive: inventoryItems.isActive,
      qtyMilli: serviceConsumables.qtyMilli,
    })
    .from(serviceConsumables)
    .innerJoin(inventoryItems, eq(inventoryItems.id, serviceConsumables.itemId))
    .where(eq(serviceConsumables.serviceId, serviceId))
    .orderBy(asc(inventoryItems.name))
    .all();
}

/** API-8: active and inactive, by sort order then name, with the soap mapping. */
export function listServices(orm: Orm) {
  return orm
    .select()
    .from(services)
    .orderBy(asc(services.sortOrder), asc(services.name))
    .all()
    .map((s) => ({ ...toService(s), consumables: consumablesOf(orm, s.id) }));
}

/** API-9. */
export function createService(orm: Orm, actorId: number, input: ServiceInput) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    assertNameFree(t, input.name);
    const now = new Date().toISOString();
    const row = t
      .insert(services)
      .values({ ...input, createdAt: now, updatedAt: now })
      .returning()
      .get();
    writeAudit(t, actorId, 'service.created', 'service', row.id, toService(row));
    return { ...toService(row), consumables: [] };
  });
}

/** API-10: audit keeps old and new values. */
export function updateService(orm: Orm, actorId: number, id: number, patch: ServicePatch) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getService(t, id);
    if (patch.name !== undefined) assertNameFree(t, patch.name, id);
    const after = t
      .update(services)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(eq(services.id, id))
      .returning()
      .get()!;
    writeAudit(t, actorId, 'service.updated', 'service', id, {
      old: toService(before),
      new: toService(after),
    });
    return { ...toService(after), consumables: consumablesOf(t, id) };
  });
}

/** A new item must be active; an archived item that is already mapped may stay (FAIL-18). */
function assertMappable(orm: Orm, items: { itemId: number }[], before: { itemId: number }[]) {
  const mapped = new Set(before.map((m) => m.itemId));
  const ids = items.map((i) => i.itemId);
  const found = ids.length
    ? orm.select().from(inventoryItems).where(inArray(inventoryItems.id, ids)).all()
    : [];
  for (const id of ids) {
    const item = found.find((f) => f.id === id);
    if (!item || (!item.isActive && !mapped.has(id)))
      throw new AppError('ITEM_NOT_FOUND', 404, 'Inventory item not found.', [{ itemId: id }]);
  }
}

/** API-11: replaces the mapping in one transaction. A new item must be active; an archived
 *  item that is already mapped may stay (FAIL-18). */
export function setConsumables(
  orm: Orm,
  actorId: number,
  serviceId: number,
  items: { itemId: number; qtyMilli: number }[],
) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    getService(t, serviceId);
    const before = consumablesOf(t, serviceId);
    assertMappable(t, items, before);
    t.delete(serviceConsumables).where(eq(serviceConsumables.serviceId, serviceId)).run();
    if (items.length)
      t.insert(serviceConsumables)
        .values(items.map((i) => ({ serviceId, ...i })))
        .run();
    writeAudit(t, actorId, 'service.consumables_set', 'service', serviceId, {
      old: before.map(({ itemId, qtyMilli }) => ({ itemId, qtyMilli })),
      new: items,
    });
    return { serviceId, consumables: consumablesOf(t, serviceId) };
  });
}

type AddonRow = typeof addons.$inferSelect;
export type AddonPatch = { priceCentavos?: number; isActive?: boolean };

const toAddon = (a: AddonRow) => ({
  id: a.id,
  name: a.name,
  priceCentavos: a.priceCentavos,
  isActive: a.isActive,
  sortOrder: a.sortOrder,
});

function addonConsumablesOf(orm: Orm, addonId: number) {
  return orm
    .select({
      itemId: addonConsumables.itemId,
      itemName: inventoryItems.name,
      unit: inventoryItems.unit,
      itemActive: inventoryItems.isActive,
      qtyMilli: addonConsumables.qtyMilli,
    })
    .from(addonConsumables)
    .innerJoin(inventoryItems, eq(inventoryItems.id, addonConsumables.itemId))
    .where(eq(addonConsumables.addonId, addonId))
    .orderBy(asc(inventoryItems.name))
    .all();
}

/** Active and inactive add-ons, by sort order then name, with the stock each one uses. */
export function listAddons(orm: Orm) {
  return orm
    .select()
    .from(addons)
    .orderBy(asc(addons.sortOrder), asc(addons.name))
    .all()
    .map((a) => ({ ...toAddon(a), consumables: addonConsumablesOf(orm, a.id) }));
}

/** Owner sets the stock one add-on uses per qty (default 100 milli = 0.1 unit). Replaces the
 *  mapping in one transaction, like setConsumables. */
export function setAddonConsumables(
  orm: Orm,
  actorId: number,
  addonId: number,
  items: { itemId: number; qtyMilli: number }[],
) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    if (!t.select({ id: addons.id }).from(addons).where(eq(addons.id, addonId)).get())
      throw new AppError('ADDON_NOT_FOUND', 404, 'Add-on not found.');
    const before = addonConsumablesOf(t, addonId);
    assertMappable(t, items, before);
    t.delete(addonConsumables).where(eq(addonConsumables.addonId, addonId)).run();
    if (items.length)
      t.insert(addonConsumables)
        .values(items.map((i) => ({ addonId, ...i })))
        .run();
    // Same audit shortcut as updateAddon: logged under entity 'service'.
    writeAudit(t, actorId, 'addon.consumables_set', 'service', addonId, {
      old: before.map(({ itemId, qtyMilli }) => ({ itemId, qtyMilli })),
      new: items,
    });
    return { addonId, consumables: addonConsumablesOf(t, addonId) };
  });
}

/** Owner changes an add-on price or hides it. Old orders keep their snapshot. */
export function updateAddon(orm: Orm, actorId: number, id: number, patch: AddonPatch) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = t.select().from(addons).where(eq(addons.id, id)).get();
    if (!before) throw new AppError('ADDON_NOT_FOUND', 404, 'Add-on not found.');
    const after = t
      .update(addons)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(eq(addons.id, id))
      .returning()
      .get()!;
    // shortcut: audit_log.entity_type CHECK has no 'addon'; logged as 'service' with action addon.updated.
    writeAudit(t, actorId, 'addon.updated', 'service', id, {
      old: toAddon(before),
      new: toAddon(after),
    });
    return toAddon(after);
  });
}
