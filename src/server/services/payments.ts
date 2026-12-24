import { eq, sql } from 'drizzle-orm';
import type { Orm } from '../db/orm.js';
import { orders, payments } from '../db/schema.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import { getBillableOrder, toOrderSummary } from './orders.js';

export type PaymentInput = {
  amountCentavos: number;
  method: 'cash' | 'gcash';
  paidAt?: string;
  clientRequestId?: string | null;
};

/** API-23: amount ≤ balance; payment row, paid update, and audit in one transaction. */
export function recordPayment(orm: Orm, actorId: number, orderId: number, input: PaymentInput) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    if (input.clientRequestId) {
      const dup = t
        .select({ id: payments.id })
        .from(payments)
        .where(eq(payments.clientRequestId, input.clientRequestId))
        .get();
      if (dup)
        throw new AppError('DUPLICATE_REQUEST', 409, 'This payment was already recorded.', [
          { paymentId: dup.id },
        ]);
    }
    const order = getBillableOrder(t, orderId);
    const balance = order.totalCentavos - order.paidCentavos;
    if (input.amountCentavos > balance)
      throw new AppError(
        'OVERPAYMENT',
        409,
        `Amount is more than the remaining balance of ₱${(balance / 100).toFixed(2)}.`,
        [{ balanceCentavos: balance }],
      );
    const now = new Date().toISOString();
    const payment = t
      .insert(payments)
      .values({
        orderId,
        amountCentavos: input.amountCentavos,
        method: input.method,
        paidAt: input.paidAt ?? now,
        recordedBy: actorId,
        clientRequestId: input.clientRequestId ?? null,
        createdAt: now,
      })
      .returning()
      .get();
    const after = t
      .update(orders)
      .set({ paidCentavos: sql`${orders.paidCentavos} + ${input.amountCentavos}`, updatedAt: now })
      .where(eq(orders.id, orderId))
      .returning()
      .get()!;
    writeAudit(t, actorId, 'payment.recorded', 'payment', payment.id, {
      orderId,
      amountCentavos: payment.amountCentavos,
      method: payment.method,
    });
    return {
      payment: {
        id: payment.id,
        orderId,
        amountCentavos: payment.amountCentavos,
        method: payment.method,
        paidAt: payment.paidAt,
        recordedBy: actorId,
      },
      order: toOrderSummary(after),
    };
  });
}
