import { eq } from 'drizzle-orm';
import type { Orm } from '../db/orm.js';
import { orderAdjustments, orders } from '../db/schema.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import { getBillableOrder, toOrderSummary } from './orders.js';

/** API-22: owner-only signed correction; the total may never drop below what is paid. */
export function addAdjustment(
  orm: Orm,
  actorId: number,
  orderId: number,
  input: { amountCentavos: number; reason: string },
) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const order = getBillableOrder(t, orderId);
    const newTotal = order.totalCentavos + input.amountCentavos;
    if (newTotal < order.paidCentavos)
      throw new AppError(
        'TOTAL_BELOW_PAID',
        409,
        'This would make the total lower than the amount already paid.',
        [{ paidCentavos: order.paidCentavos, totalCentavos: order.totalCentavos }],
      );
    const now = new Date().toISOString();
    const adjustment = t
      .insert(orderAdjustments)
      .values({
        orderId,
        amountCentavos: input.amountCentavos,
        reason: input.reason,
        createdBy: actorId,
        createdAt: now,
      })
      .returning()
      .get();
    const after = t
      .update(orders)
      .set({ totalCentavos: newTotal, updatedAt: now })
      .where(eq(orders.id, orderId))
      .returning()
      .get()!;
    writeAudit(t, actorId, 'order.adjusted', 'adjustment', adjustment.id, {
      orderId,
      amountCentavos: input.amountCentavos,
      reason: input.reason,
      oldTotalCentavos: order.totalCentavos,
      newTotalCentavos: newTotal,
    });
    return { adjustment, order: toOrderSummary(after) };
  });
}
