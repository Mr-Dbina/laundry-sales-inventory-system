// FR-4 / ADR-4: integer math only. Shared so the New order preview matches the server exactly;
// the server always recomputes and ignores any client price (ADR-5).
export const MIN_CHARGED_WEIGHT_G = 7000; // legacy A6: still stored in orders.charged_weight_g
export const MAX_WEIGHT_G = 200_000; // 200 kg: orders.weight_g CHECK (0005)
export const LOAD_WEIGHT_G = 8000; // owner, 2026-12-19: the shop bills by load, 1 load = 8 kg
export const MAX_LOADS = 50;
export const MAX_ADDON_QTY = 50;

export const chargedWeightG = (weightG: number) => Math.max(weightG, MIN_CHARGED_WEIGHT_G);
/** Weight is no longer entered; orders.weight_g is still NOT NULL, so store loads × 8 kg (capped by its CHECK). */
export const loadWeightG = (loads: number) => Math.min(loads * LOAD_WEIGHT_G, MAX_WEIGHT_G);

// Drop-off services include liquid detergent and fabcon, so those two add-ons are self-service only.
const SOAP_ADDONS = ['liquid detergent', 'fabcon'];
export const addonFitsService = (addonName: string, includesSoap: boolean) =>
  !includesSoap || !SOAP_ADDONS.includes(addonName.trim().toLowerCase());

export type AddonLine = { priceCentavos: number; qty: number };

/** Shop prices per load: price × loads + each add-on price × qty. */
export function basePriceCentavos(
  pricePerLoadCentavos: number,
  loads: number,
  addons: AddonLine[] = [],
): number {
  return pricePerLoadCentavos * loads + addons.reduce((sum, a) => sum + a.priceCentavos * a.qty, 0);
}

export type PaymentState = 'unpaid' | 'partial' | 'paid';

export function paymentState(totalCentavos: number, paidCentavos: number): PaymentState {
  if (paidCentavos >= totalCentavos) return 'paid';
  return paidCentavos === 0 ? 'unpaid' : 'partial';
}

export const ORDER_STATUSES = ['received', 'claimed'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/** 'received' is the stored code for Unclaimed (MIG-18). */
export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'Unclaimed',
  claimed: 'Claimed',
};

/** FR-7 / ADR-6: forward only. */
export const canTransition = (from: OrderStatus, to: OrderStatus) =>
  ORDER_STATUSES.indexOf(to) > ORDER_STATUSES.indexOf(from);
