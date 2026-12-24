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

/** Contract prices apply to these only. The shop's service names carry the category. */
export const isDropOff = (serviceName: string) => /^drop-off\b/i.test(serviceName.trim());

/** Customers have no id, so a contract matches by name, ignoring case and extra spaces. */
export const customerKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export type Contract = {
  id: number;
  customerName: string;
  prices: { serviceId: number; priceCentavos: number }[];
};

export const findContract = (contracts: Contract[], customerName: string) =>
  contracts.find((c) => customerKey(c.customerName) === customerKey(customerName));

/** Price per load for this customer: the contract price on drop-off, else the shop price. */
export const customerPriceCentavos = (
  service: { id: number; name: string; pricePerLoadCentavos: number },
  customerName: string,
  contracts: Contract[],
): number =>
  (isDropOff(service.name) &&
    findContract(contracts, customerName)?.prices.find((p) => p.serviceId === service.id)
      ?.priceCentavos) ||
  service.pricePerLoadCentavos;

/** Forms send a positive number and a direction, never a minus sign. */
export const DIRECTIONS = ['add', 'deduct'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const signed = (direction: Direction, n: number) => (direction === 'deduct' ? -n : n);

export const PAYMENT_STATES = ['unpaid', 'partial', 'paid', 'voided'] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

export function paymentState(totalCentavos: number, paidCentavos: number): PaymentState {
  if (paidCentavos >= totalCentavos) return 'paid';
  return paidCentavos === 0 ? 'unpaid' : 'partial';
}

export const ORDER_STATUSES = ['received', 'claimed'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'Received',
  claimed: 'Claimed',
};

/** FR-7 / ADR-6: forward only. */
export const canTransition = (from: OrderStatus, to: OrderStatus) =>
  ORDER_STATUSES.indexOf(to) > ORDER_STATUSES.indexOf(from);
