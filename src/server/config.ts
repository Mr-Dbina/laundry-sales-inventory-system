import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_PATH: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  COOKIE_SECURE: bool.default(false),
  TRUST_PROXY: bool.default(false),
  SHOP_TZ: z.string().min(1).default('Asia/Manila'),
  LOG_DIR: z.string().min(1).default('./logs'),
  // R2 backup vars are only needed by the backup job (Phase 5/9).
  BACKUP_R2_ENDPOINT: z.string().optional(),
  BACKUP_R2_BUCKET: z.string().optional(),
  BACKUP_R2_KEY_ID: z.string().optional(),
  BACKUP_R2_SECRET: z.string().optional(),
  BACKUP_DAILY: bool.default(false),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Treat empty strings from .env as missing so defaults and "required" checks apply.
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`Invalid or missing environment variable(s): ${names.join(', ')}`);
  }
  return result.data;
}
