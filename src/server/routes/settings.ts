import { Hono } from 'hono';
import { z } from 'zod';
import type { Orm } from '../db/orm.js';
import { requireOwner } from '../middleware/auth.js';
import { parseBody } from '../middleware/validate.js';
import { getSettings, updateSettings } from '../services/settings.js';
import type { AppEnv } from '../types.js';

// Unknown keys (including backup.*) are rejected: validated keys only.
const patchSchema = z
  .object({
    'shop.name': z.string().trim().min(1, 'Shop name is required.').max(80).optional(),
    'shop.address': z.string().trim().max(200).optional(),
    'shop.phone': z.string().trim().max(20).optional(),
    'app.theme_default': z.enum(['dark', 'light']).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update.');

/** API-32, API-33: owner only. */
export function settingsRoutes(orm: Orm) {
  const app = new Hono<AppEnv>();
  app.use('/settings', requireOwner);

  app.get('/settings', (c) => c.json({ success: true, data: getSettings(orm), error: null }));

  app.patch('/settings', async (c) => {
    const body = await parseBody(c, patchSchema);
    const data = updateSettings(orm, c.get('user')!.id, body);
    return c.json({ success: true, data, error: null });
  });

  return app;
}
