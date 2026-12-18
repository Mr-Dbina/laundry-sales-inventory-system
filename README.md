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

## Scripts

| Script                               | Does                                |
| ------------------------------------ | ----------------------------------- |
| `dev`                                | API with reload + Vite dev server   |
| `build`                              | Builds `dist/web` and `dist/server` |
| `start`                              | Runs the built server               |
| `lint` / `format` / `typecheck`      | ESLint / Prettier / TypeScript      |
| `test`                               | Vitest                              |
| `db:migrate`, `seed`, `create-owner` | Phase 2 (stubs for now)             |

## Common problems

- Port 3000 busy: change `PORT` in `.env`.
- "Invalid or missing environment variable(s): X": set X in `.env`.
- `COOKIE_SECURE=true` on localhost breaks login: set it to `false` locally.
