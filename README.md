# LaundryTrack

Offline-first laundry shop sales tracker. Full spec: [BLUEPRINT.md](BLUEPRINT.md).

## Setup (Windows, PowerShell 7)

Prerequisites: Node 24 LTS, Git.

```powershell
cd C:\Projects\laundry-sales-inventory-system
copy .env.example .env
# edit .env: set DATABASE_PATH (e.g. ./data/laundry.db) and SESSION_SECRET (32+ chars)
npm install
npm run db:migrate
npm run seed
npm run create-owner
npm run dev
```

- App (dev): http://localhost:5173 — API: http://localhost:3000/api/v1/health
- Production: `npm run build`, then `npm start` (serves the app on http://localhost:3000)
- Deployment (Windows service, Cloudflare Tunnel + Access, backups, restore, monitoring): [docs/runbook.md](docs/runbook.md). Scripts: `scripts/windows/deploy.ps1`, `install-service.ps1` (admin), `smoke.ps1`.

## Scripts

| Script                          | Does                                                         |
| ------------------------------- | ------------------------------------------------------------ |
| `dev`                           | API with reload + Vite dev server                            |
| `build`                         | Builds `dist/web` and `dist/server`                          |
| `start`                         | Runs the built server                                        |
| `lint` / `format` / `typecheck` | ESLint / Prettier / TypeScript                               |
| `test`                          | Vitest unit + integration tests (temp DBs, R2 mocked)        |
| `test:coverage`                 | Vitest with coverage on `src/server/services` (fails < 90%)  |
| `test:e2e`                      | Builds, then Playwright E2E on a temp DB (port 3199)         |
| `test:all`                      | `test` then `test:e2e`: the single full test command         |
| `perf`                          | NFR-1 benchmark: 15,000 orders in a temp DB, p50/p95 per API |
| `db:migrate` / `db:rollback`    | Apply pending migrations / revert the latest one             |
| `seed`, `create-owner`          | Seed services; create the first owner account                |
| `backup`                        | Snapshot the DB, upload to R2, prune old copies              |

Tests never touch `DATABASE_PATH` and never call R2. First Playwright run: `npx playwright install chromium`.

## Common problems

- Port 3000 busy: change `PORT` in `.env`.
- "Invalid or missing environment variable(s): X": set X in `.env`.
- `COOKIE_SECURE`: `true` behind the tunnel. Chrome/Edge also accept it on `http://localhost:3000` (checked 2026-12-19). It breaks over a plain-HTTP LAN IP, and in dev on port 5173 keep `false`.
- Vitest "failed to find the runner" (seen once right after adding imports mid-session; not reproducible on a clean or cold-cache run): rerun `npm test`; if it repeats, delete `node_modules/.vite/vitest`.
