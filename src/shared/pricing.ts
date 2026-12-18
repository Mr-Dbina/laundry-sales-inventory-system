// FR-4 / ADR-4: integer math only. Shared so the New order preview matches the server exactly;
// the server always recomputes and ignores any client price (ADR-5).
export const MIN_CHARGED_WEIGHT_G = 7000; // A6: 7 kg minimum
export const MIN_WEIGHT_G = 10; // A7: entered to 0.01 kg
export const MAX_WEIGHT_G = 200_000; // 200 kg

export const chargedWeightG = (weightG: number) => Math.max(weightG, MIN_CHARGED_WEIGHT_G);

/** round(rate × charged / 1000) to the nearest centavo, half up. */
export function basePriceCentavos(rateCentavosPerKg: number, weightG: number): number {
  return Math.floor((rateCentavosPerKg * chargedWeightG(weightG) + 500) / 1000);
}

export type PaymentState = 'unpaid' | 'partial' | 'paid';

export function paymentState(totalCentavos: number, paidCentavos: number): PaymentState {
  if (paidCentavos >= totalCentavos) return 'paid';
  return paidCentavos === 0 ? 'unpaid' : 'partial';
}

export const ORDER_STATUSES = ['received', 'washing', 'ready', 'claimed'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** FR-7 / ADR-6: forward only, skips allowed (received → ready). */
export const canTransition = (from: OrderStatus, to: OrderStatus) =>
  ORDER_STATUSES.indexOf(to) > ORDER_STATUSES.indexOf(from);
