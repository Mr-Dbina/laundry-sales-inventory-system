// Creates the single owner account from OWNER_USERNAME / OWNER_PASSWORD (A23 defaults in
// .env.example). Refuses if an owner already exists.
import { z } from 'zod';
import { loadConfig } from '../src/server/config.js';
import { openDb } from '../src/server/db/client.js';
import { migrateUp } from '../src/server/db/migrate.js';
import { hashPassword } from '../src/server/services/password.js';

const input = z
  .object({
    OWNER_USERNAME: z.string().trim().min(3).max(40),
    OWNER_PASSWORD: z.string().min(8).max(200),
  })
  .safeParse(process.env);
if (!input.success) {
  const names = [...new Set(input.error.issues.map((i) => String(i.path[0])))];
  console.error(`Invalid or missing environment variable(s): ${names.join(', ')}`);
  process.exit(1);
}

const db = openDb(loadConfig().DATABASE_PATH);
migrateUp(db);
const existing = db.prepare("SELECT username FROM users WHERE role = 'owner'").get() as
  { username: string } | undefined;
if (existing) {
  console.error(`Refused: an owner account already exists (${existing.username}).`);
  process.exit(1);
}

const now = new Date().toISOString();
const passwordHash = await hashPassword(input.data.OWNER_PASSWORD);
db.prepare(
  `INSERT INTO users (username, display_name, password_hash, role, permissions_json, is_active,
                      created_at, updated_at)
   VALUES (?, 'Owner', ?, 'owner', '{}', 1, ?, ?)`,
).run(input.data.OWNER_USERNAME.toLowerCase(), passwordHash, now, now);
console.log(`Owner account "${input.data.OWNER_USERNAME.toLowerCase()}" created.`);
db.close();
