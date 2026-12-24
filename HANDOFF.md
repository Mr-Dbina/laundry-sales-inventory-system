# LaundryTrack: handoff for the next AI

State as of 2026-12-23, `main` at `96b4ab7`. Read this file first, then the parts of `BLUEPRINT.md` your task touches.

## What this is

A sales and inventory web app for one laundry shop (A&A Laundry, Philippines). The developer's aunt owns the shop
and will use it daily. It runs on one Windows PC at the shop and works with no internet. The UI is English, money is
in pesos, and dates follow Manila time.

**Status:** features are complete (Phases 1–8 of 9). Phase 9, going live on the shop PC, is in progress.

## What to do next

These need the user (administrator rights, accounts, or the shop PC). Guide them; do not claim a step is done until it is checked.

1. Copy `C:\LaundryTrack` to the shop PC and install it there. Steps: `docs/runbook.md` section 8, "First transfer".
2. Run `scripts/windows/install-service.ps1` as Administrator: Windows service, 02:00 backup, stay awake. **Never run yet**, so watch for problems.
3. The owner signs in, changes the default password in Settings → Account, then enters stock through Inventory → Edit.
4. Online backup: create a Cloudflare R2 bucket and fill `BACKUP_R2_*` in `C:\LaundryTrack\app\.env` (runbook section 5). Until then backups stay on the same PC and Settings → Backup shows "failed".
5. Optional: remote access with Cloudflare Tunnel + Access, then an uptime monitor (runbook sections 3, 4, 6). The tunnel must point to the port in `.env` (3010), not 3000 as the runbook example shows.

Known gaps, not requested so far: no screen to edit the shop name (`PATCH /settings` exists), no forgotten-password
recovery, no forced change of the default password, no GitHub Actions CI although BLUEPRINT section 5.4 describes it.
The user's last message was cut off ("so the ai can..."), so ask what they want next.

## Two copies on this laptop: do not mix them up

|          | Project (development)                        | Install (goes to the shop)                                     |
| -------- | -------------------------------------------- | -------------------------------------------------------------- |
| Folder   | `C:\projects\laundry-sales-inventory-system` | `C:\LaundryTrack\app`                                          |
| Database | `data\laundry.db`, 10 test orders            | `C:\LaundryTrack\data\laundry.db`, no orders, soaps at 0 stock |
| Accounts | `admin`, `maria`                             | `admin` with the default password from `.env.example`          |
| Port     | set when started                             | 3010, in `.env`                                                |

Never copy the project database over the install: the user chose a clean start. Both `.env` files hold secrets. Do not print or commit them.

## Run and test

```powershell
npm run dev                      # http://localhost:5180; set $env:PORT='3010' first on this laptop
npm run build                    # needed before npm start or `npx playwright test`
$env:NODE_ENV='production'; $env:PORT='3010'; $env:COOKIE_SECURE='false'; npm start   # http://localhost:3010
npm run lint; npm run typecheck
npm test                         # Vitest: 191 passing
npm run test:e2e                 # builds, then Playwright: 21 passing, about 2 minutes
pwsh scripts/windows/deploy.ps1  # updates C:\LaundryTrack: backs up, builds, migrates; keeps .env and data
pwsh scripts/windows/smoke.ps1 -Base http://localhost:3010
```

Laptop quirks:

- Another app, YaniMed, uses ports 3000 and 3001. Do not stop it. Use 3010.
- Memory is low (about 700–800 MB free). Servers started by an AI tool were stopped twice. Have the user run the app in their own PowerShell window, and avoid running heavy jobs together.
- Run Vitest from an uppercase `C:\` path, or every suite can fail.
- Playwright tests run in order and share one database. One early failure causes later ones, including `/orders/1` 404s in `responsive.spec.ts`. Fix the first failure first.

## Code map

Node 24, TypeScript, Hono 5, SQLite (better-sqlite3 + Drizzle), Zod 4, React 19, Vite 8, Tailwind 4, TanStack Query, Recharts.

- `src/server/routes/`: HTTP endpoints under `/api/v1`, with validation. `src/server/services/`: business rules and transactions.
- `src/server/middleware/`: sessions, owner and permission checks, rate limits, Origin check, CSP headers.
- `src/shared/`: pricing, stock and permission rules used by both server and web.
- `src/web/pages/`, `components/ui.tsx` (house components: reuse these), `lib/api.ts` (fetch wrapper).
- `drizzle/`: numbered `.up.sql` / `.down.sql` pairs, now at 0019. Hand-written; do not edit one that has been applied.
- `tests/` (Vitest), `e2e/` (Playwright), `scripts/windows/` (deploy, service, smoke).

Responses look like `{ success, data, error }`. The web client treats a 401 as "session expired" and goes to Login, so use 400 for errors such as a wrong current password.

## Business rules that must hold

- **Price** = price per load × loads + add-ons. The server computes it and ignores client prices. Money is integer centavos.
- **Old text warning:** parts of `BLUEPRINT.md` still describe price per kg and a 7 kg minimum. That is superseded. Assumptions A8, A9c and A24–A26 in section G.2 are current.
- Orders keep a price snapshot, so later price changes never alter old orders.
- An order is Received or Claimed. The dashboard calls Received orders Unclaimed. Claimed is final.
- Order and payment rows are never removed. The owner can adjust the price, edit an order with no payments, void an order (money goes to 0, listed as `Owner — ₱0.00` in Reports) or soft-delete it. Neither one returns stock.
- Contract customers get fixed prices on drop-off services only, matched by customer name (Settings → Contracts). Drop-off is read from the service name.
- Overpayment is rejected, and the total can never drop below the amount paid.
- Stock is in thousandths of a unit. One load or soap add-on uses 65 (0.065 pc), so 1 pc is about 15 loads. Stock may go negative so a sale is never blocked, but a manual deduct cannot go below 0. Every item is counted in pcs.
- Drop-off services include soap, so they reject the Liquid detergent and Fabcon add-ons.
- One owner account. There is no screen or API to manage staff accounts. The role and permission checks on every endpoint stay.
- Times are stored in UTC and grouped by Manila day.

## Latest changes (2026-12-23)

- Sign-in animation: the logo flies to the sidebar and the dashboard cards rise. Code: `src/web/lib/enter.ts` and `.entering` in `src/web/styles/index.css`. It plays only when landing on the home page, because clicks are lost while it runs. Keep that rule.
- Dashboard redesign: Customers today, Sales by Category (orders per service), and Paid/Unpaid and Claimed/Unclaimed switches. Cash collected and total not paid are only in Reports.
- Staff page and `/users` API removed. Settings prices accept only numbers. The sidebar has a light/dark switch (knob right and gold = light).
- The shop laptop window is about 1268 px wide, so check the dashboard at that width, not only at 1440. The Inter font is bundled.
- Orders have two statuses (migration 0018). The History panel is gone from order detail. `C:\LaundryTrack` does not have this until `deploy.ps1` runs.
- New order button removed from the Dashboard at the user's request. It stays on Orders and in the empty state.
- Settings → Account: the owner changes their own password.
- The Vite proxy follows `PORT`.

## Working with this user

- Lead with the next action, keep replies short, use numbered steps and plain words.
- Keep changes small, reuse what exists, and add no features they did not ask for.
- Commit or push only when asked. They work directly on `main`.
- Ask before deleting data or touching the shop database. Back it up before any migration.
- Before saying "done", run lint, typecheck, Vitest and Playwright, and report real results.
- When a rule or screen changes, update `BLUEPRINT.md` too.
