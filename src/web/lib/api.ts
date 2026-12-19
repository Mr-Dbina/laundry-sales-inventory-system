import type { Permissions } from '../../shared/permissions';
import type { OrderStatus, PaymentState } from '../../shared/pricing';
import { setOnline } from './net';

export type ApiErrorBody = { code: string; message: string; details: unknown[] };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: unknown[] = [],
  ) {
    super(message);
  }
}

export const GENERIC_ERROR = 'Something went wrong. Please try again.';
export const OFFLINE_ERROR = "You're offline. Reconnect to save.";

let onUnauthorized: () => void = () => {};
/** Called on a 401 from any request except login/me (session expired mid-task). */
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

/** Typed fetch for the `{ success, data, error }` envelope. Throws ApiError. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    setOnline(false);
    throw new ApiError(0, 'NETWORK_ERROR', OFFLINE_ERROR);
  }
  setOnline(true);
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => null)) as {
    success: boolean;
    data: T;
    error: ApiErrorBody | null;
  } | null;
  if (res.ok && json?.success) return json.data;
  const err = json?.error;
  if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') onUnauthorized();
  throw new ApiError(
    res.status,
    err?.code ?? 'INTERNAL_ERROR',
    err?.message ?? GENERIC_ERROR,
    err?.details,
  );
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : GENERIC_ERROR);

/** Builds a query string, skipping empty values. */
export const qs = (params: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const qk = {
  me: ['me'] as const,
  orders: (params: object) => ['orders', params] as const,
  order: (id: number) => ['order', id] as const,
  services: ['services'] as const,
  addons: ['addons'] as const,
  items: (includeArchived: boolean) => ['items', includeArchived] as const,
  summary: (date: string) => ['summary', date] as const,
  series: (period: string) => ['series', period] as const,
  report: (name: string, params: object) => ['report', name, params] as const,
  users: ['users'] as const,
  settings: ['settings'] as const,
};

// ---- API shapes (TRD 3.3) ----
export type User = {
  id: number;
  username: string;
  displayName: string;
  role: 'owner' | 'staff';
  permissions: Permissions;
};

export type OrderSummary = {
  id: number;
  customerName: string;
  phone: string | null;
  serviceName: string;
  weightG: number;
  totalCentavos: number;
  paidCentavos: number;
  balanceCentavos: number;
  paymentState: PaymentState;
  status: OrderStatus;
  createdAt: string;
  claimedAt: string | null;
};

export type Order = OrderSummary & {
  serviceId: number;
  includesSoap: boolean;
  loads: number;
  pricePerLoadCentavos: number;
  baseCentavos: number;
  note: string | null;
  createdBy: number;
  createdByName: string | null;
  updatedAt: string;
};

export type OrderAddon = { addonId: number; addonName: string; priceCentavos: number; qty: number };

export type OrderDetail = {
  order: Order;
  addons: OrderAddon[];
  adjustments: {
    id: number;
    amountCentavos: number;
    reason: string;
    createdByName: string;
    createdAt: string;
  }[];
  payments: {
    id: number;
    amountCentavos: number;
    method: 'cash' | 'gcash';
    paidAt: string;
    recordedByName: string;
  }[];
  movements: {
    id: number;
    itemName: string;
    unit: string;
    deltaMilli: number;
    createdAt: string;
  }[];
};

export type Page<T> = {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type Service = {
  id: number;
  name: string;
  pricePerLoadCentavos: number;
  includesSoap: boolean;
  isActive: boolean;
  sortOrder: number;
  consumables: {
    itemId: number;
    itemName: string;
    unit: string;
    itemActive: boolean;
    qtyMilli: number;
  }[];
};

export type Addon = {
  id: number;
  name: string;
  priceCentavos: number;
  isActive: boolean;
  sortOrder: number;
  consumables: Service['consumables'];
};

export type Item = {
  id: number;
  name: string;
  unit: string;
  quantityMilli: number;
  lowStockThresholdMilli: number;
  isLow: boolean;
  isActive: boolean;
  /** Largest mapped use per load; null when unmapped (UI assumes the 1:10 default). */
  perLoadMilli?: number | null;
};

export type Summary = {
  date: string;
  salesTodayCentavos: number;
  ordersToday: number;
  collectedTodayCentavos: number;
  utangCentavos: number;
  activeOrders: { received: number; washing: number; ready: number };
  lowStockCount: number;
  recentOrders: OrderSummary[];
};

export type Series = {
  period: 'week' | 'month' | 'year';
  buckets: { key: string; label: string; salesCentavos: number; orders: number }[];
  totalSalesCentavos: number;
  totalOrders: number;
  previousTotalSalesCentavos: number;
  deltaPercent: number | null;
};

export type StaffUser = {
  id: number;
  username: string;
  displayName: string;
  role: 'owner' | 'staff';
  permissions: Permissions | null;
  isActive: boolean;
  lastLoginAt: string | null;
};

export type Settings = Record<
  | 'shop.name'
  | 'shop.address'
  | 'shop.phone'
  | 'app.theme_default'
  | 'backup.last_success_at'
  | 'backup.last_size_bytes'
  | 'backup.last_status'
  | 'backup.last_error',
  string | null
>;
