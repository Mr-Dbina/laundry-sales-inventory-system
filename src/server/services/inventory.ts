import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { signed, type Direction } from '../../shared/pricing.js';
import type { Orm } from '../db/orm.js';
import {
  addonConsumables,
  inventoryItems,
  inventoryMovements,
  serviceConsumables,
} from '../db/schema.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';

type ItemRow = typeof inventoryItems.$inferSelect;
export type ItemInput = { name: string; unit: string; lowStockThresholdMilli: number };
export type ItemPatch = Partial<
  ItemInput & { isActive: boolean; stock: { direction: Direction; qtyMilli: number } }
>;

// US-14 / FR-16: low when quantity is at or below the threshold.
export const isLow = (i: Pick<ItemRow, 'quantityMilli' | 'lowStockThresholdMilli'>) =>
  i.quantityMilli <= i.lowStockThresholdMilli;

const toItem = (i: ItemRow) => ({
  id: i.id,
  name: i.name,
  unit: i.unit,
  quantityMilli: i.quantityMilli,
  lowStockThresholdMilli: i.lowStockThresholdMilli,
  isLow: isLow(i),
  isActive: i.isActive,
  updatedAt: i.updatedAt,
});

function getItem(orm: Orm, id: number) {
  const i = orm.select().from(inventoryItems).where(eq(inventoryItems.id, id)).get();
  if (!i) throw new AppError('ITEM_NOT_FOUND', 404, 'Inventory item not found.');
  return i;
}

// CON-3: name unique among active items, case-insensitive.
function assertNameFree(orm: Orm, name: string, exceptId?: number) {
  const clash = orm
    .select({ id: inventoryItems.id })
    .from(inventoryItems)
    .where(
      and(
        eq(inventoryItems.isActive, true),
        sql`lower(${inventoryItems.name}) = lower(${name})`,
        exceptId ? ne(inventoryItems.id, exceptId) : undefined,
      ),
    )
    .get();
  if (clash) throw new AppError('ITEM_NAME_TAKEN', 409, 'An active item with that name exists.');
}

/** API-12. */
export function listItems(orm: Orm, includeArchived: boolean) {
  return orm
    .select()
    .from(inventoryItems)
    .where(includeArchived ? undefined : eq(inventoryItems.isActive, true))
    .orderBy(asc(inventoryItems.name))
    .all()
    .map((i) => ({ ...toItem(i), perLoadMilli: perLoadMilli(orm, i.id) }));
}

/** Usage per load for the loads estimate: the largest service mapping, else the largest
 *  add-on mapping, else null (the UI then uses the 15-loads-per-pc default). */
function perLoadMilli(orm: Orm, itemId: number): number | null {
  const max = (t: typeof serviceConsumables | typeof addonConsumables) =>
    orm
      .select({ m: sql<number | null>`max(${t.qtyMilli})` })
      .from(t)
      .where(eq(t.itemId, itemId))
      .get()?.m ?? null;
  return max(serviceConsumables) ?? max(addonConsumables);
}

/** API-13. */
export function createItem(orm: Orm, actorId: number, input: ItemInput) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    assertNameFree(t, input.name);
    const now = new Date().toISOString();
    const row = t
      .insert(inventoryItems)
      .values({ ...input, createdAt: now, updatedAt: now })
      .returning()
      .get();
    writeAudit(t, actorId, 'item.created', 'item', row.id, input);
    return toItem(row);
  });
}

/** API-14: archiving keeps service mappings (FAIL-18). `stock` also moves stock; if that fails,
 *  the field changes roll back too. */
export function updateItem(orm: Orm, actorId: number, id: number, { stock, ...patch }: ItemPatch) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getItem(t, id);
    const willBeActive = patch.isActive ?? before.isActive;
    if (willBeActive && (patch.name !== undefined || (patch.isActive && !before.isActive)))
      assertNameFree(t, patch.name ?? before.name, id);
    const after = t
      .update(inventoryItems)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(eq(inventoryItems.id, id))
      .returning()
      .get()!;
    writeAudit(t, actorId, 'item.updated', 'item', id, { old: toItem(before), new: toItem(after) });
    if (!stock) return toItem(after);
    const delta = signed(stock.direction, stock.qtyMilli);
    return moveStock(t, actorId, id, 'adjustment', delta, 'manual adjustment').item;
  });
}

/** Soft delete: hidden from every list, order history and movements stay. Its soap mappings go
 *  too, so a deleted item is never deducted again. */
export function deleteItem(orm: Orm, actorId: number, id: number) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    getItem(t, id);
    t.update(inventoryItems)
      .set({ isActive: false, updatedAt: new Date().toISOString() })
      .where(eq(inventoryItems.id, id))
      .run();
    t.delete(serviceConsumables).where(eq(serviceConsumables.itemId, id)).run();
    t.delete(addonConsumables).where(eq(addonConsumables.itemId, id)).run();
    writeAudit(t, actorId, 'item.deleted', 'item', id);
    return { id };
  });
}

/** API-15 / API-16: movement, quantity, and audit in one transaction. Sales may take
 *  stock below zero (A14), a manual deduct may not. */
export function moveStock(
  orm: Orm,
  actorId: number,
  id: number,
  reason: 'restock' | 'adjustment',
  deltaMilli: number,
  note: string | null,
) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getItem(t, id);
    if (deltaMilli < 0 && before.quantityMilli + deltaMilli < 0)
      throw new AppError(
        'INSUFFICIENT_STOCK',
        409,
        'You cannot deduct more than the current stock.',
        [{ quantityMilli: before.quantityMilli }],
      );
    const now = new Date().toISOString();
    const after = t
      .update(inventoryItems)
      .set({ quantityMilli: sql`${inventoryItems.quantityMilli} + ${deltaMilli}`, updatedAt: now })
      .where(eq(inventoryItems.id, id))
      .returning()
      .get()!;
    const movement = t
      .insert(inventoryMovements)
      .values({ itemId: id, deltaMilli, reason, note, createdBy: actorId, createdAt: now })
      .returning()
      .get();
    writeAudit(t, actorId, `item.${reason}`, 'item', id, {
      deltaMilli,
      note,
      quantityMilli: after.quantityMilli,
    });
    return {
      item: toItem(after),
      movement: {
        id: movement.id,
        deltaMilli,
        reason,
        note,
        createdAt: now,
      },
    };
  });
}
