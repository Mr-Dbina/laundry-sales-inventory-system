import type { Orm } from '../db/orm.js';
import { auditLog } from '../db/schema.js';

type EntityType = (typeof auditLog.$inferInsert)['entityType'];

export function writeAudit(
  orm: Orm,
  actorId: number,
  action: string,
  entityType: EntityType,
  entityId: number | null,
  details: Record<string, unknown> = {},
) {
  orm
    .insert(auditLog)
    .values({
      actorId,
      action,
      entityType,
      entityId,
      detailsJson: JSON.stringify(details),
      createdAt: new Date().toISOString(),
    })
    .run();
}
