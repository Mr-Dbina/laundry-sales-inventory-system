import { inArray, sql } from 'drizzle-orm';
import type { Orm } from '../db/orm.js';
import { settings } from '../db/schema.js';
import { writeAudit } from './audit.js';

// TBL-11 keys. Only EDITABLE_KEYS are writable through API-33; backup.* is written by the
// backup script.
export const EDITABLE_KEYS = [
  'shop.name',
  'shop.address',
  'shop.phone',
  'app.theme_default',
] as const;
export const BACKUP_KEYS = [
  'backup.last_success_at',
  'backup.last_size_bytes',
  'backup.last_status',
  'backup.last_error',
] as const;
export type EditableKey = (typeof EDITABLE_KEYS)[number];
type Key = EditableKey | (typeof BACKUP_KEYS)[number];

/** API-32: every known key, null when unset. */
export function getSettings(orm: Orm) {
  const keys: readonly Key[] = [...EDITABLE_KEYS, ...BACKUP_KEYS];
  const rows = orm
    .select()
    .from(settings)
    .where(inArray(settings.key, [...keys]))
    .all();
  return Object.fromEntries(
    keys.map((k) => [k, rows.find((r) => r.key === k)?.value ?? null]),
  ) as Record<Key, string | null>;
}

/** Upserts keys without validation; callers validate (API-33 route, backup script). */
export function writeSettings(orm: Orm, values: Partial<Record<Key, string>>) {
  const now = new Date().toISOString();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    orm
      .insert(settings)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: sql`excluded.value`, updatedAt: now },
      })
      .run();
  }
}

/** API-33. */
export function updateSettings(
  orm: Orm,
  actorId: number,
  values: Partial<Record<EditableKey, string>>,
) {
  return orm.transaction((tx) => {
    const t = tx as Orm;
    const before = getSettings(t);
    writeSettings(t, values);
    writeAudit(t, actorId, 'settings.updated', 'settings', null, {
      old: Object.fromEntries(Object.keys(values).map((k) => [k, before[k as EditableKey]])),
      new: values,
    });
    return getSettings(t);
  });
}
