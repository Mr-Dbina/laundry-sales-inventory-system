// ENUM-5 permission keys and A10 staff defaults (first four on, last two off).
export const PERMISSION_KEYS = [
  'orders.create',
  'orders.update_status',
  'payments.record',
  'inventory.view',
  'inventory.manage',
  'analytics.view',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type Permissions = Record<PermissionKey, boolean>;

export const DEFAULT_STAFF_PERMISSIONS: Permissions = {
  'orders.create': true,
  'orders.update_status': true,
  'payments.record': true,
  'inventory.view': true,
  'inventory.manage': false,
  'analytics.view': false,
};

export const ALL_PERMISSIONS = Object.fromEntries(
  PERMISSION_KEYS.map((k) => [k, true]),
) as Permissions;
