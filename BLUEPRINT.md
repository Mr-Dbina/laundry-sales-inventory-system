# LAUNDRYTRACK — PRODUCT BLUEPRINT

Offline-first laundry shop sales tracker. This file is the brain of the app: product, architecture, screens, database, and build plan.

---

## G. Global Header

### G.1 Project Info

| Field | Value |
|---|---|
| Product name | LaundryTrack (working name; shop name is set in Settings) |
| Type | Offline-first web app on the store PC, remote access through Cloudflare Tunnel |
| Author | Chris |
| Version | 1.0 |
| Last updated | 2026-12-18 |
| Status | Approved |

### G.2 Assumptions Register

| # | Type | Item | Doc | Impact if wrong |
|---|---|---|---|---|
| A1 | Assumption | Working product name is LaundryTrack; the shop name is editable in Settings | All | Cosmetic only |
| A2 | Constraint | One shop, one counter PC, one SQLite database | All | Multi-branch would need a new architecture |
| A3 | Assumption | Currency is PHP (₱); timezone is Asia/Manila; day boundaries follow Manila time | 1, 2, 4 | Wrong day grouping in analytics |
| A4 | Constraint | The store PC is on during shop hours; remote access dies when the PC is off | 2, 5 | Owner cannot view remotely while PC is off |
| A5 | Constraint | Postgres/Neon is not used in v1; nightly backup goes to Cloudflare R2 | 2, 5 | Adding Postgres later needs a new sync phase |
| A6 | Superseded (2026-12-19) | Minimum charge is 7 kg per order for every service. Replaced by per-load pricing (MIG-10); `charged_weight_g` is still stored but not priced | 1, 2, 4 | — |
| A7 | Assumption | Weight is entered to 0.01 kg (10 g); totals round to the nearest centavo | 1, 2 | Price differs by a few centavos |
| A8 | Resolved (2026-12-19) | Real shop prices supplied by owner: price per load × loads + add-ons (MIG-10, MIG-11); example per-kg services deactivated | 2, 4 | — |
| A9 | Resolved (2026-12-19) | Owner ratio 1:10: 1 unit = 10 loads, so 0.1 unit (100 milli) per load. Drop-off deducts liquid detergent + fabcon × loads; liquid detergent, fabcon and zonrox add-ons deduct × qty; dryer extension deducts nothing. Defaults written by `npm run seed` (scripts/seed-consumables.sql); owner edits in Settings > Soap mapping. An empty mapping still deducts nothing | 1, 4 | — |
| A9b | Resolved (2026-12-19) | Supersedes A9's ratio: soaps are counted in pcs; 1 pc = 10 L = 15 loads, so 67 milli (1/15 pc) per load or add-on. MIG-14 converts the seeded soap items L → pcs (stock ÷ 10) and the seeded 100-milli mappings to 67. The loads estimate rounds to the nearest load (1 pc → ~15). Settings > Soap mapping is edited as whole "loads per unit" | 1, 4 | — |
| A9c | Resolved (2026-12-19) | Supersedes A9b's amount: soap use is 65 milli (0.065 pc, 65 mL of a 1,000 mL pc) per load or add-on, so 1 pc ≈ 15.38 → "1 pc · ~15 loads". MIG-16 moves the 67 default mappings to 65 (owner edits kept) and sets the 3 soaps stuck at exactly 10 pcs (adjusted up after MIG-15 had already made 10 L = 1 pc) back to 1 pc with a -9 pcs ledger adjustment. Settings: 15 loads per unit saves as 65. Sidebar footer: mode toggle, Sign out, then `owner` / `staff:<name>` | 1, 4 | — |
| A24 | Resolved (2026-12-19) | Owner UI simplification: inventory units are only kg, L or pcs (normalized server-side); low-stock threshold is a whole number; restock/adjust have no note field (adjust stores "manual adjustment"); deleting an item or a staff account is a soft delete (item: `is_active = 0` and its soap mappings removed; staff: `deleted_at` set, username renamed `name#id` so it can be reused, owner protected). UI says "Not paid" for utang; API paths keep `utang`. Settings tabs: Services (active only), Soap mapping, Backup; theme is a sidebar light/dark toggle; the sidebar no longer collapses | 1, 2, 3 | — |
| A25 | Resolved (2026-12-19) | Owner UI fixes: the custom Select shows its label above the box like other fields; Orders has no From/To date filter (Reports keeps its range); New order has no Note field (API still accepts `note`); Settings > Services has no Active switch. Both Drop-off services had been switched off with that switch and vanished from New order; MIG-15 turns the 7 shop services back on and re-converts soaps re-created in litres to pcs (10 L = 1 pc) | 1, 2, 4 | — |
| A26 | Resolved (2026-12-19) | Owner order simplification: Weight (kg) is gone from New order, Edit order, Order detail, Orders, Reports and the orders CSV; the API no longer takes or returns `weightG`, and the server stores `weight_g` = loads × 8 kg (capped at 200 kg by its CHECK). Adjust price Reason is optional (blank saves "No reason given"). Reports > Not paid has no Age column (table or CSV). One Dryer extension (₱25) replaces the self-service and drop-off rows, plus a Wash extension (₱25); neither deducts stock (MIG-17 deactivates the old rows). Drop-off services (`includes_soap`) hide and reject the Liquid detergent and Fabcon add-ons; switching service clears hidden add-on quantities | 1, 2, 3, 4 | — |
| A27 | Resolved (2026-12-23) | Owner: orders have two statuses, Unclaimed and Claimed. Unclaimed is stored as `received`; MIG-18 (0018) moves washing/ready orders to it, and the CHECK still lists the unused codes. The dashboard "In progress" card is replaced by "Payments" (Unpaid / Paid tabs; partly paid counts as unpaid). The order detail History panel and the API's `movements` field are removed; stock movements and the audit log are still recorded | 1, 2, 3, 4 | — |
| A28 | Resolved (2026-12-23) | Owner: supersedes A27 wording. The stored `received` status is shown as "Received" (order detail, Orders, CSV); the dashboard switch calls it Unclaimed. The Staff page, the `/users` API and staff account management are removed; roles and permission checks stay in the server. The dashboard shows customers today (distinct names) and orders per service, and no longer shows cash collected or total utang (both are in Reports) | 1, 2, 3 | Staff accounts would again need a screen and API to manage them |
| A10 | Assumption | Staff permission keys: create order, update status, record payment, view inventory, manage inventory, view analytics. Defaults: first four on, last two off | 1, 2, 4 | Access too wide or too narrow; owner can toggle |
| A11 | Constraint | Sale date = order creation date; cash collected = payment date; they are reported separately | 1, 2, 4 | Mixing them would distort the graph |
| A29 | Resolved (2026-12-25) | Owner: supersedes A12. The owner can void an order (own laundry: total, paid and balance become 0, stock stays deducted, payments no longer count, Reports shows `Owner — ₱0.00`) and soft-delete an order (`orders.deleted_at`; stock stays deducted). Both are final. Price and stock adjustments take a direction (`add` or `deduct`) and a positive number. Contract customers (Settings > Contracts) get fixed prices on drop-off services only, matched by customer name; orders keep their price snapshot. MIG-19 (0019) | 1, 2, 3, 4 | A wrong void or delete needs a database fix |
| A30 | Resolved (2026-12-25) | Owner: every inventory item is counted in pcs only (supersedes the units in A24). Restock and Adjust merged into the Edit item form (`PATCH /inventory-items/:id` takes an optional `stock: { direction, qtyMilli }`, saved in one transaction). A manual deduct cannot go below 0; sales still can (A14). Reports has a General tab (`GET /reports/general?from&to`): one row per order created in the range with name, date, service, payment methods and total paid; voided orders show `Owner — ₱0.00` | 1, 2, 3, 4 | — |
| A31 | Resolved (2026-12-25) | Owner: Reports exports are PDF tables, not CSV, on all four tabs; the button says Export file. The server builds them with pdfkit (`src/server/lib/pdf.ts`). Every delete, remove and void uses the shared `ConfirmDialog` | 1, 2, 3 | The built-in PDF font has no ₱ or emoji, so amounts are labelled PHP |
| A12 | Superseded by A29 | No cancellation, void, or refund. Owner-only price adjustments and owner-only edits of unpaid orders | 1, 2, 4 | Money corrections need another mechanism |
| A13 | Assumption | Orders store a price snapshot; later rate changes never alter history | 2, 4 | Reports would change retroactively |
| A14 | Assumption | Negative stock is allowed so sales never block; owner sees a warning | 1, 2 | Stock count can go below zero |
| A15 | Constraint | Customer name is required and is the identifier; phone is optional; internal order number is shown for disambiguation | 1, 3 | Duplicate names are harder to tell apart |
| A16 | Constraint | No printing in v1 | 1 | Claim tickets remain manual |
| A17 | Assumption | Exactly one owner account; any number of staff accounts | 1, 2 | More owners would need role changes |
| A18 | Assumption | Staff see all orders, not only orders they created | 1, 3 | Per-staff filtering would be added later |
| A19 | Assumption | Utang stays until paid; no write-off | 1, 2 | Old debts stay on the dashboard |
| A20 | Assumption | Data is kept indefinitely; no purge job | 4 | Database grows slowly |
| A21 | Assumption | Supported browsers: current Chrome and Edge, Safari 16+, Android Chrome | 1, 2 | Older devices may break |
| A22 | Assumption | Cloudflare Access protects the remote hostname; local use is on the PC itself | 2, 5 | Exposed tunnel without Access is unsafe |
| A23 | Assumption | Owner account defaults to username "admin", password "12345678", set in .env.example and created by create-owner; owner changes it in Settings → Account | 2, 4 | Weak default password if never changed |

### G.3 Glossary

| Term | Meaning |
|---|---|
| Order | One customer drop-off: name, service, weight, price, status, payments |
| Service | One of 7 fixed laundry services, each with its own rate per kg |
| Load | One order's batch of clothes |
| Base price | Charged kg × service rate, before adjustments |
| Adjustment | Signed peso correction on an order, with a reason; owner only |
| Payment | Money received for an order; method Cash or GCash |
| Utang | Unpaid balance on an order |
| Sale | Order total counted on the order date |
| Cash collected | Sum of payments counted on the payment date |
| Consumable | Inventory item used by a service (soap, conditioner, etc.) |
| Low stock | Item quantity at or below its threshold |
| Outbox | Not used in v1 (no sync) |
| Tunnel | Cloudflare Tunnel exposing the PC app to the owner's phone and tablet |
| R2 | Cloudflare object storage holding nightly database backups |

---

# DOC 1: PRODUCT REQUIREMENTS DOCUMENT (PRD)

## 1. Overview

### 1.1 Product Summary

LaundryTrack is a sales tracker for one laundry shop. Staff create an order at the counter, enter the customer name, pick a service, and type the weight; the app computes the price, deducts soap from inventory, and tracks the order until pickup. The owner gets a dashboard with sales, cash collected, utang, order counts, and a Week / Month / Year line graph, plus inventory warnings and reports. The app runs on the store PC with SQLite and keeps working with no internet; the owner reaches the same app from a phone or tablet through a secure Cloudflare Tunnel.

### 1.2 Problem Statement

- **Current situation:** sales, weights, payments, and utang are tracked on paper or remembered. Soap stock is counted by eye.
- **Pain points:** no reliable daily total, no trend over weeks or months, utang is easy to forget, stock runs out without warning, and the owner cannot check the shop while away.
- **Why now:** the shop needs one record that answers "how much did we sell, how many orders, who still owes, and what stock is low" without internet dependency.

### 1.3 Target Users

| Persona | Description | Main need | Tech comfort |
|---|---|---|---|
| Primary: Owner | Runs the shop, sets prices, watches money | Full picture: sales, cash, utang, stock, staff access | Medium (uses phone apps) |
| Secondary: Staff | Counter attendant | Create orders, update status, take payments fast | Low to medium |
| Admin | Same as owner; single owner account | Manage accounts and configuration | Medium |

### 1.4 Scope

**In scope (v1):**
- Login; roles and permissions checked on the server (staff account management removed, A28)
- Create order: name (required), phone (optional), service, weight, auto price, min 7 kg
- Order lifecycle: Received, Claimed
- Payments: Cash, GCash, partial; balance and utang
- Owner-only adjustments (negative or positive) with reason
- Owner-only edit of service or weight on unpaid orders, logged
- 7 services with per-service rate per kg, editable by owner
- Inventory: editable items and units, per-item low-stock threshold, restock, manual adjustment, automatic deduction per service
- Owner-only low-stock warning
- Dashboard: KPIs, Week / Month / Year sales line graph with previous-period delta, active orders, recent orders
- Reports: sales by service, payments by method, utang list, status counts, PDF export
- Nightly SQLite backup to Cloudflare R2
- Remote access through Cloudflare Tunnel with Cloudflare Access

**Out of scope (not in v1):**
- Printing receipts or claim tickets
- Cancellations, voids, refunds
- Expense or profit tracking
- Delivery, SMS, email notifications
- Multiple branches or multiple shops
- A separate customers page or loyalty program
- Barcode scanning, machine integration, online booking
- Offline writes from the phone or tablet (the phone needs the PC)

### 1.5 Platform and Tech Context

- **Platform:** responsive web app served by the store PC; desktop-first, usable on phone and tablet
- **Stack:** TypeScript, React + Vite, Tailwind, Recharts, Node + Hono, better-sqlite3, Drizzle ORM
- **Existing services:** Cloudflare (Tunnel, Access, R2) already in use
- **Hosting:** store PC (Windows), Cloudflare Tunnel for remote; no cloud app server
- **Users at launch:** 1 owner + 1 to 3 staff

### 1.6 Assumptions and Open Questions

See G.2. No blocking open questions remain; A8 and A9 are pre-launch inputs.

### 1.7 Glossary

See G.3.

---

## 2. Goals and Objectives

### 2.1 Product Goal

Give the shop one offline-capable record of every sale, payment, and stock movement, and give the owner a clear view of whether sales are rising or falling.

### 2.2 Objectives

| ID | Objective | Measure | Target |
|---|---|---|---|
| OBJ-1 | Every order is recorded in the app | Orders with paper backup vs app count | 100% of orders in app by week 2 |
| OBJ-2 | Fast counter entry | Time from "New order" click to saved | Under 30 seconds |
| OBJ-3 | No lost sales during internet outages | Orders saved while offline | 100%; zero failed saves |
| OBJ-4 | Stock stays visible | Items at or below threshold seen before running out | 100% of low-stock items surfaced on Dashboard |
| OBJ-5 | Owner sees the trend quickly | Clicks from login to Week graph | 1 click |

### 2.3 Non-Goals

- Replace accounting software or compute profit
- Manage customer relationships beyond name and optional phone
- Support multiple shops
- Provide a customer-facing app or online ordering
- Automate soap measurement from machines

### 2.4 Priorities

1. Correct money math and durable records
2. Offline reliability on the store PC
3. Speed of counter entry
4. Clear owner analytics
5. Polish and visual refinement

---

## 3. Requirements

### 3.1 User Stories

#### Epic A: Authentication and Accounts

**US-1 (P0):** As a user, I want to log in with a username and password, so that only shop people can use the app.
- **Acceptance criteria:**
  - [ ] Given valid credentials, when I submit, then I land on Dashboard (owner) or Orders (staff without analytics).
  - [ ] Given wrong credentials, when I submit, then I see "Username or password is incorrect" and stay on Login.
  - [ ] Given 5 failed attempts from one device within 1 minute, then login is blocked for 60 seconds.
- **Edge cases:** empty fields; spaces around username; deactivated account; expired session.

**US-2 (removed 2026-12-23, A28):** As the owner, I want to create staff accounts, set permissions, reset passwords, and deactivate accounts.
- **Acceptance criteria:**
  - [ ] Given a new staff account, when created, then a one-time password is shown once and stored hashed.
  - [ ] Given the permission toggles, when changed, then the staff's next request reflects the change.
  - [ ] Given a deactivated user with an active session, then their next request returns 401.
- **Edge cases:** duplicate username; resetting your own password; deactivating the last owner (blocked).

**US-3 (P0):** As any user, I want to log out, so that the device is left safe.
- **Acceptance criteria:**
  - [ ] Given a session, when I log out, then the session row is deleted and the cookie cleared.

#### Epic B: Orders and Payments

**US-4 (P0):** As staff, I want to create an order with a name, optional phone, service, and weight, so that the sale is recorded and priced automatically.
- **Acceptance criteria:**
  - [ ] Given name, service, and weight, when I save, then the order is created with base price = max(weight, 7 kg) × service rate.
  - [ ] Given a weight below 7 kg, then the charged weight is 7 kg and the price matches.
  - [ ] Given the order saves, then soap consumables for that service are deducted from inventory.
  - [ ] Given the same save request is retried, then only one order exists.
- **Edge cases:** blank name; weight 0 or 500 kg; missing service; service deactivated mid-entry; no internet (must still save).

**US-5 (P0):** As staff, I want to find orders by name, number, status, payment state, and date, so that I can answer "is my laundry ready?"
- **Acceptance criteria:**
  - [ ] Given a partial name, when I search, then matching orders show newest first.
  - [ ] Given filters, when applied, then the list and count update and pagination resets.
- **Edge cases:** no results; two customers with the same name; very long names.

**US-6 (P0):** As staff, I want to mark an order Claimed when the customer picks it up.
- **Acceptance criteria:**
  - [ ] Given a Received order, when I tap Mark Claimed, then status and updated time change and an audit row is written.
  - [ ] Given Claimed, then no further status change is offered.
- **Edge cases:** double tap; stale page with an old status; claimed with unpaid balance (allowed).

**US-7 (P0):** As staff, I want to record a full or partial payment by Cash or GCash, so that utang is accurate.
- **Acceptance criteria:**
  - [ ] Given an unpaid order of ₱500, when I record ₱200 Cash, then paid = 200, balance = 300, state = Partial.
  - [ ] Given a payment that exceeds the balance, then it is rejected with the remaining balance shown.
  - [ ] Given the same payment request is retried, then only one payment exists.
- **Edge cases:** amount 0 or negative; paying a claimed order; two staff recording at once.

**US-8 (P0):** As the owner, I want to add a negative or positive adjustment with a reason, so that a missed fold or extra drying changes the total correctly.
- **Acceptance criteria:**
  - [ ] Given an order, when I add −₱50 "fold not done", then total drops by 50 and the adjustment is logged with my name and time.
  - [ ] Given an adjustment would make total less than paid, then it is rejected.
  - [ ] Given staff, then the adjustment action is not available and the API returns 403.
- **Edge cases:** zero amount; empty reason; two adjustments; adjustment after full payment.

**US-9 (P0):** As the owner, I want to edit the service or weight of an unpaid order, so that counter mistakes are fixed without deleting anything.
- **Acceptance criteria:**
  - [ ] Given an order with paid = 0, when I change weight, then base and total are recomputed and an audit row records old and new values.
  - [ ] Given paid > 0, then the edit is blocked and only adjustments are offered.
- **Edge cases:** edit makes price lower than a pending adjustment; deactivated service selected; concurrent edit.

**US-10 (P0):** As staff, I want to see an order's full detail, including payments, balance, and adjustments.
- **Acceptance criteria:**
  - [ ] Given an order, then detail shows service, weight, rate, base, adjustments, total, paid, balance, status, and payment history.

#### Epic C: Inventory

**US-11 (P0):** As the owner, I want to define inventory items with a unit and low-stock threshold, so that the app tracks what the shop actually uses.
- **Acceptance criteria:**
  - [ ] Given a new item, when saved, then it appears in Inventory with quantity 0 and a low-stock badge.
  - [ ] Given an archived item, then it disappears from selection but stays in history.
- **Edge cases:** duplicate name; unit left blank; threshold 0.

**US-12 (P0):** As the owner, I want to map soap quantities to each service, so that creating an order deducts stock automatically.
- **Acceptance criteria:**
  - [ ] Given Service 1 uses 2 units of detergent, when an order is created, then 2 units are deducted and a movement row is logged.
  - [ ] Given no mapping, then no deduction happens and the order still saves.
- **Edge cases:** item archived after mapping; quantity 0 mapping; stock already negative.

**US-13 (P0):** As the owner, I want to restock or adjust stock with a reason, so that counts stay believable.
- **Acceptance criteria:**
  - [ ] Given restock of 10 kg detergent, then quantity rises by 10 and a movement row records it.
  - [ ] Given a manual adjustment of −1.5 kg "spilled", then quantity falls and the reason is logged.
- **Edge cases:** large values; negative result; two edits at once.

**US-14 (P0):** As the owner, I want a low-stock warning, so that I can restock before running out.
- **Acceptance criteria:**
  - [ ] Given quantity at or below threshold, then the item shows a Low badge and counts on the Dashboard.
  - [ ] Given staff, then the low-stock card is not shown.

#### Epic D: Configuration and Analytics

**US-15 (P0):** As the owner, I want to edit the 7 services, their rates per kg, and their soap mapping.
- **Acceptance criteria:**
  - [ ] Given a rate change, when saved, then new orders use the new rate and old orders keep their snapshot.
  - [ ] Given a service deactivated, then it is hidden from New Order but old orders still display it.
- **Edge cases:** rate 0 or negative; duplicate names; deactivating a service with active orders.

**US-16 (P0):** As the owner, I want a dashboard with sales, orders, customers today, orders per service, unpaid and unclaimed orders, low stock, and a Week / Month / Year line graph.
- **Acceptance criteria:**
  - [ ] Given the Week tab, then 7 points Mon to Sun with sales totals and order counts.
  - [ ] Given the Month tab, then 5 buckets W1 (1–7), W2 (8–14), W3 (15–21), W4 (22–28), W5 (29–end).
  - [ ] Given the Year tab, then 12 points Jan to Dec.
  - [ ] Given a selected period, then the delta vs the previous period is shown as percent and direction.
- **Edge cases:** no data; one day only; month ending on the 28th; timezone boundary at midnight.

**US-17 (P0):** As the owner, I want reports and PDF exports, so that I can review sales by service and method and chase utang.
- **Acceptance criteria:**
  - [ ] Given a date range, then sales by service and payments by method reflect only that range.
  - [ ] Given Export, then the active tab downloads as a PDF table.
  - [ ] Given the utang report, then each order shows name, order number, balance, and age in days.
- **Edge cases:** empty range; very large range; names with commas or quotes.

#### Epic E: Offline and Operations

**US-18 (P0):** As staff, I want the app to keep working with no internet, so that the counter never stops.
- **Acceptance criteria:**
  - [ ] Given the internet is down and the PC is on, then login, order creation, status changes, payments, and inventory changes all succeed.
  - [ ] Given the phone is used remotely with no internet, then it shows an offline message and does not pretend to save.

**US-19 (P0):** As the owner, I want a nightly backup, so that a broken PC does not lose the shop's records.
- **Acceptance criteria:**
  - [ ] Given 02:00 Manila time, then a consistent SQLite copy is uploaded to R2 and the previous 30 daily copies are kept.
  - [ ] Given the backup fails, then the failure is visible in the app's Settings status and in the log.
  - [ ] Given a restore drill, then a backup file opens and shows the latest order.

### 3.2 Functional Requirements

| ID | Requirement | Priority | Related stories |
|---|---|---|---|
| FR-1 | The system shall authenticate users with username and password and maintain a server-side session | P0 | US-1, US-3 |
| FR-2 | Removed (A28). The system shall let the owner create, deactivate, reset, and permission staff accounts | P0 | US-2 |
| FR-3 | The system shall create orders with name required, phone optional, service, weight in grams | P0 | US-4 |
| FR-4 | The system shall compute price on the server as max(weight_g, 7000) × rate_centavos_per_kg / 1000, rounded to the nearest centavo | P0 | US-4 |
| FR-5 | The system shall snapshot service name and rate on each order | P0 | US-4, US-15 |
| FR-6 | The system shall deduct service consumables from inventory inside the order transaction | P0 | US-4, US-12 |
| FR-7 | The system shall enforce forward-only status transition Received → Claimed | P0 | US-6 |
| FR-8 | The system shall record payments with amount, method, paid_at, and recorder | P0 | US-7 |
| FR-9 | The system shall derive payment state from paid vs total and show the balance | P0 | US-7, US-10 |
| FR-10 | The system shall allow owner-only adjustments with a non-zero amount and a reason | P0 | US-8 |
| FR-11 | The system shall allow owner-only edits of service or weight while paid = 0, with an audit row | P0 | US-9 |
| FR-12 | The system shall never delete orders or payments | P0 | US-8, US-9 |
| FR-13 | The system shall let the owner manage services, rates, active state, and soap mapping | P0 | US-15 |
| FR-14 | The system shall let the owner manage inventory items, units, thresholds, restock, and adjustments | P0 | US-11, US-13 |
| FR-15 | The system shall log every inventory movement with reason and actor | P0 | US-12, US-13 |
| FR-16 | The system shall show low-stock warnings to the owner only | P0 | US-14 |
| FR-17 | The system shall show on the dashboard: sales, orders and customers today, orders per service, unpaid/paid and unclaimed/claimed orders, low stock | P0 | US-16 |
| FR-18 | The system shall show a sales line graph with Week, Month (5 buckets), and Year views plus previous-period delta | P0 | US-16 |
| FR-19 | The system shall provide reports by service, by payment method, utang aging, and status counts | P0 | US-17 |
| FR-20 | The system shall export every report tab as a PDF table | P0 | US-17 |
| FR-21 | The system shall enforce permissions on every endpoint, not only in the UI | P0 | US-2, US-8 |
| FR-22 | The system shall operate with no internet on the store PC | P0 | US-18 |
| FR-23 | The system shall back up the database nightly to R2 and expose the last backup result | P0 | US-19 |
| FR-24 | The system shall show an offline banner on remote clients when the network fails | P1 | US-18 |

### 3.3 Non-Functional Requirements

| ID | Category | Requirement | Target |
|---|---|---|---|
| NFR-1 | Performance | Page and API response on the store PC | Under 2 s; dashboard under 1 s with 15,000 orders |
| NFR-2 | Reliability | Offline operation on the PC | 100% of core flows; no failed saves |
| NFR-3 | Reliability | Backup and recovery | RPO 24 h, RTO 4 h; restore drill quarterly |
| NFR-4 | Security | Auth, hashing, session, access control | Argon2id; httpOnly cookie; server-side permission checks |
| NFR-5 | Accessibility | Standard | WCAG 2.1 AA |
| NFR-6 | Compatibility | Browsers and devices | Current Chrome/Edge, Safari 16+, Android Chrome; widths 360–1440 |
| NFR-7 | Privacy | Data collected | Name and optional phone only; no analytics trackers |
| NFR-8 | Maintainability | Structure and tests | TypeScript strict; lint clean; core logic tested |

### 3.4 Data Requirements

**Entities:**

| Entity | Key fields | Relationships |
|---|---|---|
| User | id, username, password_hash, role, permissions_json, is_active | creates orders, payments, movements |
| Session | id, user_id, expires_at | belongs to user |
| Service | id, name, rate_centavos_per_kg, includes_soap, is_active | has many orders, consumables |
| Inventory item | id, name, unit, quantity_milli, low_stock_threshold_milli | has many movements, consumables |
| Service consumable | service_id, item_id, qty_milli | joins service and item |
| Order | id, customer_name, phone, service snapshot, weight_g, base, total, paid, status | has payments, adjustments, movements |
| Adjustment | id, order_id, amount_centavos, reason, created_by | belongs to order |
| Payment | id, order_id, amount_centavos, method, paid_at | belongs to order |
| Inventory movement | id, item_id, delta_milli, reason, order_id | belongs to item and optional order |
| Audit log | id, actor_id, action, entity_type, entity_id, details_json | actor is a user |
| Setting | key, value | none |

- **Data sources:** user input only.
- **Retention:** indefinite; no purge in v1.
- **Sensitive data:** password hashes and session tokens only; never returned by APIs; phone numbers are optional PII.

### 3.5 Integrations and APIs

| Service | Purpose | Required? | Notes |
|---|---|---|---|
| Cloudflare Tunnel | Expose the PC app to phone/tablet | Yes for remote | No app server in the cloud |
| Cloudflare Access | Protect the tunnel hostname | Yes | Email one-time PIN |
| Cloudflare R2 | Nightly database backups | Yes | 30 daily + 4 weekly copies |
| Payment gateways | N/A | No | Cash and GCash are recorded manually |

### 3.6 Constraints and Dependencies

- **Technical:** Windows PC, Node 24 LTS, SQLite file on local disk, single writer.
- **Budget:** Cloudflare free tier and R2 storage cost only.
- **Dependencies:** stable shop power, shop internet for remote access, Cloudflare account, domain.
- **Operational:** the PC must stay on; staff must keep the PC awake (power settings documented).

### 3.7 Build Order

1. **Foundation:** repo, config, logging, health, lint, tests
2. **Database:** schema, migrations, seeds
3. **Auth:** login, sessions, roles, permissions
4. **Core API:** orders, services, inventory deduction, payments
5. **Supporting:** inventory CRUD, adjustments, reports, CSV, staff, settings, audit
6. **Frontend:** shell, components, screens, flows
7. **Hardening:** security checks
8. **Testing and polish:** coverage, performance, accessibility
9. **Deployment:** PC service, tunnel, Access, backups, monitoring

---

## 4. User Experience

### 4.1 UX Principles

1. One primary action per screen; the counter path is New order → Save in one panel.
2. Fewest clicks: payment is recorded from the order row or detail without leaving the page.
3. Big touch targets and readable numbers; staff may use a tablet.
4. Money always shows ₱ with two decimals; weights show kg with two decimals.
5. The owner's dashboard answers "how are we doing" above the fold.

### 4.2 Information Architecture

```
Login (SCR-1)
Dashboard (SCR-2)            owner or analytics permission
Orders (SCR-3)               all staff
  New order (SCR-4)          drawer
  Order detail (SCR-5)
Inventory (SCR-6)            inventory.view
  Item form (SCR-7)          modal
Reports (SCR-8)              analytics permission
Settings (SCR-10)            owner
404 (SCR-11)
```

**Navigation:** fixed left sidebar on desktop, icon rail on tablet, drawer on mobile. Five primary items.

### 4.3 Key User Flows

**FLOW-1: Login** — open app → username/password → session cookie → Dashboard (owner) or Orders (staff). Failures: wrong credentials, 5-attempt lockout, deactivated account, expired session returns to Login with a message.

**FLOW-2: Create order** — Orders → New order → name → optional phone → service → weight → price preview → Save → success toast → order detail. Failures: missing name, weight invalid, service inactive, duplicate submit blocked.

**FLOW-3: Record payment** — Orders → find order → Add payment → amount → method → Save → balance updates → toast. Partial leaves state Partial; full sets Paid; overpay rejected.

**FLOW-4: Status update** — Order detail → Mark Claimed → status changes → audit row. No backward transition; Claimed is final.

**FLOW-5: Owner adjustment** — Order detail → Adjust → amount (±) → reason → Save → total and balance recompute; blocked if total would fall below paid.

**FLOW-6: Restock** — Inventory → item → Restock → quantity → Save → quantity rises, movement logged, low-stock badge clears if above threshold.

**FLOW-7: Configure service and soap** — Settings → Services → edit rate or toggle active → edit soap mapping rows (item + quantity) → Save → next order uses new values.

### 4.4 Screen Specifications

Full screen-by-screen detail is in Doc 3. Summary:

| ID | Screen | Purpose | Access |
|---|---|---|---|
| SCR-1 | Login | Authenticate | Public |
| SCR-2 | Dashboard | KPIs, trend, alerts, recent orders | Owner / analytics |
| SCR-3 | Orders | Find, filter, create, act | Staff |
| SCR-4 | New order | Fast counter entry | Staff with orders.create |
| SCR-5 | Order detail | Full record, payments, adjustments | Staff |
| SCR-6 | Inventory | Stock list; icon actions restock, adjust, edit, delete | Staff with inventory.view |
| SCR-7 | Item form | Create/edit item | Owner / inventory.manage |
| SCR-8 | Reports | Sales and not-paid (utang) analysis, PDF export | Owner / analytics |
| SCR-10 | Settings | Services, soap mapping, backup (theme toggle is in the sidebar) | Owner |
| SCR-11 | 404 | Safe recovery | Public |

### 4.5 Visual and Interaction Guidelines

- **Style:** minimal, flat, generous spacing, dark mode first
- **Colors:** A&A tokens in Doc 3 Part B (navy/gold/blue); gold primary accent; green success, amber warning, red danger, blue info
- **Typography:** system sans stack; tabular numerals for money
- **Layout:** sidebar + content; max content width 1200 px; 4 px spacing scale
- **Components:** buttons, inputs, cards, tables, modals/drawers, toasts, badges, chart, empty states
- **Motion:** 150–200 ms ease-out on hover and panels; none on data tables
- **Dark mode:** yes, primary; light supported
- **References:** blueprint defaults; no decorative illustration

### 4.6 Content and Copy

- **Tone:** plain, direct, friendly; no jargon
- **Key messages:** "New order", "Save order", "Add payment", "Restock", "Low stock", "No orders yet"
- **Languages:** English only in v1
- **Money format:** ₱1,234.50; **weight:** 7.35 kg

### 4.7 Accessibility and Responsiveness

- WCAG 2.1 AA; keyboard reachable; visible focus; labels on every field; errors announced
- Breakpoints: mobile < 640, tablet 640–1023, desktop ≥ 1024
- Tables become stacked cards on mobile; no horizontal page scroll
- Touch targets ≥ 44 px

---

## 5. Success Metrics

### 5.1 North Star Metric

Share of shop orders recorded in the app (target 100% by week 2).

### 5.2 Metrics Table

| ID | Metric | Definition | Baseline | Target | How measured | Timeframe |
|---|---|---|---|---|---|---|
| M-1 | Order capture | App orders ÷ paper or expected orders | Unknown | 100% | Weekly owner check | 2 weeks |
| M-2 | Entry speed | Click New order to saved | Unknown | < 30 s | Manual timing | Launch |
| M-3 | Offline saves | Failed saves during outages | Unknown | 0 | Log review | Monthly |
| M-4 | Utang visibility | Unpaid balance shown per order | 0% | 100% | Spot check | Launch |
| M-5 | Backup success | Nightly backups that succeed | n/a | 29/30 | Settings status | Monthly |
| M-6 | Dashboard use | Owner opens dashboard per week | 0 | 5+ | Access log | Monthly |

### 5.3 Launch Criteria (Definition of Done for v1)

- [ ] All P0 user stories pass acceptance criteria
- [ ] All NFR targets met
- [ ] No critical or high severity bugs open
- [ ] Core flows tested at 360, 390, 768, 1024, 1440 px
- [ ] Live on the store PC and reachable through the tunnel with Access
- [ ] Backup runs and one restore is tested
- [ ] README and runbook written
- [ ] Owner has replaced seed rates and filled soap mapping

### 5.4 Measurement Plan

- **Tracking:** local structured logs for logins, orders, payments, errors; no third-party analytics
- **Tools:** app Settings backup status; log files
- **Review cadence:** owner weekly; developer monthly

### 5.5 Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| PC dies or disk fails | Medium | High | Nightly R2 backup; restore drill; UPS |
| Owner forgets to fill soap mapping | High | Medium | Setup checklist blocks go-live; warning in Settings |
| Staff bypass via shared login | Medium | Medium | One account per person; audit log; owner review |
| Tunnel exposes the app | Low | High | Cloudflare Access + app login + rate limit |
| Default owner password 12345678 guessed | Medium | High | Cloudflare Access in front; login rate limit; owner can reset password |
| Wrong seed rates used in production | Medium | High | Launch checklist requires rate confirmation |
| Phone cannot connect when PC off | Medium | Medium | Documented; PC stays on during shop hours |

---

# DOC 2: TECHNICAL REQUIREMENTS DOCUMENT (TRD)

## 1. Technical Overview

### 1.1 Summary

A single TypeScript codebase serves a React SPA and a Hono API from the store PC. SQLite (better-sqlite3, WAL mode) is the only database and the source of truth. The app is fully functional with no internet. Remote phone and tablet access goes through Cloudflare Tunnel and Cloudflare Access to the same PC. A scheduled task copies a consistent SQLite snapshot to Cloudflare R2 nightly. There is no cloud API and no sync engine in v1.

### 1.2 Technical Goals

| ID | Goal | Source | Measurable target |
|---|---|---|---|
| TR-1 | Fast local reads and writes | NFR-1 | Dashboard p95 < 1 s at 15,000 orders |
| TR-2 | Offline-first operation | NFR-2, FR-22 | Zero internet-dependent core paths |
| TR-3 | Durable money records | OBJ-1 | Every order, payment, adjustment persisted in one transaction |
| TR-4 | Safe remote access | NFR-4 | Tunnel only with Access; no open port |
| TR-5 | Recoverable data | NFR-3 | Nightly backup; restore drill passes |
| TR-6 | Server-side authorization | FR-21 | Every endpoint checks session and permission |
| TR-7 | Maintainable codebase | NFR-8 | TypeScript strict, lint clean, core tests pass |
| TR-8 | Responsive UI | NFR-6 | Works 360–1440 px, dark and light |

### 1.3 Scope

- **Technically in scope:** local server, SQLite schema and migrations, auth, orders, payments, adjustments, inventory, services, reports, CSV, settings, audit, backup job, tunnel setup, PC service install.
- **Technically out of scope:** cloud hosting, Postgres, sync, push notifications, printing, machine integration, multi-tenant.

### 1.4 Assumptions, Constraints, and Open Questions

See G.2. No blocking questions.

### 1.5 Glossary

See G.3.

---

## 2. Architecture and Stack

### 2.1 Architecture Style

Modular monolith. One Node process serves the built SPA and the JSON API. Business logic lives in service modules; SQLite access goes through Drizzle. This fits one shop, one writer, and an offline requirement; microservices or a cloud API would add failure modes with no benefit.

### 2.2 System Diagram

```
Owner phone / tablet ──HTTPS──> Cloudflare Access ──Tunnel──┐
                                                            │
Store PC (Windows)                                          ▼
┌───────────────────────────────────────────────────────────────┐
│ Node 24 process (NSSM service "LaundryTrack")                 │
│  ├─ Hono API  /api/v1/*                                       │
│  ├─ Static SPA (built React)                                  │
│  └─ better-sqlite3 ──> C:\LaundryTrack\data\laundry.db (WAL)  │
└───────────────────────────────────────────────────────────────┘
        │
        └─ 02:00 scheduled task: sqlite backup ──> Cloudflare R2
```

Local counter use: `http://localhost:3000` on the PC. Remote use: `https://laundry.<domain>` through the tunnel.

### 2.3 Components

| Component | Responsibility | Talks to | Related PRD IDs |
|---|---|---|---|
| React SPA | Screens, forms, chart, state | API | FR-3–FR-20 |
| Hono API | Validation, auth, business rules, reports | SQLite, backup job | FR-1–FR-23 |
| SQLite | Durable store, WAL, foreign keys on | API | All data |
| Session store | Server-side sessions table | SQLite | FR-1 |
| Backup task | Consistent snapshot to R2 | SQLite, R2 | FR-23 |
| Cloudflare Tunnel + Access | Remote reachability and outer auth | PC, owner device | NFR-4 |
| Scheduler | Nightly backup, log rotation | OS | FR-23 |

### 2.4 Tech Stack Decisions

| Layer | Choice | Why | Rejected alternative |
|---|---|---|---|
| Language | TypeScript 5 strict | One language, shared types, safer money code | JavaScript |
| Frontend | React 18 + Vite + React Router | Small SPA, fast dev, familiar | Next.js (needs server rendering not required) |
| Styling | Tailwind CSS | Tokens and speed, matches blueprint | CSS modules |
| Charts | Recharts | Simple responsive line chart | Chart.js (heavier config) |
| Data fetching | TanStack Query | Cache, retries, invalidation with little code | Hand-written hooks |
| Backend | Hono on Node 24 | Tiny, typed, fast, easy tests | Express (more boilerplate) |
| Database | SQLite via better-sqlite3, WAL | Offline, single file, fast, easy backup | Postgres (breaks offline), D1 (cloud) |
| ORM / query | Drizzle ORM + drizzle-kit | Typed schema and migrations for SQLite | Raw SQL only |
| Validation | Zod | One schema for API and forms | Manual checks |
| Auth | Server sessions + Argon2id | Simple, revocable, offline | JWT (harder to revoke) |
| Password hashing | argon2 (argon2id) | Modern memory-hard hash | bcrypt |
| Remote access | Cloudflare Tunnel + Access | No open ports, existing account | Port forward, Tailscale |
| Backup | SQLite backup API + R2 via aws4fetch | Consistent copy, off-site | File copy while writing (unsafe) |
| Testing | Vitest + Supertest + Playwright | Unit, API, E2E | Jest |
| Lint/format | ESLint + Prettier | Standard | none |
| Process host | NSSM Windows service | Starts at boot, restarts on crash | PM2 (extra layer) |

### 2.5 Project Structure

```
C:\Projects\laundry-sales-inventory-system\
├── src/
│   ├── server/            API, auth, services, db, jobs
│   │   ├── routes/        one file per resource
│   │   ├── services/      business logic (orders, payments, inventory)
│   │   ├── db/            schema, client, migrations runner
│   │   └── middleware/    session, permissions, errors, rate limit
│   ├── web/               React SPA
│   │   ├── pages/         one folder per screen
│   │   ├── components/    shared UI
│   │   ├── lib/           api client, format, query keys
│   │   └── styles/        tokens, Tailwind entry
│   └── shared/            types, zod schemas, permission keys
├── drizzle/               generated SQL migrations
├── scripts/               backup, restore, create-owner, tunnel check
├── tests/                 unit, api, e2e
├── docs/                  BLUEPRINT.md copy, runbook
├── .env.example
├── package.json
└── README.md
```

Top-level purpose: `src` code, `drizzle` migrations, `scripts` operations, `tests` automated checks, `docs` operating docs.

### 2.6 Coding Conventions

- **Naming:** files kebab-case; React components PascalCase; functions camelCase; DB tables plural snake_case; columns singular snake_case; money columns end `_centavos`; weight columns end `_g`; quantity columns end `_milli`.
- **Formatting:** ESLint + Prettier, 2-space, single quotes, semicolons, max line 100.
- **Error handling:** typed `AppError(code, status, message, details?)`; one error middleware returns the standard shape; unexpected errors log stack, return generic 500.
- **Logging:** JSON lines to stdout and `C:\LaundryTrack\logs\app-YYYY-MM-DD.log`; fields: time, level, requestId, userId, action, durationMs; never log passwords, cookies, or tokens.
- **Config:** `src/server/config.ts` reads `.env` with Zod, fails fast naming the missing variable.
- **Money:** integer centavos everywhere; format only in the UI.
- **Time:** store UTC ISO-8601; group by Asia/Manila using `date(created_at, '+8 hours')`.
- **Git:** trunk-based; branches `feat/<slug>`, `fix/<slug>`; Conventional Commits.

### 2.7 Third-Party Services and Dependencies

| Service / Library | Purpose | Required? | Cost / limits | Fallback |
|---|---|---|---|---|
| Cloudflare Tunnel | Remote access | For remote only | Free tier | Local use only |
| Cloudflare Access | Outer auth on tunnel | Yes | Free tier (≤50 users) | App login still required |
| Cloudflare R2 | Backups | Yes | Free tier 10 GB | Local USB copy |
| Hono, Drizzle, better-sqlite3, Zod, argon2 | App runtime | Yes | Free | none |
| React, Vite, Tailwind, Recharts, TanStack Query | UI | Yes | Free | none |

### 2.8 Architecture Decision Records

| ID | Decision | Context | Consequence |
|---|---|---|---|
| ADR-1 | SQLite on the PC is the only database | Offline requirement, one shop | PC must stay on; no cloud reads |
| ADR-2 | Cloudflare Tunnel instead of two-way sync | Owner needs remote access and edits | No conflict logic; PC-off means remote-down |
| ADR-3 | No Postgres in v1 | Tunnel covers remote access | Neon can return later as a mirror |
| ADR-4 | Integer centavos and grams | Money and weight must be exact | Convert only at the edges |
| ADR-5 | Server-side pricing from snapshot rate | Prevent tampering and drift | Client preview is display only |
| ADR-6 | Forward-only order status | Avoid accidental reversal | Corrections use adjustments |
| ADR-7 | No deletion of orders or payments | Auditability and trust | Storage grows slowly; archive flags only |
| ADR-8 | Cloudflare Access plus app login | Defense in depth | Two logins for remote use |

---

## 3. Data Model and API Specs

### 3.1 Data Model

```
users 1---* sessions
users 1---* orders (created_by)
users 1---* payments (recorded_by)
users 1---* adjustments (created_by)
users 1---* inventory_movements (created_by)
users 1---* audit_log (actor_id)
services 1---* orders
services 1---* service_consumables *---1 inventory_items
addons 1---* addon_consumables *---1 inventory_items
orders 1---* payments
orders 1---* order_adjustments
orders 1---* inventory_movements (reason = sale)
inventory_items 1---* inventory_movements
```

Full table definitions and SQL are in Doc 4.

### 3.2 API Design

- **Style:** REST, JSON
- **Base URL:** `/api/v1`
- **Auth:** session cookie `lt_session`, httpOnly, SameSite=Lax, Secure when `COOKIE_SECURE=true` (tunnel); server-side session row with hashed token
- **Content type:** `application/json; charset=utf-8`
- **Money:** integer centavos in every request and response
- **Weight:** integer grams (`weight_g`)
- **Standard response:** `{ "success": true, "data": ..., "error": null }`
- **Standard error:** `{ "success": false, "data": null, "error": { "code": "VALIDATION_ERROR", "message": "Human readable", "details": [] } }`
- **Status codes:** 200, 201, 204, 400, 401, 403, 404, 409, 422, 429, 500
- **Pagination:** `?page=1&limit=25` (max 100); response includes `{ page, limit, total, totalPages }`
- **Filtering:** explicit query params, validated with Zod
- **Sorting:** fixed defaults per endpoint; orders newest first
- **Idempotency:** `clientRequestId` (UUID string) accepted on POST /orders and POST /orders/:id/payments; unique per table
- **Rate limit:** login 5 per minute per IP; writes 60 per minute per user
- **Versioning:** path version; breaking change creates `/api/v2`

### 3.3 Endpoint Specifications

**API-1: Login**
- **Method and path:** `POST /api/v1/auth/login`
- **Auth:** No
- **Request:** `{ "username": "admin", "password": "secret" }`
- **Success (200):** `{ "success": true, "data": { "user": { "id": 1, "username": "admin", "displayName": "Owner", "role": "owner", "permissions": {} } }, "error": null }` plus `Set-Cookie: lt_session=...`
- **Errors:** 400 VALIDATION_ERROR; 401 INVALID_CREDENTIALS (same message for unknown user and wrong password); 429 TOO_MANY_ATTEMPTS; 403 ACCOUNT_DISABLED
- **Rules:** trim username, compare case-insensitively; rotate session on login; update `last_login_at`

**API-2: Logout** — `POST /auth/logout`; deletes session row, clears cookie; 204.

**API-3: Current user** — `GET /auth/me`; returns user and effective permissions; 401 when no session.

**API-4–7: Users** — removed 2026-12-23 (A28).

**API-8–11: Services**
- `GET /services` — all active and inactive, sorted; any logged-in user
- `POST /services` — owner; `{ name, rateCentavosPerKg, includesSoap, sortOrder }`
- `PATCH /services/:id` — owner; name, rate, includesSoap, isActive, sortOrder
- `PUT /services/:id/consumables` — owner; `{ items: [{ itemId, qtyMilli }] }` replaces the mapping in one transaction

**API-12–16: Inventory**
- `GET /inventory-items?includeArchived=false` — requires inventory.view
- `POST /inventory-items` — inventory.manage; `{ name, unit, lowStockThresholdMilli }`
- `PATCH /inventory-items/:id` — inventory.manage; name, unit, threshold, isActive
- `POST /inventory-items/:id/restock` — inventory.manage; `{ qtyMilli, note? }`; reason `restock`
- `POST /inventory-items/:id/adjust` — inventory.manage; `{ deltaMilli, note }`; reason `adjustment`; note required

**API-17: List orders**
- **Method and path:** `GET /api/v1/orders`
- **Auth:** logged in; any role
- **Query:** `q` (name or `#id`), `status`, `paymentState` (`unpaid|partial|paid`), `from`, `to` (YYYY-MM-DD Manila), `page`, `limit`
- **Success:** `{ data: { items: [OrderSummary], page, limit, total, totalPages } }`
- **OrderSummary:** id, customerName, phone, serviceName, weightG, totalCentavos, paidCentavos, balanceCentavos, paymentState, status, createdAt, claimedAt

**API-18: Create order**
- **Method and path:** `POST /api/v1/orders`
- **Auth:** permission `orders.create`
- **Request:** `{ "customerName": "Maria", "customerPhone": "0917...", "serviceId": 1, "weightG": 7350, "note": "", "clientRequestId": "uuid" }`
- **Success (201):** full order with `baseCentavos`, `totalCentavos`, `paidCentavos: 0`, `balanceCentavos`, `paymentState: "unpaid"`
- **Errors:** 400 VALIDATION_ERROR (name missing, weight ≤ 0, weight > 200000); 404 SERVICE_NOT_FOUND; 409 DUPLICATE_REQUEST (same clientRequestId); 403 FORBIDDEN
- **Rules:** charged = max(weightG, 7000); base = round(rateCentavosPerKg × charged / 1000); snapshot service name and rate; deduct consumables in the same transaction; insert audit row; allow negative stock

**API-19: Order detail**
- `GET /orders/:id`; returns order, adjustments, payments, movements tied to the order, and computed balance; 404 when missing.

**API-20: Update status**
- `PATCH /orders/:id/status`; `{ status }`; permission `orders.update_status`
- Allowed: received → claimed
- Errors: 409 INVALID_TRANSITION; 404; 403
- On `claimed`: set `claimed_at`; balance may remain > 0

**API-21: Owner edit order**
- `PATCH /orders/:id`; owner only; `{ serviceId?, weightG? }`; blocked with 409 ORDER_PAID when `paid_centavos > 0`; recomputes base and total; writes audit row with old and new values

**API-22: Add adjustment**
- `POST /orders/:id/adjustments`; owner only; `{ direction: "deduct", amountCentavos: 5000, reason: "Fold not done" }`
- **Rules:** amount > 0; direction is `add` or `deduct`; reason 1–200 chars; new total = base + sum(adjustments); reject 409 TOTAL_BELOW_PAID if new total < paid; recompute total and write audit
- **Success (201):** adjustment plus updated totals

**API-23: Record payment**
- `POST /orders/:id/payments`; permission `payments.record`; `{ amountCentavos, method: "cash"|"gcash", paidAt?, clientRequestId }`
- **Rules:** amount > 0; amount ≤ balance; update `paid_centavos` in the same transaction; insert audit; 409 OVERPAYMENT with balance in details
- **Success (201):** payment plus updated order balance and state

**API-24: Dashboard summary**
- `GET /analytics/summary?date=YYYY-MM-DD` (defaults to today Manila)
- Returns: salesTodayCentavos, ordersToday, customersToday, unpaid, paid, unclaimed and claimed {count, orders (5 newest)}, lowStockCount

**API-25: Sales series**
- **Method and path:** `GET /api/v1/analytics/series`
- **Query:** `period=week|month|year`, `anchor=YYYY-MM-DD` (defaults today)
- **Week:** 7 buckets, Monday–Sunday, `{ key: "2026-12-14", label: "Mon", salesCentavos, orders }`
- **Month:** 5 buckets, W1 1–7, W2 8–14, W3 15–21, W4 22–28, W5 29–end
- **Year:** 12 buckets, January–December
- **Response also:** `totalSalesCentavos`, `totalOrders`, `previousTotalSalesCentavos`, `deltaPercent`
- **Rules:** exclude voided and deleted orders; group by `date(created_at, '+8 hours')`; month week 5 may be empty

**API-26–29: Reports**
- `GET /reports/sales-by-service?from&to` → rows `{ serviceName, orders, weightG, salesCentavos }`
- `GET /reports/payments-by-method?from&to` → `{ cashCentavos, gcashCentavos, totalCentavos }`
- `GET /reports/utang` → orders with balance > 0, sorted oldest first, with ageDays
- `GET /reports/status-counts` → counts per status

**API-30, 31, 39, 40: PDF exports**
- `GET /reports/export/{orders,payments,general}.pdf?from&to` and `GET /reports/export/not-paid.pdf`
- `Content-Type: application/pdf`; A4 landscape table, header repeated on each page, page numbers
- Filename `orders-YYYY-MM-DD_YYYY-MM-DD.pdf`; Not paid uses today's date: `not-paid-YYYY-MM-DD.pdf`

**API-32–33: Settings**
- `GET /settings` — shop name, address line, phone, receipt footer unused, backup status
- `PATCH /settings` — owner only; validated keys only

**API-34: Health** — `GET /health`; no auth; checks `SELECT 1`; returns `{ status: "ok", db: "ok", version }` or 503.

### 3.4 Endpoint Summary

| ID | Method | Path | Auth | Role | Purpose |
|---|---|---|---|---|---|
| API-1 | POST | /auth/login | No | Public | Log in |
| API-2 | POST | /auth/logout | Yes | Any | Log out |
| API-3 | GET | /auth/me | Yes | Any | Current user |
| API-3b | POST | /auth/change-password | Yes | Owner | Change own password (current + new, 8–200 chars); signs out other devices |
| API-8 | GET | /services | Yes | Any | List services |
| API-9 | POST | /services | Yes | Owner | Create service |
| API-10 | PATCH | /services/:id | Yes | Owner | Edit service |
| API-11 | PUT | /services/:id/consumables | Yes | Owner | Set soap mapping |
| API-12 | GET | /inventory-items | Yes | inventory.view | List items |
| API-13 | POST | /inventory-items | Yes | inventory.manage | Create item |
| API-14 | PATCH | /inventory-items/:id | Yes | inventory.manage | Edit item |
| API-15 | POST | /inventory-items/:id/restock | Yes | inventory.manage | Add stock |
| API-16 | POST | /inventory-items/:id/adjust | Yes | inventory.manage | Adjust stock |
| API-17 | GET | /orders | Yes | Any | List/search orders |
| API-18 | POST | /orders | Yes | orders.create | Create order |
| API-19 | GET | /orders/:id | Yes | Any | Order detail |
| API-20 | PATCH | /orders/:id/status | Yes | orders.update_status | Change status |
| API-21 | PATCH | /orders/:id | Yes | Owner | Edit unpaid order |
| API-22 | POST | /orders/:id/adjustments | Yes | Owner | Add adjustment |
| API-23 | POST | /orders/:id/payments | Yes | payments.record | Record payment |
| API-34 | POST | /orders/:id/void | Yes | Owner | Void order (A29) |
| API-35 | DELETE | /orders/:id | Yes | Owner | Soft-delete order (A29) |
| API-36 | GET | /contracts | Yes | orders.create | List contracts and prices |
| API-37 | POST, PUT, DELETE | /contracts, /contracts/:id | Yes | Owner | Add, replace, remove a contract |
| API-24 | GET | /analytics/summary | Yes | analytics.view | Dashboard KPIs |
| API-25 | GET | /analytics/series | Yes | analytics.view | Sales line graph |
| API-26 | GET | /reports/sales-by-service | Yes | analytics.view | Report |
| API-27 | GET | /reports/payments-by-method | Yes | analytics.view | Report |
| API-28 | GET | /reports/utang | Yes | analytics.view | Utang list |
| API-29 | GET | /reports/status-counts | Yes | analytics.view | Status counts |
| API-30 | GET | /reports/export/orders.pdf | Yes | analytics.view | PDF |
| API-31 | GET | /reports/export/payments.pdf | Yes | analytics.view | PDF |
| API-39 | GET | /reports/export/general.pdf | Yes | analytics.view | PDF |
| API-40 | GET | /reports/export/not-paid.pdf | Yes | analytics.view | PDF |
| API-32 | GET | /settings | Yes | Owner | Read settings |
| API-33 | PATCH | /settings | Yes | Owner | Update settings |
| API-34 | GET | /health | No | Public | Health check |

### 3.5 External Integration Contracts

- **Cloudflare Tunnel:** `cloudflared tunnel run laundrytrack` as a Windows service; ingress `laundry.<domain>` → `http://localhost:3000`; TLS and Access handled by Cloudflare.
- **Cloudflare Access:** policy allows the owner's email only; session duration 24 h; app login still required.
- **R2:** S3-compatible; bucket `laundrytrack-backups`; object key `daily/laundry-YYYY-MM-DD.db`; credentials in the backup task environment, never in the repo.
- **Failure handling:** tunnel down → remote unavailable, local unaffected; Access down → remote blocked, local unaffected; R2 down → backup fails loudly, retried once, status shows failure.

### 3.6 File and Media Handling

N/A: no uploads in v1. Logo is a text name only.

---

## 4. Security and Testing

### 4.1 Authentication and Authorization

| ID | Requirement | Implementation |
|---|---|---|
| SEC-1 | Password storage | Argon2id, memory 19456 KiB, iterations 2, parallelism 1; never logged |
| SEC-2 | Session handling | 256-bit random token; SHA-256 stored in `sessions.id`; cookie httpOnly, SameSite=Lax, Secure on tunnel; 7-day expiry; logout deletes row |
| SEC-3 | Role-based access | `owner` implicit all; `staff` from `permissions_json`; checked server-side per route |
| SEC-4 | Account protection | 5 failed logins per minute per IP → 429; owner can deactivate; no self-registration |

**Permission matrix:**

| Resource / Action | Public | Staff | Owner |
|---|---|---|---|
| Login | yes | yes | yes |
| View own profile | no | yes | yes |
| Create order | no | toggle (default on) | yes |
| Update order status | no | toggle (default on) | yes |
| Record payment | no | toggle (default on) | yes |
| View inventory | no | toggle (default on) | yes |
| Manage items / restock | no | toggle (default off) | yes |
| View dashboard / reports | no | toggle (default off) | yes |
| Edit order / adjust price | no | no | yes |
| Manage services / rates | no | no | yes |
| Settings / backup status | no | no | yes |

### 4.2 Application Security Controls

| ID | Threat | Mitigation |
|---|---|---|
| SEC-5 | SQL injection | Drizzle parameterized queries only; no string-built SQL |
| SEC-6 | XSS | React escaping; no `dangerouslySetInnerHTML`; CSP `default-src 'self'`; security headers |
| SEC-7 | CSRF | SameSite=Lax cookie; reject state-changing requests with a foreign Origin; JSON-only bodies |
| SEC-8 | Broken access control | Session and permission middleware on every route; owner checks in services; 403/404 as specified |
| SEC-9 | Sensitive data exposure | HTTPS on tunnel; no secrets in logs; password_hash and session ids never returned |
| SEC-10 | Insecure upload | N/A: no uploads |
| SEC-11 | Brute force | Login rate limit; temporary lockout; no username enumeration |
| SEC-12 | Dependency vulnerabilities | `npm audit` in CI; block high/critical |

### 4.3 Secrets and Configuration

- Secrets only in `.env` (local) and the service environment (production); `.env` is gitignored.
- `.env.example` lists every variable with a comment and no values, except `OWNER_USERNAME=admin` and `OWNER_PASSWORD=12345678`.
- Required: `PORT`, `NODE_ENV`, `DATABASE_PATH`, `SESSION_SECRET`, `COOKIE_SECURE`, `SHOP_TZ`, `BACKUP_R2_ENDPOINT`, `BACKUP_R2_BUCKET`, `BACKUP_R2_KEY_ID`, `BACKUP_R2_SECRET`, `BACKUP_RETENTION_DAYS`.
- Owner bootstrap: `scripts/create-owner.ts` reads `OWNER_USERNAME` and `OWNER_PASSWORD` once (defaults `admin` / `12345678` from `.env.example`) and creates the account; refuses if an owner exists.

### 4.4 Privacy and Compliance

- Personal data: customer name (required) and phone (optional); staff username and display name.
- No analytics trackers, no third-party scripts.
- Deletion: no customer deletion in v1; staff accounts are deactivated, not deleted.
- Retention: indefinite; backup retention 30 daily + 4 weekly.
- Access: shop staff and owner only.

### 4.5 Testing Strategy

| Level | What it covers | Tool | Target |
|---|---|---|---|
| Unit | Pricing, rounding, buckets, balance, permissions | Vitest | 90% on `src/server/services` |
| Integration | Every endpoint with a temp SQLite DB | Vitest + Supertest | All endpoints in 3.4 |
| End-to-end | P0 flows in a browser | Playwright | FLOW-1 to FLOW-7 |
| Security | Auth, permissions, injection, rate limit | Vitest | SEC-1 to SEC-12 |
| Performance | Dashboard and order list at 15,000 orders | Script | NFR-1 |
| Manual | Responsive, dark/light, accessibility | Checklist | Launch criteria |

### 4.6 Test Cases

| ID | Name | Covers | Type |
|---|---|---|---|
| TEST-1 | Login success and session cookie | US-1, API-1 | Integration |
| TEST-2 | Login wrong password and lockout | US-1, SEC-4 | Integration |
| TEST-3 | Deactivated user session rejected | US-2, SEC-3 | Integration |
| TEST-4 | Staff permission denied on owner route | US-2, SEC-8 | Integration |
| TEST-5 | Order price at 7.35 kg | US-4, FR-4 | Unit |
| TEST-6 | Order price below 7 kg charges 7 kg | US-4, FR-4 | Unit |
| TEST-7 | Server ignores client-supplied price | US-4, SEC-8 | Integration |
| TEST-8 | Duplicate order clientRequestId rejected | US-4, API-18 | Integration |
| TEST-9 | Soap deduction on order creation | US-12, FR-6 | Integration |
| TEST-10 | Order with no soap mapping still saves | US-12 | Integration |
| TEST-11 | Status forward only; invalid transition 409 | US-6, FR-7 | Integration |
| TEST-12 | Partial payment updates balance and state | US-7, FR-9 | Integration |
| TEST-13 | Overpayment rejected | US-7, API-23 | Integration |
| TEST-14 | Duplicate payment request rejected | US-7, API-23 | Integration |
| TEST-15 | Adjustment changes total and logs audit | US-8, API-22 | Integration |
| TEST-16 | Adjustment below paid rejected | US-8, API-22 | Integration |
| TEST-17 | Owner edit blocked after payment | US-9, API-21 | Integration |
| TEST-18 | Week series Mon–Sun | US-16, API-25 | Unit |
| TEST-19 | Month series 5 buckets, W5 partial | US-16, API-25 | Unit |
| TEST-20 | Year series 12 months | US-16, API-25 | Unit |
| TEST-21 | Manila midnight boundary grouping | NFR-1, A3 | Integration |
| TEST-22 | PDF exports hold every row; header repeats on each page | US-17, API-30 | Integration |
| TEST-23 | Backup produces openable snapshot | US-19 | Script |
| TEST-24 | Restore drill reads latest order | US-19 | Manual/script |

### 4.7 Test Data and Environments

- Each integration test creates a temp SQLite file, runs migrations, seeds one owner and two staff, seven services, three items.
- Fixtures are deterministic; dates fixed around 2026-12-14 (Monday).
- Playwright uses a dedicated `test.db`; no external services.
- R2 is mocked in tests; the backup script is tested against a temp directory.

### 4.8 Quality Gates

- [ ] ESLint and Prettier pass
- [ ] TypeScript strict passes
- [ ] All unit and integration tests pass
- [ ] E2E P0 flows pass
- [ ] `npm audit` has no high or critical
- [ ] No secrets in the repo
- [ ] Performance targets met
- [ ] Accessibility checklist passes

---

## 5. Deployment and DevOps

### 5.1 Environments

| Environment | Purpose | URL | Data |
|---|---|---|---|
| Local dev | Development | `http://localhost:5180` (Vite) + API 3000 | Fake seed |
| Test | Automated | in-memory/temp file | Fixtures |
| Production | Shop | `http://localhost:3000` on PC; `https://laundry.<domain>` remote | Real |

### 5.2 Local Setup

```bash
git clone <repo> C:\Projects\laundry-sales-inventory-system
cd C:\Projects\laundry-sales-inventory-system
copy .env.example .env
npm install
npm run db:migrate
npm run seed
npm run create-owner
npm run dev
```

- **Prerequisites:** Node 24 LTS, Git, Windows 10/11, PowerShell 7.
- **Common problems:** port 3000 busy → change `PORT`; SQLite locked → ensure one server process; `COOKIE_SECURE=true` on localhost breaks login → set false locally.

### 5.3 Build and Release Process

- **Build:** `npm run build` → `dist/server` and `dist/web`.
- **Run:** `npm start` (server serves static files).
- **Versioning:** semantic versioning; footer shows version.
- **Release checklist:** tests pass → build → backup DB → stop service → copy build → run migrations → start service → smoke test → verify tunnel.

### 5.4 CI/CD Pipeline

| Stage | Trigger | Actions | Failure behavior |
|---|---|---|---|
| Lint and test | Push / PR | Lint, typecheck, unit, integration | Block merge |
| Build | Merge to main | Build artifacts, run E2E | Stop pipeline |
| Package | Tag | Zip release, checksum | Stop |
| Deploy | Manual on PC | Backup, stop, copy, migrate, start, smoke | Roll back to previous zip |

CI runs on GitHub Actions; deployment is manual on the shop PC (no cloud runner can reach it safely).

### 5.5 Infrastructure

- **Hosting:** store PC, Windows 11, 8 GB RAM, SSD, wired or stable Wi-Fi.
- **Database:** `C:\LaundryTrack\data\laundry.db` (WAL, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`).
- **Domain, DNS, SSL:** Cloudflare-managed domain; tunnel provides TLS.
- **CDN/caching:** none; static assets served locally with long cache headers.
- **Cost:** Cloudflare free tier + R2 storage (a few MB/month).

### 5.6 Database Operations

- Migrations run by `npm run db:migrate` before service start; backup taken first.
- Rollback: stop service, restore previous `.db` file, start service (migrations are additive).
- Connection: single process, single connection pool of 1 writer; WAL readers allowed.
- Backup: `scripts/backup.ts` uses the SQLite backup API, verifies `PRAGMA integrity_check`, uploads to R2, deletes objects older than 30 days, keeps 4 weekly copies.
- Restore: download object, `PRAGMA integrity_check`, replace file while service stopped, start, verify latest order.

### 5.7 Monitoring and Logging

| ID | What | How | Alert when |
|---|---|---|---|
| DEP-1 | Uptime | `GET /health` every 5 min from a free uptime monitor | 2 consecutive failures |
| DEP-2 | Errors | JSON logs with error level | Any 500 in logs reviewed daily |
| DEP-3 | Performance | Request duration logs; slow query log > 500 ms | p95 above NFR-1 |
| DEP-4 | Disk and DB size | Health payload includes free disk and DB size | Free disk < 10 GB |
| DEP-5 | Backup | Settings shows last success and size | No success in 36 h |

- **Logs:** `C:\LaundryTrack\logs`, daily files, 30-day retention.
- **Viewed:** locally; errors summarized in Settings for the owner.

### 5.8 Backup, Recovery, and Rollback

- **Backup targets:** nightly at 02:00 to R2; optional USB copy weekly.
- **RPO:** 24 h. **RTO:** 4 h.
- **Restore drill:** quarterly; open the backup, run integrity check, confirm last order.
- **Rollback:** previous release zip retained; DB restored only if a migration broke data.

### 5.9 Operational Runbook

| Problem | Steps |
|---|---|
| App down | Check NSSM service; check port 3000; check logs; restart service |
| Database locked | Ensure one server process; check antivirus; restart |
| Disk full | Clear logs; move backups; free space; verify health |
| Failed migration | Stop service; restore pre-migration backup; fix; retry |
| Tunnel down | `cloudflared tunnel info`; restart service; check Cloudflare dashboard |
| Leaked password | Owner resets account; deactivate session rows; review audit log |
| Lost PC | Install app on new PC; restore latest R2 backup; re-run tunnel setup |
| Traffic spike | N/A: one shop, local users |

---

## 6. Implementation Plan

### 6.1 Milestones

| Milestone | Deliverable | Covers | Done when |
|---|---|---|---|
| M1 | Foundation | TRD 2.5, 2.6 | App starts, health ok, lint and tests pass |
| M2 | Database | Doc 4 | Fresh DB builds from migrations |
| M3 | Auth | US-1–3, SEC-1–4 | Login and permissions tests pass |
| M4 | Core API | US-4–10, API-17–23 | Order, payment, adjustment tests pass |
| M5 | Supporting API | US-11–17, API-24–33 | Inventory, reports, CSV, staff tests pass |
| M6 | Frontend | Doc 3 | All flows work at 360 and 1440 px |
| M7 | Hardening | SEC-5–12 | No high/critical findings |
| M8 | Release | DEP-1–5 | Live on PC, tunnel, backup verified |

### 6.2 Technical Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| SQLite corruption from power loss | Low | High | WAL, UPS, nightly backup, integrity check |
| Wrong timezone grouping | Medium | High | Store UTC, test Manila boundary |
| Concurrent writes lock the DB | Low | Medium | Single process, busy_timeout, short transactions |
| Tunnel misconfiguration | Medium | Medium | Documented setup, Access policy, smoke test |
| Backup silently failing | Medium | High | Backup status in Settings, alert after 36 h |
| Money rounding errors | Medium | High | Integer math, unit tests, no floats |

### 6.3 Definition of Done (Technical)

- [ ] Code merged and reviewed
- [ ] Tests written and passing
- [ ] Security checks done for the feature
- [ ] Docs and `.env.example` updated
- [ ] Deployed to the PC and smoke tested
- [ ] Backup verified after release

---

# DOC 3: APP FLOW AND UI/UX DESIGN BRIEF

# PART A: APP FLOW

## 1. Flow Overview

### 1.1 Summary

A user logs in and lands on Dashboard (owner) or Orders (staff). Staff create an order in a drawer, take payments when money arrives, and mark it Claimed at pickup. The owner watches the dashboard, adjusts prices when a service is not fully delivered, restocks soap, and manages staff. Remote use is the same app through the tunnel, so there is no separate mobile experience.

### 1.2 User Types and Entry Points

| User type | How they arrive | First screen | Goal |
|---|---|---|---|
| Owner | PC bookmark or phone URL | Dashboard | See sales, cash, utang, stock |
| Staff | PC bookmark | Orders | Create orders and take payments |
| New visitor | N/A (no public signup) | Login | N/A |

### 1.3 Assumptions and Open Questions

See G.2. A8 (seed rates) and A9 (soap mapping) are pre-launch tasks, not blockers.

---

## 2. Screen Inventory

| ID | Screen | Purpose | Access | Related PRD IDs |
|---|---|---|---|---|
| SCR-1 | Login | Authenticate | Public | US-1 |
| SCR-2 | Dashboard | KPIs, trend, alerts | Owner / analytics.view | US-16 |
| SCR-3 | Orders | List, search, create entry | Logged in | US-5, US-7 |
| SCR-4 | New order | Create an order | orders.create | US-4 |
| SCR-5 | Order detail | Full record and actions | Logged in | US-6–US-10 |
| SCR-6 | Inventory | Stock list and actions | inventory.view | US-11–US-14 |
| SCR-7 | Item form | Create/edit item | inventory.manage | US-11 |
| SCR-8 | Reports | Analysis and PDF export | analytics.view | US-17 |
| SCR-10 | Settings | Services, mapping, shop, backup | Owner | US-15 |
| SCR-11 | 404 | Safe recovery | Public | — |

---

## 3. Site Map and Navigation Structure

### 3.1 Site Map

```
Public
└── Login (SCR-1)

Authenticated
├── Dashboard (SCR-2)
├── Orders (SCR-3)
│   ├── New order (SCR-4) drawer
│   └── Order detail (SCR-5)
├── Inventory (SCR-6)
│   └── Item form (SCR-7) modal
├── Reports (SCR-8)
└── Settings (SCR-10)
    ├── Services and rates
    ├── Soap mapping
    ├── Shop info
    └── Backup status

System
└── 404 (SCR-11)
```

### 3.2 Navigation Map

| Item | Label | Icon | Goes to | Visible to |
|---|---|---|---|---|
| Nav 1 | Dashboard | LayoutDashboard | SCR-2 | analytics.view |
| Nav 2 | Orders | ReceiptText | SCR-3 | all |
| Nav 3 | Inventory | Boxes | SCR-6 | inventory.view |
| Nav 4 | Reports | ChartLine | SCR-8 | analytics.view |
| Nav 5 | Settings | Settings | SCR-10 | owner |

- **Primary navigation:** left sidebar, 240 px expanded / 64 px collapsed.
- **Secondary navigation:** tabs inside Settings (Services, Soap mapping, Shop, Backup) and Reports (Sales, Payments, Utang).
- **Mobile navigation:** sidebar becomes a drawer from a menu button; top bar shows page title and one contextual action.
- **Deep links:** every screen has a URL; unauthenticated access redirects to Login and returns to the target after login. Staff opening an owner URL gets 403 screen.

---

## 4. User Flows

### FLOW-1: Login

| Step | User action | System response | Next screen |
|---|---|---|---|
| 1 | Opens the app | Redirects to Login | SCR-1 |
| 2 | Enters username and password, submits | Validates, creates session, sets cookie | SCR-2 or SCR-3 |
| 2a | Wrong credentials | Inline error, fields kept | SCR-1 |
| 2b | 5 failures in a minute | Lockout message with retry time | SCR-1 |
| 3 | Session expires | Redirect to Login with "Session expired", returns to the same page after login | SCR-1 → target |

### FLOW-2: Create order

| Step | User action | System response | Next screen |
|---|---|---|---|
| 1 | Clicks New order | Opens drawer with name focused | SCR-4 |
| 2 | Types name, optional phone | Validates on blur | SCR-4 |
| 3 | Selects service | Shows rate per kg | SCR-4 |
| 4 | Types weight in kg | Shows charged kg (min 7) and price preview | SCR-4 |
| 5 | Clicks Save order | Server recomputes price, deducts soap, saves | SCR-5 |
| 5a | Name empty | Inline error, focus name | SCR-4 |
| 5b | Weight invalid | Inline error with allowed range | SCR-4 |
| 5c | Double click | Button disabled; duplicate request id ignored | SCR-4 |
| 5d | Server error | Drawer stays, error banner, retry | SCR-4 |

### FLOW-3: Record payment

| Step | User action | System response | Next screen |
|---|---|---|---|
| 1 | Finds order in Orders or opens detail | Shows balance | SCR-3 / SCR-5 |
| 2 | Clicks Add payment | Opens payment panel with balance prefilled | SCR-5 |
| 3 | Enters amount, picks Cash or GCash | Validates amount ≤ balance | SCR-5 |
| 4 | Saves | Payment saved, balance and state update | SCR-5 |
| 4a | Amount > balance | Error with remaining balance | SCR-5 |
| 4b | Double click | Disabled; duplicate ignored | SCR-5 |

### FLOW-4: Update status

| Step | User action | System response | Next screen |
|---|---|---|---|
| 1 | Opens order detail | Shows current status and next action | SCR-5 |
| 2 | Clicks next status | Validates forward transition, writes audit | SCR-5 |
| 3 | Status is Claimed | Hides status actions | SCR-5 |
| 3a | Stale status | 409 message, refreshes order | SCR-5 |

### FLOW-5: Owner adjustment

| Step | User action | System response | Next screen |
|---|---|---|---|
| 1 | Opens order detail | Shows Adjust (owner only) | SCR-5 |
| 2 | Clicks Adjust | Opens form: amount, reason | SCR-5 |
| 3 | Saves negative or positive amount | Recomputes total, writes audit | SCR-5 |
| 3a | New total < paid | Error explaining the limit | SCR-5 |
| 3b | Amount 0 or no reason | Inline errors | SCR-5 |

### FLOW-6: Restock

| Step | User action | System response | Next screen |
|---|---|---|---|
| 1 | Opens Inventory | Shows quantity, threshold, Low badge | SCR-6 |
| 2 | Clicks Restock on an item | Opens quantity form | SCR-6 |
| 3 | Enters quantity | Adds stock, writes movement | SCR-6 |
| 3a | Invalid quantity | Inline error | SCR-6 |

### FLOW-7: Configure service and soap

| Step | User action | System response | Next screen |
|---|---|---|---|
| 1 | Opens Settings → Services | Lists 7 services and rates | SCR-10 |
| 2 | Edits rate (no active switch, A25) | Validates, saves, logs audit | SCR-10 |
| 3 | Opens Soap mapping for a service | Shows rows of item + quantity | SCR-10 |
| 4 | Adds item and quantity, saves | Replaces mapping in one transaction | SCR-10 |
| 4a | Quantity 0 or missing item | Inline error | SCR-10 |

---

## 5. State and Edge Case Flows

| Situation | Behavior | Screen / message |
|---|---|---|
| First visit, no data | Empty state with New order | Dashboard / Orders |
| Session expires mid-task | Unsaved drawer input kept in memory; redirect to Login; return to the screen | Toast "Session expired" |
| Network lost (remote) | Offline banner; actions disabled with explanation; no fake success | Banner "You're offline. Reconnect to save." |
| Network lost (PC) | No effect; app is local | none |
| Server error 500 | Error banner with retry; no data loss | SCR page |
| Not found 404 | Message and link to Orders | SCR-11 |
| No permission 403 | Message and link to Orders | SCR-11 |
| Slow load | Skeletons matching layout | All lists |
| Duplicate submit | Buttons disabled while pending | All forms |
| Destructive action | Outlined danger button (fills red on hover), then `ConfirmDialog`: icon, name of the record, warning, solid red confirm; Cancel is focused first (void, delete, remove) | — |
| Browser back / refresh | State restored from URL and server | All |
| Two staff edit same order | Last valid write wins; stale status returns 409 | Order detail |
| Low stock | Amber badge; Dashboard count | Inventory, Dashboard |
| Negative stock | Quantity shown in red; allowed | Inventory |
| Claimed with balance | Allowed; utang remains | Order detail, Dashboard |
| PC off / tunnel down | Remote shows browser error; local unaffected | — |

---

## 6. Screen-by-Screen Specifications

### SCR-1: Login
- **Purpose:** authenticate.
- **Entry:** any URL while logged out.
- **Exit:** Dashboard (owner) or Orders (staff).
- **Related:** US-1, FLOW-1.

**Desktop layout:** centered card 380 px on dark background, shop name above, username, password, primary button.
**Mobile:** full-width card with 16 px padding.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Shop name | Heading | — | From Settings |
| E2 | Username | Text input | Focus on load | "Username" |
| E3 | Password | Password input | Show/hide toggle | "Password" |
| E4 | Sign in | Primary button | Submit; disabled while pending | "Sign in" |
| E5 | Error | Inline alert | Shown on failure | "Username or password is incorrect." |

**States:** loading (button spinner), error (alert), success (redirect). **Validation:** both required; trim username.

### SCR-2: Dashboard
- **Purpose:** answer "how are we doing" in one screen.
- **Entry:** login as owner or analytics permission; sidebar.
- **Exit:** Orders, Reports, order detail from recent list.
- **Related:** US-16, API-24, API-25.

**Desktop layout:** KPI row (3 cards) → sales trend + Sales by Category → 3 cards (Customer Payments, Low stock, Recent orders).
**Mobile:** every card full width; cards stack.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Sales today | KPI card | ₱ total, delta vs yesterday | "Sales today" |
| E2 | Orders today | KPI card | Count | "Orders today" |
| E3 | Customers today | KPI card | Distinct customer names on today's orders (case and outer spaces ignored) | "Customers today" |
| E4 | Sales by Category | Donut + legend | Share of orders per service: top 4 plus Others; total sales in the center; Today / This week / This month (default) / This year; API-26 | "Sales by Category" |
| E5 | Period tabs | Tabs | Week / Month / Year; default Week | "Week" "Month" "Year" |
| E6 | Sales chart | Line chart | Points with tooltip (sales + orders); delta label | "Sales trend" |
| E7 | Customer Payments | Card with switch | Unpaid (default, partly paid included) and Paid; 3 newest with balance; "View all" opens Reports → Not paid or Orders | "Customer Payments" |
| E8 | Low stock | Card | Item count; owner only; links to Inventory | "Low stock" |
| E9 | Recent orders | Card with switch | Unclaimed (default) and Claimed; 3 newest; "View all" opens Orders filtered by status | "Recent orders" |
| E10 | New order | Primary button | Opens SCR-4; only in the empty state (owner, 2026-12-23) | "New order" |

**Data:** API-24, API-25, API-17 (limit 5). **States:** loading skeletons; empty ("No sales yet. Create the first order."); error with retry.

### SCR-3: Orders
- **Purpose:** find and act on orders.
- **Entry:** sidebar; after login for staff.
- **Exit:** order detail; new order drawer.
- **Related:** US-5, US-7, API-17.

**Desktop layout:** page header with title and New order → filter bar (search, status, payment) → table → pagination.
**Mobile:** filters collapse into a sheet; rows become cards.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Search | Input | Name or #id; debounce 300 ms | "Search name or order #" |
| E2 | Status filter | Select | All + 4 statuses | "All statuses" |
| E3 | Payment filter | Select | All / Unpaid / Partial / Paid | "All payments" |
| E5 | Table | Table | Order #, name, service, kg, total, balance, status, date | — |
| E6 | Row | Link | Opens SCR-5 | — |
| E7 | Add payment | Button per row | Opens payment panel | "Pay" |
| E8 | New order | Primary button | Opens SCR-4 | "New order" |
| E9 | Pagination | Controls | 25 per page | "Showing 1–25 of 320" |

**States:** loading skeleton rows; empty ("No orders match these filters."); error retry. **Validation:** date from ≤ to.

### SCR-4: New order
- **Purpose:** fastest counter entry.
- **Entry:** New order button on Orders (Dashboard: only before the first order).
- **Exit:** order detail; drawer closes on cancel.
- **Related:** US-4, FLOW-2, API-18.

**Layout:** right drawer 420 px desktop; full-screen sheet mobile. Fields top to bottom; price summary pinned above the Save button.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Name | Text input | Required, max 80, autofocus | "Customer name" |
| E2 | Phone | Tel input | Optional, max 20 | "Phone (optional)" |
| E3 | Service | Select | 7 active services with rate | "Service" |
| E4 | Weight | Number input | kg, 0.01 step, max 200 | "Weight (kg)" |
| E5 | Price preview | Summary | Charged kg (min 7) × rate; updates live | "7.00 kg × ₱120.00 = ₱840.00" |
| E7 | Save order | Primary button | Server recomputes; disabled while pending | "Save order" |
| E8 | Cancel | Ghost button | Closes drawer; confirms if fields filled | "Cancel" |
| E9 | Soap note | Hint | "Soap is deducted automatically for this service." | — |

**States:** idle; saving; error banner; success closes drawer and opens detail. **Validation:** name required; service required; weight 0.01–200 kg.

### SCR-5: Order detail
- **Purpose:** one order's full record and all actions.
- **Entry:** Orders row, recent order, after create.
- **Exit:** Orders; next order via back.
- **Related:** US-6–US-10, FLOW-3–FLOW-5.

**Layout:** header with #id, name, status chip; two columns desktop (details left, money right); stacked mobile.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Order number | Heading | `#00042` | — |
| E2 | Customer | Text | Name, phone link if present | — |
| E3 | Status stepper | Steps | Mark Claimed button | "Received" "Claimed" |
| E4 | Details | Definition list | Service, weight, charged kg, rate, created by, dates | — |
| E5 | Totals | Summary | Base, adjustments, total, paid, balance | — |
| E6 | Payment history | List | Amount, method, time, recorder | — |
| E7 | Add payment | Primary button | Opens panel; hidden if balance 0 | "Add payment" |
| E8 | Adjust | Secondary button | Owner only; opens form | "Adjust price" |
| E9 | Edit order | Secondary button | Owner only; disabled if paid > 0 | "Edit order" |

**States:** loading skeleton; error; paid state hides Add payment; claimed hides status actions. **Validation:** payment ≤ balance; adjustment ≠ 0 and reason required.

### SCR-6: Inventory
- **Purpose:** see and maintain stock.
- **Entry:** sidebar with inventory.view.
- **Exit:** item form.
- **Related:** US-11–US-14, API-12–16.

**Layout:** header with Add item (manage only) → table: item, unit, quantity, threshold, status, actions.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Add item | Primary button | Opens SCR-7; manage only | "Add item" |
| E2 | Item row | Table row | Name, unit, quantity, threshold | — |
| E3 | Status | Badge | Low when qty ≤ threshold; Negative when qty < 0 | "Low" "Negative" |
| E4 | Restock | Button | Opens qty form; manage only | "Restock" |
| E5 | Adjust | Button | Opens delta + reason; manage only | "Adjust" |
| E6 | Archived filter | Toggle | Shows archived items | "Show archived" |

**States:** empty ("No items yet. Add the soaps you use."); loading; error; read-only for staff without manage.

### SCR-7: Item form
- **Purpose:** create or edit an item.
- **Entry:** Add item or row edit.
- **Exit:** Inventory.
- **Related:** US-11, API-13, API-14.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Name | Text input | Required, max 80 | "Item name" |
| E2 | Unit | Text input | Required, max 20; free text | "Unit (kg, L, pcs)" |
| E3 | Low-stock threshold | Number input | ≥ 0, same unit | "Low-stock threshold" |
| E4 | Active | Toggle | Archive when off | "Active" |
| E5 | Save | Primary button | Validates and saves | "Save item" |
| E6 | Cancel | Ghost | Closes | "Cancel" |

**Validation:** name unique among active items; unit required; threshold ≥ 0.

### SCR-8: Reports
- **Purpose:** detailed sales, payments, and utang.
- **Entry:** sidebar with analytics.view.
- **Exit:** PDF downloads.
- **Related:** US-17, API-26–31.

**Layout:** date range bar with presets (Today, This week, This month, This year) → tabs Sales / Payments / Utang → table → Export file.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | From / To | Date inputs | Manila dates; default this month | "From" "To" |
| E2 | Presets | Buttons | Set range | "This month" |
| E3 | Tabs | Tabs | Sales by service, Payments by method, Utang | — |
| E4 | Sales table | Table | Service, orders, kg, sales | — |
| E5 | Payments table | Table | Cash, GCash, total | — |
| E6 | Utang table | Table | Order #, name, balance, age days | — |
| E7 | Export | Button | Downloads a PDF table for the active tab | "Export file" |

**States:** empty range message; loading; error retry.

### SCR-9: Staff — removed 2026-12-23 (A28)

### SCR-10: Settings
- **Purpose:** configuration and backup status.
- **Entry:** owner sidebar.
- **Exit:** tabs.
- **Related:** US-15, US-19, API-8–11, API-32–33.

**Layout:** tabs Services / Soap mapping / Shop / Backup / Appearance.

| ID | Element | Type | Behavior | Copy |
|---|---|---|---|---|
| E1 | Service row | Table row | Name, rate ₱/kg, active | — |
| E2 | Edit rate | Inline input | Saves on blur with confirm | "Rate per kg" |
| E3 | Soap mapping | Table | Item + quantity per load; add/remove rows | "Soap used per load" |
| E4 | Shop info | Form | Name, address, phone | "Shop name" |
| E5 | Backup status | Card | Last success time, size, result | "Last backup" |
| E6 | Run backup now | Button | Triggers job and shows result | "Back up now" |
| E7 | Theme | Radio | Dark / Light / System | "Appearance" |
| E8 | Change password | Form | Account tab: current, new, repeat; wrong current shows an inline error | "Change password" |

**States:** saving; success toast; error with reason; backup failure shown in red.

### SCR-11: 404 / Error
- **Purpose:** recover safely.
- **Entry:** unknown URL, 403, 500.
- **Exit:** Dashboard or Orders.
- **Copy:** "Page not found." / "You don't have access to this page." / "Something went wrong. Please try again."
- **Elements:** message, one primary button back, secondary retry for 500.

---

# PART B: UI/UX DESIGN BRIEF

## 1. Design Intent

### 1.1 Product Feel

- **Calm:** no visual noise; one primary action per screen.
- **Fast:** counter actions in one panel, no multi-page wizards.
- **Trustworthy:** money is large, exact, and never ambiguous.
- **Friendly:** plain words, no accounting jargon.
- **Clear:** status and balance are always visible.

### 1.2 Design Principles

1. **Minimal first.** Remove anything that does not help the user finish their task.
2. **Numbers lead.** Money and weight are the biggest text on money screens.
3. **One primary action per screen.** Always visually obvious.
4. **Consistent patterns.** Same component, same behavior, everywhere.
5. **Fast feedback.** Every action gets an immediate visible response.

### 1.3 Default Style Direction

- **Style:** minimal, flat, generous spacing, restrained color
- **Theme:** dark mode primary; light mode supported
- **Navigation:** left sidebar
- **Inspiration:** blueprint defaults, shadcn-like restraint
- **Avoid:** gradients, decorative illustrations, more than one accent, dense text walls

---

## 2. Color System

Updated 2026-12-19 to the owner's A&A LaundryTrack mock (`aa-laundrytrack.html`). Source of truth: `src/web/styles/tokens.css`. Short mock names are the base tokens; the older semantic names (`--surface`, `--accent`, ...) map onto them so Tailwind classes follow the theme.

### 2.1 Dark Theme (primary)

| Token | Role | Hex | Semantic alias |
|---|---|---|---|
| `--gold` | Brand / primary action | #F4B52E | `--accent`, `--accent-solid` |
| `--ink` | Text on gold | #1A2236 | `--on-accent` |
| `--navy` | Logo badge | #26354F | — |
| `--blue` | Logo wave, chart fade, toggles | #2584BD | — |
| `--bg` | App background | #0A101D | — |
| `--sf` | Cards, sidebar | #121A2D | `--surface` |
| `--hv` | Hover, inputs | #18223A | `--surface-2` |
| `--bd` | Dividers | #222D47 | `--border` |
| `--tx` | Primary text | #EEF1F7 | `--text` |
| `--mu` | Secondary text | #8E9AB4 | `--text-muted` |
| `--lk` | Links, active nav text | #F4B52E | `--accent-text` |
| `--ok` | Success / paid | #38C47C | `--success` |
| `--wn` | Warning / low stock | #F59E0B | `--warning` |
| `--er` | Error / negative | #EF5B5B | `--danger`, `--danger-text` |
| `--bl` | Info | #5BB0E0 | Tailwind `info` |

### 2.2 Light Theme (alternative)

Brand tokens (`--gold`, `--ink`, `--navy`, `--blue`) are shared.

| Token | Hex |
|---|---|
| `--bg` | #F3F5FA |
| `--sf` | #FFFFFF |
| `--hv` | #EEF1F8 |
| `--bd` | #DDE3EE |
| `--tx` | #16203A |
| `--mu` | #5D6985 |
| `--lk` | #935F06 |
| `--ok` | #12803F |
| `--wn` | #A15C07 |
| `--er` | #C62D2D |
| `--bl` | #1B6FA3 |

### 2.3 Color Rules

- Text contrast ≥ 4.5:1 (3:1 for large text and UI borders).
- Never color alone: status chips include text; low stock includes "Low".
- Gold is reserved for primary actions, active nav (3 px gold bar), links and the order progress bar; primary buttons use `--ink` text on gold.
- Status chips: received muted, claimed gold.
- Sales trend: orange line (`--c1`) with an orange area fade; solid grid in `--border`; tooltip uses `--surface-2`.
- Brand badge: "A&A" in gold on a navy rounded square with a blue wave (`Logo` in `ui.tsx`).

---

## 3. Typography

| Style | Size (desktop / mobile) | Weight | Line height | Use |
|---|---|---|---|---|
| H1 | 32 / 26 px | 600 | 1.2 | Page title |
| H2 | 24 / 20 px | 600 | 1.3 | Section title |
| H3 | 18 / 16 px | 600 | 1.4 | Card title |
| Body | 15 / 15 px | 400 | 1.6 | Main text |
| Small | 13 / 13 px | 400 | 1.5 | Labels, captions |
| Money | 28 / 22 px | 700 | 1.2 | KPI values, totals |
| Mono | 13 / 13 px | 400 | 1.5 | Order numbers, IDs |

- **Font stack:** `"Inter Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. Inter is bundled with the app (`@fontsource-variable/inter`), so it works offline and under CSP `default-src 'self'`.
- **Numerals:** `font-variant-numeric: tabular-nums` on all money and weight.
- **Max line length:** 65–75 characters for reading text.

---

## 4. Spacing, Layout, and Grid

- **Spacing scale (4 px base):** 4, 8, 12, 16, 24, 32, 48, 64
- **Radius:** 8 px controls and cards; 12 px modals; full for pills and avatars
- **Borders over shadows:** 1 px `--border`; shadows only for menus, drawers, modals
- **Content max width:** 1200 px; forms 720 px
- **Grid:** 12 columns desktop, 4 mobile; 24 px gutters desktop, 16 px mobile
- **Breakpoints:**

| Name | Width | Layout |
|---|---|---|
| Mobile | < 640 px | Single column, sidebar drawer |
| Tablet | 640–1023 px | 64 px icon rail, 1–2 columns |
| Desktop | ≥ 1024 px | 240 px sidebar, multi-column |

---

## 5. Theming and Dark Mode

- Dark is the default; follow OS setting on first visit, then remember choice in `localStorage`.
- Theme switch in Settings → Appearance and in the sidebar footer.
- All colors come from tokens; no hard-coded colors in components.
- No flash of wrong theme: inline script sets `data-theme` before paint.
- Charts and badges must stay readable in both themes.

---

## 6. Components

### CMP-1: Buttons
- **Variants:** primary (accent fill), secondary (border), ghost (text), destructive (danger)
- **Sizes:** medium 40 px, small 32 px; mobile tap target ≥ 44 px
- **States:** default, hover, focus ring 2 px, active, loading (spinner, label kept, disabled), disabled
- **Rules:** one primary per view; labels are verbs ("Save order", "Add payment")

### CMP-2: Inputs and Forms
- **Types:** text, tel, number, password with show/hide, textarea, select, date, toggle, radio
- **Select and DatePicker:** custom, not native widgets; label above the box, value and icon inside, floating fixed-position popover clamped to the viewport; DatePicker value stays `YYYY-MM-DD`, keyboard (arrows, PageUp/PageDown, Enter, Escape), Clear and Today in the footer
- **Layout:** label above, hint below, error replaces hint in danger with icon
- **Validation:** on blur and submit; never block typing
- **Rules:** one column on mobile; mark optional fields, not required ones

### CMP-3: Sidebar Navigation
- See Section 8

### CMP-4: Cards and Lists
- Surface, 1 px border, 16–24 px padding
- List rows: hover highlight, primary text, muted secondary, actions right; overflow menu on mobile

### CMP-5: Tables
- Sticky header, row hover, sortable only where specified, pagination 25 per page
- Mobile: rows become stacked cards with the same fields; no horizontal page scroll
- Money right-aligned, tabular numerals

### CMP-6: Modals and Drawers
- New order and order actions use a right drawer on desktop, full-screen sheet on mobile
- Centered modal for small forms (item, payment, adjustment)
- Close with X, Escape, overlay click; destructive confirmations are not used (no deletes)
- Focus trapped; returns to trigger on close

### CMP-7: Toasts and Alerts
- Toast bottom right desktop, top mobile; auto-dismiss 4 s; stays if it has an action
- Inline alert for page-level errors and offline banner

### CMP-8: Empty, Loading, Error States
- **Empty:** one line + one primary action
- **Loading:** skeletons matching the final layout
- **Error:** what happened, what to do, retry button

### CMP-9: Status Chips
- Received: neutral; Claimed: accent
- Payment: Unpaid danger, Partial warning, Paid success
- Always text + color; never color alone

### CMP-10: Chart
- Responsive line chart, 7/5/12 points
- Tooltip: bucket label, sales ₱, orders count
- Empty: flat line hidden, message "No sales in this period"
- Delta label above chart: "+12.4% vs previous week", green up, red down, muted flat

---

## 7. Icons, Imagery, and Motion

- **Icons:** Lucide outline, 20 px, 1.5 px stroke, always paired with a label in navigation
- **Imagery:** none in v1
- **Motion:** 150–200 ms hover and small transitions; 250 ms drawers; ease-out; opacity and transform only; respect `prefers-reduced-motion`
- **Sign-in:** the login logo flies to the sidebar (top bar on mobile) in 700 ms, the sidebar slides in, dashboard cards rise in sequence (about 1.5 s total). Skipped with `prefers-reduced-motion`

---

## 8. Sidebar Navigation Specification

### 8.1 Desktop (≥ 1024 px)
- **Width:** 240 px expanded, 64 px collapsed
- **Position:** fixed left, full height, `--surface`, 1 px right border
- **Structure:** shop name → 5 nav items → spacer → light/dark switch, user menu (profile, logout)
- **Active item:** accent text, `--surface-2` background, 2 px accent bar on the left
- **Collapse:** button at the bottom; state saved per browser

### 8.2 Tablet (640–1023 px)
- 64 px icon rail by default; expands as overlay on tap; tooltips on hover/focus

### 8.3 Mobile (< 640 px)
- Sidebar hidden; drawer from a menu button in the top bar
- Drawer covers 80% width with dim overlay; closes on overlay tap, link tap, Escape
- Top bar: menu button, page title, one contextual action

### 8.4 Behavior Rules
- Maximum 6 primary items
- Current page marked with `aria-current="page"`
- Keyboard: Tab through items, Enter opens, Escape closes drawer
- Badges only for low stock (owner) and unpaid count (optional, off by default)

---

## 9. Responsive Behavior

| Element | Desktop | Tablet | Mobile |
|---|---|---|---|
| Sidebar | 240 px | 64 px rail | Drawer |
| Page padding | 32 px | 24 px | 16 px |
| Columns | Multi | 1–2 | 1 |
| Tables | Full table | Full table | Stacked cards |
| Drawers | Right 420 px | Right 420 px | Full screen |
| Primary action | Page header | Page header | Full-width bottom bar |
| Hover effects | Yes | Limited | None (active state) |

- Mobile first, then enhance.
- No horizontal page scroll at any width.
- Touch targets ≥ 44×44 px, 8 px apart.
- Test widths: 360, 390, 768, 1024, 1440.

---

## 10. Accessibility

Target: WCAG 2.1 AA.

- [ ] Contrast meets minimums in both themes
- [ ] Every interactive element reachable by keyboard
- [ ] Visible focus ring on all focusable elements
- [ ] Semantic HTML: landmarks, headings in order, buttons vs links
- [ ] Form fields have labels; errors announced to screen readers
- [ ] Chart has a text summary and table alternative
- [ ] Drawers and modals trap focus and restore it
- [ ] Motion respects `prefers-reduced-motion`
- [ ] Text scales to 200% without breaking layout

---

## 11. Content and Copy Guidelines

- **Voice:** plain, direct, friendly; no jargon
- **Buttons:** verb first ("Save order", not "Submit")
- **Errors:** say what happened and how to fix it; never blame the user
- **Empty states:** one line of explanation plus the action
- **Capitalization:** sentence case
- **Language:** English

**Core copy table:**

| Location | Copy |
|---|---|
| Login button | "Sign in" |
| Login error | "Username or password is incorrect." |
| Dashboard empty | "No sales yet. Create the first order." |
| Orders empty | "No orders match these filters." |
| New order button | "New order" |
| Save order | "Save order" |
| Payment success | "Payment recorded." |
| Overpayment | "Amount is more than the remaining balance of ₱{balance}." |
| Adjustment blocked | "This would make the total lower than the amount already paid." |
| Low stock | "Low stock" |
| Offline remote | "You're offline. Reconnect to save." |
| Generic error | "Something went wrong. Please try again." |
| 403 | "You don't have access to this page." |
| 404 | "Page not found." |
| Session expired | "Session expired. Please sign in again." |

---

## 12. Design Deliverables and Handoff

- **Tokens:** CSS variables in `src/web/styles/tokens.css`, mapped into Tailwind theme
- **Components:** every CMP built once and reused
- **Screens first:** Login, Orders + New order, Order detail, Dashboard, Inventory
- **Review checklist per screen:**
  - [ ] Matches the screen spec
  - [ ] All states implemented
  - [ ] Works at 360, 390, 768, 1024, 1440
  - [ ] Works in dark and light
  - [ ] Accessibility checklist passes
  - [ ] Uses tokens and shared components only

---

# DOC 4: BACKEND SCHEMA

## 1. Overview

### 1.1 Summary

SQLite stores 11 tables: users, sessions, services, inventory_items, service_consumables, orders, order_adjustments, payments, inventory_movements, audit_log, and settings. Orders carry price snapshots and running totals; money corrections are adjustment rows; stock changes are movement rows; every sensitive action writes an audit row.

### 1.2 Schema Goals

| ID | Goal | Source | Target |
|---|---|---|---|
| SG-1 | Money and balance integrity at the DB level | FR-4, FR-9 | CHECK constraints reject bad totals and overpayment |
| SG-2 | Fast local dashboard and list queries | NFR-1 | Critical queries under 100 ms at 15,000 orders |
| SG-3 | Safe evolution | NFR-8 | Every change ships as a reversible migration |
| SG-4 | Full history, no destructive edits | FR-12 | No DELETE on orders, payments, movements, audit |

### 1.3 Assumptions and Open Questions

See G.2. A8 and A9 are data values the owner supplies before go-live.

### 1.4 Expected Data Volume

| Entity | Rows at launch | Rows after 1 year | Growth driver |
|---|---|---|---|
| users | 2–4 | 5 | Staff turnover |
| services | 7 | 8–10 | New services |
| inventory_items | 5–15 | 20 | Products |
| service_consumables | 5–20 | 30 | Mappings |
| orders | 0 | ~15,000 | 40/day |
| order_adjustments | 0 | ~500 | Corrections |
| payments | 0 | ~17,000 | 1–2 per order |
| inventory_movements | 0 | ~45,000 | Sales + restocks |
| audit_log | 0 | ~30,000 | Actions |
| sessions | 1–5 | 5 | Active logins |

---

## 2. Conventions

- **Table names:** plural snake_case.
- **Column names:** singular snake_case; money ends `_centavos`; weight ends `_g`; quantity ends `_milli`.
- **Primary keys:** `INTEGER PRIMARY KEY AUTOINCREMENT`; single writer, local only, no sync, so integer identity is simpler than UUID.
- **Foreign keys:** `<table_singular>_id`; `PRAGMA foreign_keys = ON` on every connection.
- **Timestamps:** `TEXT` ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.sssZ`); every table has `created_at`; mutable tables have `updated_at`; app sets both.
- **Soft delete:** `is_active` on users, services, inventory_items. Orders and contracts use `deleted_at`. Payments, adjustments, movements and audit are append-only.
- **Money:** integer centavos; **weight:** integer grams; **quantities:** integer thousandths of the item's unit (`5000` = 5.000 kg or 5.000 L or 5 pieces). No floats.
- **Booleans:** `INTEGER` 0/1 with CHECK.
- **Enums:** CHECK constraints; values in Section 6.
- **Text lengths:** enforced by CHECK: names ≤ 80, usernames ≤ 40, units ≤ 20, reasons ≤ 200, notes ≤ 300, phone ≤ 20.
- **Constraints and indexes:** `pk_`, `fk_`, `uq_`, `ck_`, `idx_` prefixes (SQLite enforces names on named constraints; indexes named explicitly).
- **Case:** usernames stored trimmed, compared lowercase; names compared case-insensitively for search.
- **SQLite pragmas:** `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`, `wal_autocheckpoint=1000`.

---

## 3. Entity Relationship Overview

### 3.1 Diagram

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--o{ ORDERS : creates
    USERS ||--o{ PAYMENTS : records
    USERS ||--o{ ORDER_ADJUSTMENTS : makes
    USERS ||--o{ INVENTORY_MOVEMENTS : performs
    USERS ||--o{ AUDIT_LOG : writes
    SERVICES ||--o{ ORDERS : "is chosen in"
    SERVICES ||--o{ SERVICE_CONSUMABLES : uses
    INVENTORY_ITEMS ||--o{ SERVICE_CONSUMABLES : "is used by"
    INVENTORY_ITEMS ||--o{ INVENTORY_MOVEMENTS : moves
    ORDERS ||--o{ PAYMENTS : receives
    ORDERS ||--o{ ORDER_ADJUSTMENTS : carries
    ORDERS ||--o{ INVENTORY_MOVEMENTS : consumes
```

### 3.2 Relationship Summary

| Parent | Child | Type | On delete | Notes |
|---|---|---|---|---|
| users | sessions | 1 to many | CASCADE | Sessions die with user |
| users | orders | 1 to many | RESTRICT | History keeps creator |
| users | payments | 1 to many | RESTRICT | History keeps recorder |
| users | order_adjustments | 1 to many | RESTRICT | History keeps actor |
| users | inventory_movements | 1 to many | RESTRICT | History keeps actor |
| users | audit_log | 1 to many | RESTRICT | History keeps actor |
| services | orders | 1 to many | RESTRICT | Orders keep snapshot |
| services | service_consumables | 1 to many | CASCADE | Mapping dies with service |
| inventory_items | service_consumables | 1 to many | RESTRICT | Archived items remain mapped |
| inventory_items | inventory_movements | 1 to many | RESTRICT | History kept |
| orders | payments | 1 to many | RESTRICT | Never deleted |
| orders | order_adjustments | 1 to many | RESTRICT | Never deleted |
| orders | inventory_movements | 1 to many | SET NULL | Movement survives; order never deleted anyway |

---

## 4. Table Definitions

### TBL-1: users
- **Purpose:** login accounts and staff permissions.
- **Related:** US-1–US-3, FR-1, FR-2, FR-21, SEC-1–SEC-4.
- **Rows:** 2–5. **Delete:** soft (`is_active = 0`).

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK | — |
| username | TEXT | NO | — | UNIQUE lower, length 3–40 | Login name |
| display_name | TEXT | NO | — | length 1–80 | Shown on audit rows |
| password_hash | TEXT | NO | — | — | Argon2id hash |
| role | TEXT | NO | 'staff' | CHECK owner/staff | Access role |
| permissions_json | TEXT | NO | '{}' | valid JSON, keys from ENUM-5 | Staff toggles; ignored for owner |
| is_active | INTEGER | NO | 1 | CHECK 0/1 | Deactivated users cannot log in |
| last_login_at | TEXT | YES | — | ISO UTC | — |
| created_at | TEXT | NO | — | ISO UTC | — |
| updated_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  username         TEXT    NOT NULL CHECK (length(username) BETWEEN 3 AND 40),
  display_name     TEXT    NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  password_hash    TEXT    NOT NULL,
  role             TEXT    NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','staff')),
  permissions_json TEXT    NOT NULL DEFAULT '{}',
  is_active        INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  last_login_at    TEXT    NULL,
  created_at       TEXT    NOT NULL,
  updated_at       TEXT    NOT NULL,
  CONSTRAINT ck_users_permissions_json CHECK (json_valid(permissions_json))
);
CREATE UNIQUE INDEX uq_users_username ON users(lower(username));
```
- **Enforced here:** role values, active flag, JSON validity, unique username.
- **Enforced in app:** exactly one owner (bootstrap + patch guard), permission keys, password hashing.

### TBL-2: sessions
- **Purpose:** server-side login sessions.
- **Related:** US-1, SEC-2.
- **Rows:** 1–10. **Delete:** hard, on logout or expiry purge.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | TEXT | NO | — | PK | SHA-256 hex of cookie token |
| user_id | INTEGER | NO | — | FK users.id ON DELETE CASCADE | Owner of session |
| expires_at | TEXT | NO | — | ISO UTC | 7 days after login |
| created_at | TEXT | NO | — | ISO UTC | — |
| last_seen_at | TEXT | NO | — | ISO UTC | Throttled update every 5 min |

**SQL:**
```sql
CREATE TABLE sessions (
  id           TEXT    PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   TEXT    NOT NULL,
  created_at   TEXT    NOT NULL,
  last_seen_at TEXT    NOT NULL
);
```

### TBL-3: services
- **Purpose:** the 7 laundry services and their rates.
- **Related:** US-15, FR-13.
- **Rows:** 7–10. **Delete:** soft (`is_active = 0`).

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK | — |
| name | TEXT | NO | — | UNIQUE lower, length 1–60 | Service name |
| rate_centavos_per_kg | INTEGER | NO | — | CHECK > 0 | Price per kg |
| includes_soap | INTEGER | NO | 0 | CHECK 0/1 | Display flag; mapping decides deduction |
| is_active | INTEGER | NO | 1 | CHECK 0/1 | Hidden from New order when 0 |
| sort_order | INTEGER | NO | 0 | CHECK ≥ 0 | Display order |
| created_at | TEXT | NO | — | ISO UTC | — |
| updated_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE services (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  name                 TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  rate_centavos_per_kg INTEGER NOT NULL CHECK (rate_centavos_per_kg > 0),
  includes_soap        INTEGER NOT NULL DEFAULT 0 CHECK (includes_soap IN (0,1)),
  is_active            INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order           INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at           TEXT    NOT NULL,
  updated_at           TEXT    NOT NULL
);
CREATE UNIQUE INDEX uq_services_name ON services(lower(name));
```

### TBL-4: inventory_items
- **Purpose:** soaps and consumables tracked in stock.
- **Related:** US-11, US-13, US-14, FR-14–FR-16.
- **Rows:** 5–30. **Delete:** soft (`is_active = 0`).

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK | — |
| name | TEXT | NO | — | length 1–80; unique among active | Item name |
| unit | TEXT | NO | — | length 1–20 | kg, L, pcs, etc. |
| quantity_milli | INTEGER | NO | 0 | — (negative allowed, A14) | Stock in thousandths of unit |
| low_stock_threshold_milli | INTEGER | NO | 0 | CHECK ≥ 0 | Low when qty ≤ threshold |
| is_active | INTEGER | NO | 1 | CHECK 0/1 | Archived when 0 |
| created_at | TEXT | NO | — | ISO UTC | — |
| updated_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE inventory_items (
  id                         INTEGER PRIMARY KEY AUTOINCREMENT,
  name                       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  unit                       TEXT    NOT NULL CHECK (length(unit) BETWEEN 1 AND 20),
  quantity_milli             INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold_milli  INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_threshold_milli >= 0),
  is_active                  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at                 TEXT    NOT NULL,
  updated_at                 TEXT    NOT NULL
);
CREATE UNIQUE INDEX uq_inventory_items_active_name ON inventory_items(lower(name)) WHERE is_active = 1;
```

### TBL-5: service_consumables
- **Purpose:** fixed soap quantities per service per load; a sale deducts `qty_milli × loads` (since 2026-12-19; before, once per order).
- **Related:** US-12, US-15, FR-6, A9.
- **Rows:** up to 30. **Delete:** hard within a mapping replacement (owner replaces the set).

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| service_id | INTEGER | NO | — | FK services.id ON DELETE CASCADE | Service |
| item_id | INTEGER | NO | — | FK inventory_items.id ON DELETE RESTRICT | Item |
| qty_milli | INTEGER | NO | — | CHECK > 0 | Quantity per load (default 100 = 0.1 unit, 1:10) |

**SQL:**
```sql
CREATE TABLE service_consumables (
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  item_id    INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  qty_milli  INTEGER NOT NULL CHECK (qty_milli > 0),
  PRIMARY KEY (service_id, item_id)
);
```

### TBL-5b: addon_consumables (MIG-12)
- **Purpose:** stock one add-on uses per quantity sold; a sale deducts `qty_milli × addon qty` from the item. Dryer extension and Wash extension have no row (time only).
- **Related:** A9, FR-6. API: `PUT /api/v1/addons/:id/consumables` (owner, same body as API-11); `GET /addons` returns `consumables`.
- **Rows:** a few. **Delete:** hard within a mapping replacement; CASCADE with the add-on.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| addon_id | INTEGER | NO | — | FK addons.id ON DELETE CASCADE | Add-on |
| item_id | INTEGER | NO | — | FK inventory_items.id ON DELETE RESTRICT | Item |
| qty_milli | INTEGER | NO | — | CHECK > 0 | Quantity per add-on (default 100 = 0.1 unit) |

**Deduction (API-18, one transaction):** for each item, `Σ service qty_milli × loads + Σ addon qty_milli × addon qty`, written as one `inventory_movements` row (`reason='sale'`, `order_id`). Stock may go negative (A14). Order edits (API-21) do not re-deduct; corrections go through adjustments.

**Loads estimate (SCR-6, Dashboard low stock):** `GET /inventory-items` adds `perLoadMilli` = the largest service mapping for the item, else the largest add-on mapping, else null (UI uses 100). Shown as `12.5 L · ~125 loads` = `floor(quantity_milli / perLoadMilli)`, 0 when empty or negative (`src/shared/inventory.ts`).

### TBL-6: orders
- **Purpose:** every sale; the center of the system.
- **Related:** US-4–US-10, FR-3–FR-12, A6, A7, A13, A15.
- **Rows:** ~15,000/year. **Delete:** never.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK; displayed as `#` + 5 digits | Order number |
| client_request_id | TEXT | YES | — | UNIQUE | Idempotency key from UI |
| customer_name | TEXT | NO | — | length 1–80 | Identifier |
| customer_phone | TEXT | YES | — | length ≤ 20 | Optional |
| service_id | INTEGER | NO | — | FK services.id ON DELETE RESTRICT | Selected service |
| service_name | TEXT | NO | — | length 1–60 | Snapshot |
| includes_soap | INTEGER | NO | 0 | CHECK 0/1 | Snapshot |
| weight_g | INTEGER | NO | — | CHECK 10–200000 | Actual weight |
| charged_weight_g | INTEGER | NO | — | CHECK ≥ 7000 | Max(weight, 7 kg) |
| rate_centavos_per_kg | INTEGER | NO | — | CHECK > 0 | Snapshot rate |
| base_centavos | INTEGER | NO | — | CHECK ≥ 0 | Round(rate × charged / 1000) |
| total_centavos | INTEGER | NO | — | CHECK ≥ 0 | base + adjustments |
| paid_centavos | INTEGER | NO | 0 | CHECK ≥ 0, ≤ total | Sum of payments |
| status | TEXT | NO | 'received' | CHECK enum | Lifecycle |
| note | TEXT | YES | — | length ≤ 300 | Free text |
| created_by | INTEGER | NO | — | FK users.id ON DELETE RESTRICT | Recorder |
| created_at | TEXT | NO | — | ISO UTC | Order date = sale date |
| updated_at | TEXT | NO | — | ISO UTC | — |
| claimed_at | TEXT | YES | — | ISO UTC | Set when Claimed |

**SQL:**
```sql
CREATE TABLE orders (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  client_request_id     TEXT    NULL,
  customer_name         TEXT    NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 80),
  customer_phone        TEXT    NULL CHECK (customer_phone IS NULL OR length(customer_phone) <= 20),
  service_id            INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  service_name          TEXT    NOT NULL CHECK (length(service_name) BETWEEN 1 AND 60),
  includes_soap         INTEGER NOT NULL DEFAULT 0 CHECK (includes_soap IN (0,1)),
  weight_g              INTEGER NOT NULL CHECK (weight_g BETWEEN 10 AND 200000),
  charged_weight_g      INTEGER NOT NULL CHECK (charged_weight_g >= 7000),
  rate_centavos_per_kg  INTEGER NOT NULL CHECK (rate_centavos_per_kg > 0),
  base_centavos         INTEGER NOT NULL CHECK (base_centavos >= 0),
  total_centavos        INTEGER NOT NULL CHECK (total_centavos >= 0),
  paid_centavos         INTEGER NOT NULL DEFAULT 0 CHECK (paid_centavos >= 0),
  status                TEXT    NOT NULL DEFAULT 'received'
                        CHECK (status IN ('received','washing','ready','claimed')),
  note                  TEXT    NULL CHECK (note IS NULL OR length(note) <= 300),
  created_by            INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at            TEXT    NOT NULL,
  updated_at            TEXT    NOT NULL,
  claimed_at            TEXT    NULL,
  CONSTRAINT uq_orders_client_request UNIQUE (client_request_id),
  CONSTRAINT ck_orders_paid_le_total CHECK (paid_centavos <= total_centavos),
  CONSTRAINT ck_orders_claimed_at CHECK (
    (status = 'claimed' AND claimed_at IS NOT NULL) OR
    (status <> 'claimed' AND claimed_at IS NULL)
  )
);
```
- **Enforced here:** minimum charge ≥ 7000 g, paid never exceeds total, claimed needs timestamp, idempotency key unique.
- **Enforced in app:** charged = max(weight, 7000); base = round(rate × charged / 1000); total = base + adjustments; paid = sum(payments); snapshot fields copied in the create transaction.

### TBL-7: order_adjustments
- **Purpose:** owner-only price corrections with reason.
- **Related:** US-8, FR-10, FR-12.
- **Rows:** ~500/year. **Delete:** never. **Update:** never.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK | — |
| order_id | INTEGER | NO | — | FK orders.id ON DELETE RESTRICT | Order |
| amount_centavos | INTEGER | NO | — | CHECK ≠ 0 | Negative or positive |
| reason | TEXT | NO | — | length 1–200 | Why |
| created_by | INTEGER | NO | — | FK users.id ON DELETE RESTRICT | Owner |
| created_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE order_adjustments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  amount_centavos INTEGER NOT NULL CHECK (amount_centavos <> 0),
  reason         TEXT    NOT NULL CHECK (length(reason) BETWEEN 1 AND 200),
  created_by     INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     TEXT    NOT NULL
);
```

### TBL-8: payments
- **Purpose:** money received per order.
- **Related:** US-7, FR-8, FR-9, FR-12.
- **Rows:** ~17,000/year. **Delete:** never. **Update:** never.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK | — |
| order_id | INTEGER | NO | — | FK orders.id ON DELETE RESTRICT | Order |
| amount_centavos | INTEGER | NO | — | CHECK > 0 | Paid amount |
| method | TEXT | NO | — | CHECK cash/gcash | Method |
| paid_at | TEXT | NO | — | ISO UTC | Counts for cash collected |
| recorded_by | INTEGER | NO | — | FK users.id ON DELETE RESTRICT | Recorder |
| client_request_id | TEXT | YES | — | UNIQUE | Idempotency key |
| created_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE payments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id          INTEGER NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  amount_centavos   INTEGER NOT NULL CHECK (amount_centavos > 0),
  method            TEXT    NOT NULL CHECK (method IN ('cash','gcash')),
  paid_at           TEXT    NOT NULL,
  recorded_by       INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_request_id TEXT    NULL,
  created_at        TEXT    NOT NULL,
  CONSTRAINT uq_payments_client_request UNIQUE (client_request_id)
);
```

### TBL-9: inventory_movements
- **Purpose:** every stock change, append-only.
- **Related:** US-12, US-13, FR-6, FR-15.
- **Rows:** ~45,000/year. **Delete:** never. **Update:** never.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK | — |
| item_id | INTEGER | NO | — | FK inventory_items.id ON DELETE RESTRICT | Item |
| delta_milli | INTEGER | NO | — | CHECK ≠ 0 | Signed change |
| reason | TEXT | NO | — | CHECK sale/restock/adjustment | Cause |
| order_id | INTEGER | YES | — | FK orders.id ON DELETE SET NULL | Set for sale |
| note | TEXT | YES | — | length ≤ 200 | Required for adjustment |
| created_by | INTEGER | NO | — | FK users.id ON DELETE RESTRICT | Actor |
| created_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE inventory_movements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id     INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  delta_milli INTEGER NOT NULL CHECK (delta_milli <> 0),
  reason      TEXT    NOT NULL CHECK (reason IN ('sale','restock','adjustment')),
  order_id    INTEGER NULL REFERENCES orders(id) ON DELETE SET NULL,
  note        TEXT    NULL CHECK (note IS NULL OR length(note) <= 200),
  created_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at  TEXT    NOT NULL,
  CONSTRAINT ck_movements_sale_order CHECK (
    (reason = 'sale' AND order_id IS NOT NULL) OR
    (reason <> 'sale' AND order_id IS NULL)
  ),
  CONSTRAINT ck_movements_adjustment_note CHECK (
    reason <> 'adjustment' OR (note IS NOT NULL AND length(note) >= 1)
  )
);
```

### TBL-10: audit_log
- **Purpose:** who did what, for sensitive actions.
- **Related:** US-6, US-8, US-9, US-15, FR-11, FR-21.
- **Rows:** ~30,000/year. **Delete:** never. **Update:** never.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| id | INTEGER | NO | autoincrement | PK | — |
| actor_id | INTEGER | NO | — | FK users.id ON DELETE RESTRICT | Who |
| action | TEXT | NO | — | length 1–60 | e.g. order.status_changed |
| entity_type | TEXT | NO | — | CHECK order/user/service/item/payment/adjustment/settings | Target type |
| entity_id | INTEGER | YES | — | — | Target id |
| details_json | TEXT | NO | '{}' | valid JSON | Old/new values |
| created_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action       TEXT    NOT NULL CHECK (length(action) BETWEEN 1 AND 60),
  entity_type  TEXT    NOT NULL CHECK (entity_type IN ('order','user','service','item','payment','adjustment','settings')),
  entity_id    INTEGER NULL,
  details_json TEXT    NOT NULL DEFAULT '{}' CHECK (json_valid(details_json)),
  created_at   TEXT    NOT NULL
);
```

### TBL-11: settings
- **Purpose:** key/value shop configuration.
- **Related:** US-15, US-19, API-32, API-33.
- **Rows:** < 20. **Delete:** never.

| Column | Type | Null | Default | Constraints | Description |
|---|---|---|---|---|---|
| key | TEXT | NO | — | PK, length ≤ 60 | e.g. `shop.name` |
| value | TEXT | NO | — | length ≤ 500 | String value |
| updated_at | TEXT | NO | — | ISO UTC | — |

**SQL:**
```sql
CREATE TABLE settings (
  key        TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 60),
  value      TEXT NOT NULL CHECK (length(value) <= 500),
  updated_at TEXT NOT NULL
);
```

**Keys:** `shop.name`, `shop.address`, `shop.phone`, `backup.last_success_at`, `backup.last_size_bytes`, `backup.last_status`, `backup.last_error`, `app.theme_default`.

---

## 5. Constraints and Integrity Rules

| ID | Table | Rule | Mechanism |
|---|---|---|---|
| CON-1 | users | Username unique regardless of case | Unique index on lower(username) |
| CON-2 | services | Name unique regardless of case | Unique index on lower(name) |
| CON-3 | inventory_items | Active name unique | Partial unique index |
| CON-4 | orders | Charged weight at least 7000 g | CHECK |
| CON-5 | orders | Paid never exceeds total | CHECK + app check |
| CON-6 | orders | Claimed requires claimed_at | CHECK |
| CON-7 | orders | Client request unique | UNIQUE |
| CON-8 | payments | Amount > 0 | CHECK |
| CON-9 | payments | Method in cash/gcash | CHECK |
| CON-10 | payments | Client request unique | UNIQUE |
| CON-11 | order_adjustments | Amount ≠ 0, reason required | CHECK |
| CON-12 | inventory_movements | Delta ≠ 0; sale has order; adjustment has note | CHECK |
| CON-13 | service_consumables | Quantity > 0 | CHECK |
| CON-14 | services | Rate > 0 | CHECK |
| CON-15 | orders | Weight 10 g–200 kg | CHECK |

**Foreign keys:**

| Constraint | Child column | Parent | On delete | On update |
|---|---|---|---|---|
| fk_sessions_user_id | sessions.user_id | users.id | CASCADE | CASCADE |
| fk_orders_service_id | orders.service_id | services.id | RESTRICT | CASCADE |
| fk_orders_created_by | orders.created_by | users.id | RESTRICT | CASCADE |
| fk_consumables_service_id | service_consumables.service_id | services.id | CASCADE | CASCADE |
| fk_consumables_item_id | service_consumables.item_id | inventory_items.id | RESTRICT | CASCADE |
| fk_adjustments_order_id | order_adjustments.order_id | orders.id | RESTRICT | CASCADE |
| fk_adjustments_created_by | order_adjustments.created_by | users.id | RESTRICT | CASCADE |
| fk_payments_order_id | payments.order_id | orders.id | RESTRICT | CASCADE |
| fk_payments_recorded_by | payments.recorded_by | users.id | RESTRICT | CASCADE |
| fk_movements_item_id | inventory_movements.item_id | inventory_items.id | RESTRICT | CASCADE |
| fk_movements_order_id | inventory_movements.order_id | orders.id | SET NULL | CASCADE |
| fk_movements_created_by | inventory_movements.created_by | users.id | RESTRICT | CASCADE |
| fk_audit_actor_id | audit_log.actor_id | users.id | RESTRICT | CASCADE |

---

## 6. Enums and Lookup Values

| ID | Name | Values | Used by | Storage |
|---|---|---|---|---|
| ENUM-1 | user_role | owner, staff | users.role | CHECK |
| ENUM-2 | order_status | received, claimed; washing and ready unused since MIG-18 | orders.status | CHECK |
| ENUM-3 | payment_method | cash, gcash | payments.method | CHECK |
| ENUM-4 | movement_reason | sale, restock, adjustment | inventory_movements.reason | CHECK |
| ENUM-5 | permission_key | orders.create, orders.update_status, payments.record, inventory.view, inventory.manage, analytics.view | users.permissions_json | JSON validated in app |
| ENUM-6 | entity_type | order, user, service, item, payment, adjustment, settings | audit_log.entity_type | CHECK |

Adding a value later: new migration that rebuilds the table CHECK (SQLite cannot alter CHECK), or add to the Zod enum and CHECK together. Never edit an applied migration.

---

## 7. Indexes

| ID | Table | Index | Columns | Type | Unique | Supports |
|---|---|---|---|---|---|---|
| IDX-1 | users | uq_users_username | lower(username) | B-tree | Yes | Login lookup |
| IDX-2 | users | idx_sessions_user_id | sessions.user_id | B-tree | No | Session lookup, logout all |
| IDX-3 | sessions | idx_sessions_expires_at | expires_at | B-tree | No | Expired session purge |
| IDX-4 | services | uq_services_name | lower(name) | B-tree | Yes | Duplicate guard |
| IDX-5 | inventory_items | uq_inventory_items_active_name | lower(name) WHERE is_active=1 | Partial | Yes | Duplicate guard |
| IDX-6 | orders | idx_orders_created_at | created_at DESC | B-tree | No | Orders list, dashboard series |
| IDX-7 | orders | idx_orders_status | status | B-tree | No | Status filter, in-progress counts |
| IDX-8 | orders | idx_orders_customer_name | customer_name COLLATE NOCASE | B-tree | No | Name search prefix |
| IDX-9 | orders | idx_orders_unpaid | created_at WHERE paid_centavos < total_centavos | Partial | No | Utang list |
| IDX-10 | payments | idx_payments_order_id | order_id | B-tree | No | Order detail payments |
| IDX-11 | payments | idx_payments_paid_at | paid_at | B-tree | No | Cash collected series, reports |
| IDX-12 | order_adjustments | idx_adjustments_order_id | order_id | B-tree | No | Order detail adjustments |
| IDX-13 | inventory_movements | idx_movements_item_created | item_id, created_at DESC | B-tree | No | Item history |
| IDX-14 | inventory_movements | idx_movements_order_id | order_id | B-tree | No | Order detail soap usage |
| IDX-15 | audit_log | idx_audit_entity | entity_type, entity_id, created_at DESC | B-tree | No | Audit lookup per order |

- Outer `UNIQUE` constraints on `orders.client_request_id` and `payments.client_request_id` create automatic indexes.
- No speculative indexes; every index names its query.

**Full-text search:** not required; name search uses LIKE prefix with IDX-8.

---

## 8. Access Control and Row Security

Enforcement is application-level: session middleware resolves the user; permission middleware checks the route; service functions enforce owner-only rules. SQLite has no row-level security; the single process is the only writer.

| ID | Table | Operation | Who | Condition |
|---|---|---|---|---|
| POL-1 | users | SELECT | Owner | all users, never password_hash |
| POL-2 | users | SELECT | Staff | own row only |
| POL-3 | users | INSERT/UPDATE | Owner | cannot remove last owner |
| POL-4 | sessions | ALL | System | only via auth service |
| POL-5 | services | SELECT | Staff | all |
| POL-6 | services | INSERT/UPDATE | Owner | all |
| POL-7 | inventory_items | SELECT | inventory.view | all |
| POL-8 | inventory_items | INSERT/UPDATE | inventory.manage | all |
| POL-9 | service_consumables | SELECT | Any logged in | read via services |
| POL-10 | service_consumables | REPLACE | Owner | all |
| POL-11 | orders | SELECT | Any logged in | all orders (A18) |
| POL-12 | orders | INSERT | orders.create | server computes money |
| POL-13 | orders | UPDATE status | orders.update_status | forward only |
| POL-14 | orders | UPDATE service/weight | Owner | paid_centavos = 0 |
| POL-15 | order_adjustments | INSERT | Owner | total stays ≥ paid |
| POL-16 | payments | INSERT | payments.record | amount ≤ balance |
| POL-17 | inventory_movements | INSERT | System / inventory.manage | via service functions only |
| POL-18 | audit_log | INSERT | System | via service functions only |
| POL-19 | audit_log | SELECT | Owner | via order history |
| POL-20 | settings | ALL | Owner | validated keys |

- **Database roles:** one SQLite file and one connection owner; no separate DB roles. OS file permissions limit access to the service account and administrators.
- **Sensitive columns:** `users.password_hash`, `sessions.id` are never returned by any API response; enforced by explicit response mappers.
- **Row-level security:** off (SQLite).

```sql
-- No database RLS. Example app check (pseudo):
-- requirePermission('orders.edit', user) && order.paid_centavos === 0
```

---

## 9. Migrations

- **Tool:** hand-written `NNNN_name.up.sql` / `.down.sql` in `drizzle/` (drizzle-kit cannot generate downs), applied by `npm run db:migrate`, reverted by `npm run db:rollback`; journal table `schema_migrations`. Drizzle table definitions live in `src/server/db/schema.ts` for typed queries; a test fails if they drift from the SQL.
- **File naming:** `0001_create_users.up.sql` + `0001_create_users.down.sql` (ordered, never edited after apply).
- **Rules:** one logical change per migration; every migration has an up and a down; destructive changes use stop-use-then-drop across releases; migrations run inside a transaction; backup before production migrate; idempotent via the migration journal.

| ID | Order | Name | Creates / changes | Depends on | Reversible |
|---|---|---|---|---|---|
| MIG-1 | 0001 | create_users | TBL-1, IDX-1 | none | Yes |
| MIG-2 | 0002 | create_sessions | TBL-2, IDX-2, IDX-3 | MIG-1 | Yes |
| MIG-3 | 0003 | create_services | TBL-3, IDX-4 | none | Yes |
| MIG-4 | 0004 | create_inventory | TBL-4, TBL-5, IDX-5 | MIG-3 | Yes |
| MIG-5 | 0005 | create_orders | TBL-6, TBL-7, TBL-8, IDX-6–IDX-12 | MIG-1, MIG-3 | Yes |
| MIG-6 | 0006 | create_movements_audit | TBL-9, TBL-10, IDX-13–IDX-15 | MIG-4, MIG-5 | Yes |
| MIG-7 | 0007 | create_settings | TBL-11 | none | Yes |
| MIG-8 | 0008 | seed_services_settings | 7 services, default settings | MIG-3, MIG-7 | Yes |
| MIG-9 | 0009 | seed_self_service | 5 self-service services (customer washes, dries, folds) | MIG-8 | Yes |
| MIG-10 | 0010 | per_load_pricing | Rename `rate_centavos_per_kg` → `price_centavos_per_load` (services, orders); add `orders.loads`; tables `addons`, `order_addons` (name/price snapshot) | MIG-9 | Yes |
| MIG-11 | 0011 | seed_shop_prices | Owner's real prices: 7 per-load services, 5 add-ons; deactivates the 12 example services | MIG-10 | Yes |
| MIG-12 | 0012 | addon_consumables | TBL-5b `addon_consumables` (stock per add-on qty). Default 1:10 mapping is seed data, not migration (`scripts/seed-consumables.sql`, run by `npm run seed`) | MIG-11 | Yes |
| MIG-13 | 0013 | dryer_extension_price | Self-service dryer extension ₱35 → ₱25 per shop sign; only if still at the seeded ₱35 | MIG-11 | Yes |

---

## 10. Seed and Test Data

### 10.1 Reference Data (every environment)

**Superseded 2026-12-19 by MIG-11 (live prices below).** Drop-off includes liquid detergent, fabcon, dry and fold. Self-service "wash + dry" = wash ₱80 + dry ₱80.

| Service (per load) | includes_soap | price_centavos_per_load |
|---|---|---|
| Drop-off: standard wash | 1 | 22000 |
| Drop-off: superwash | 1 | 23500 |
| Self-service: wash | 0 | 8000 |
| Self-service: wash + dry | 0 | 16000 |
| Self-service: superwash | 0 | 9500 |
| Self-service: superwash + dry | 0 | 17500 |
| Self-service: dry | 0 | 8000 |

| Add-on (per qty) | price_centavos |
|---|---|
| Liquid detergent | 1500 |
| Fabcon | 1500 |
| Zonrox | 1500 |
| Dryer extension (self-service) | 2500 (MIG-13; was 3500); inactive since MIG-17 |
| Dryer extension (drop-off) | 2500; inactive since MIG-17 |
| Dryer extension | 2500 (MIG-17; both service types, no stock) |
| Wash extension | 2500 (MIG-17; no stock) |

Original example services (MIG-8/MIG-9, now inactive):

| # | Name | includes_soap | rate_centavos_per_kg | sort_order |
|---|---|---|---|---|
| 1 | Wash, dry, fold + soap | 1 | 12000 | 1 |
| 2 | Wash, dry + soap | 1 | 11000 | 2 |
| 3 | Wash + soap | 1 | 9000 | 3 |
| 4 | Dry only | 0 | 7000 | 4 |
| 5 | Wash, dry, fold (no soap) | 0 | 11000 | 5 |
| 6 | Wash, dry (no soap) | 0 | 10000 | 6 |
| 7 | Wash only (no soap) | 0 | 8000 | 7 |
| 8 | Self-service: wash, dry + soap | 1 | 9000 | 8 |
| 9 | Self-service: wash, dry (no soap) | 0 | 8000 | 9 |
| 10 | Self-service: wash + soap | 1 | 6000 | 10 |
| 11 | Self-service: wash only (no soap) | 0 | 5000 | 11 |
| 12 | Self-service: dry only | 0 | 4000 | 12 |

Settings: `shop.name` = "My Laundry Shop", `app.theme_default` = "dark".

Soap defaults (`npm run seed`, `scripts/seed-consumables.sql`, repeatable, keeps owner edits): items Liquid detergent, Fabcon, Zonrox (unit L, low at 2 L, start 0). `service_consumables`: both drop-off services × (liquid detergent, fabcon) at 100 milli per load. `addon_consumables`: Liquid detergent, Fabcon, Zonrox add-ons → same-name item at 100 milli per qty. Migrations alone seed no items, so tests start with empty inventory.

### 10.2 Development Data

Seed script creates 60 orders across the previous 3 weeks with mixed services, weights, statuses, partial payments, and 10 movements; all fake names. Reset with `npm run seed:dev -- --reset`.

### 10.3 Test Data

Fixtures in `tests/fixtures.ts`: owner, one staff with default permissions, one staff without analytics, 7 services, 3 items, orders around 2026-12-14. Deterministic ids and timestamps.

### 10.4 Rules

- Never seed real customer data.
- Seeds are repeatable: `INSERT ... ON CONFLICT DO NOTHING` keyed by natural keys.
- Owner account is created by `scripts/create-owner.ts` from environment variables; default credentials admin / 12345678 come from `.env.example`; no password literal in source code.
- Temporary staff passwords are random 16-character strings shown once.

---

## 11. Critical Queries and Performance

| ID | Query purpose | Endpoint / feature | Tables | Frequency | Target | Supporting index |
|---|---|---|---|---|---|---|
| Q-1 | Login by username | API-1 | users | Medium | < 10 ms | IDX-1 |
| Q-2 | Session lookup | every request | sessions | High | < 5 ms | PK + IDX-2 |
| Q-3 | Orders list with filters | API-17 | orders | High | < 50 ms | IDX-6, IDX-7, IDX-8 |
| Q-4 | Order detail with payments and adjustments | API-19 | orders, payments, order_adjustments | High | < 30 ms | PK, IDX-10, IDX-12 |
| Q-5 | Today's KPIs | API-24 | orders, payments | High | < 50 ms | IDX-6, IDX-11 |
| Q-6 | Sales series week/month/year | API-25 | orders | High | < 100 ms | IDX-6 |
| Q-7 | Cash collected series | API-25 (collected) | payments | Medium | < 100 ms | IDX-11 |
| Q-8 | Utang list | API-28 | orders | Medium | < 50 ms | IDX-9 |
| Q-9 | Sales by service | API-26 | orders | Medium | < 50 ms | IDX-6 |
| Q-10 | Payments by method | API-27 | payments | Medium | < 50 ms | IDX-11 |
| Q-11 | Low stock count | API-24 | inventory_items | High | < 10 ms | small table scan |
| Q-12 | Soap deduction per order | API-18 | service_consumables, inventory_items | High | < 20 ms | PK |

**Rules:** offset pagination (page/limit) because lists are small; no N+1 — order detail loads payments, adjustments, movements in three queries; no precomputed aggregates in v1 (SQLite handles 15k rows easily); single connection, short transactions.

Example series query:
```sql
SELECT date(created_at, '+8 hours') AS day,
       SUM(total_centavos) AS sales_centavos,
       COUNT(*) AS orders
FROM orders
WHERE created_at >= ? AND created_at < ?
GROUP BY day
ORDER BY day;
```

---

## 12. Data Lifecycle

| Data | Retention | Deletion method | Notes |
|---|---|---|---|
| Users | Indefinite | Deactivate | Owner cannot be deactivated |
| Sessions | 7 days | Purged on login and daily | — |
| Orders, payments, adjustments | Indefinite | Never | Void and delete keep the rows (A29) |
| Inventory movements, audit | Indefinite | Never | Append-only |
| Logs | 30 days | Daily rotation | Outside DB |
| Backups | 30 daily + 4 weekly | R2 lifecycle | — |

- **Audit trail:** `audit_log` written by services for status changes, owner edits, adjustments, rate changes, permission changes, stock restocks/adjustments. `inventory_movements` is the stock audit.
- **Personal data:** order name and optional phone; staff display name. Protected by local file permissions and HTTPS on tunnel. No export of customer data other than the owner's PDF exports.
- **Backups:** nightly 02:00 to R2; restore drill quarterly.
- **Encryption:** disk encryption (BitLocker) on the PC recommended; tunnel TLS in transit; no column encryption.

---

## 13. Traceability Matrix

| PRD / TRD ID | Tables | Endpoints | Notes |
|---|---|---|---|
| US-1, FR-1 | TBL-1, TBL-2 | API-1–3 | Sessions |
| US-2, FR-2 | TBL-1 | API-4–7 | Owner only |
| US-4, FR-3–FR-6 | TBL-3, TBL-5, TBL-6, TBL-9 | API-18 | Server price + deduction |
| US-5, FR-3 | TBL-6 | API-17 | Search and filters |
| US-6, FR-7 | TBL-6, TBL-10 | API-20 | Forward-only |
| US-7, FR-8, FR-9 | TBL-6, TBL-8, TBL-10 | API-23 | Payments |
| US-8, FR-10 | TBL-6, TBL-7, TBL-10 | API-22 | Adjustments |
| US-9, FR-11 | TBL-6, TBL-10 | API-21 | Owner edits |
| US-10 | TBL-6–TBL-9 | API-19 | Detail |
| US-11, FR-14 | TBL-4 | API-12–14 | Items |
| US-12, FR-6, FR-15 | TBL-5, TBL-9 | API-11, API-18 | Mapping and deduction |
| US-13, FR-14, FR-15 | TBL-4, TBL-9 | API-15, API-16 | Restock, adjust |
| US-14, FR-16 | TBL-4 | API-12, API-24 | Low stock |
| US-15, FR-13 | TBL-3, TBL-5 | API-8–11 | Services |
| US-16, FR-17, FR-18 | TBL-6, TBL-8, TBL-4 | API-24, API-25 | Dashboard |
| US-17, FR-19, FR-20 | TBL-6, TBL-8 | API-26–31 | Reports, CSV |
| US-18, FR-22 | all | all | Local SQLite |
| US-19, FR-23 | TBL-11 | script + API-32 | Backup status in settings |
| FR-12 | all | all | No deletes |
| FR-21 | TBL-1 | all | Permission middleware |

---

## 14. Changes to TRD

| TRD item | Change | Reason |
|---|---|---|
| TRD 3.3 API-18 | Added `client_request_id` column on orders and payments | Idempotent double-submit protection |
| TRD 2.4 | Added `session.id` stored as SHA-256 hash | Session token never stored in plain text |

---

## 15. Validation Checklist

- [x] Every table has a primary key, `created_at`, and `updated_at` (append-only and session tables carry their own time columns; `sessions` has no `updated_at` because only `last_seen_at` changes)
- [x] Every foreign key has an index and a defined delete behavior
- [x] Every PRD data requirement maps to a table or column
- [x] No floating-point money columns
- [x] Sensitive columns identified and protected
- [x] Every index names the query it supports
- [x] Every migration has a rollback
- [x] Schema builds from empty by running migrations in order
- [x] Seeds run twice without errors or duplicates
- [x] Access rules cover every table holding user data

---

# DOC 5: IMPLEMENTATION PLAN

## 1. Plan Overview

### 1.1 Build Strategy

- **Approach:** vertical slices; each phase leaves the project working and testable.
- **Order:** foundation, database, auth, core API, supporting API, frontend, hardening, testing, deployment.
- **Working rules:** one phase at a time; commit after every passing task; update `.env.example` and README when setup changes; if a doc is wrong, fix the doc first.

### 1.2 Phase Summary

| Phase | Name | Delivers | Covers | Gate |
|---|---|---|---|---|
| 1 | Foundation | Runnable skeleton, config, logs, health, lint, tests | TRD 2.5, 2.6 | App starts, health 200, lint and tests pass |
| 2 | Database | Schema, migrations, seeds | Doc 4 TBL, MIG, IDX | Fresh DB builds from migrations; seeds twice |
| 3 | Auth and access | Login, sessions, roles, permissions | US-1–3, API-1–7, SEC-1–4 | Auth tests pass; owner routes reject staff |
| 4 | Core feature API | Orders, payments, adjustments, deduction | US-4, US-6–US-10, API-17–23 | Order/payment/adjustment tests pass |
| 5 | Supporting features | Inventory, services, staff, reports, CSV, settings | US-11–US-17, US-19, API-8–16, API-24–33 | All P0 endpoints pass |
| 6 | Frontend integration | All screens and flows | Doc 3 SCR, FLOW, CMP | Every flow works at 360 and 1440 px |
| 7 | Security hardening | Controls verified | SEC-5–12 | No open high/critical findings |
| 8 | Testing and polish | Coverage, performance, accessibility | TEST-1–24, NFR | Quality gates pass |
| 9 | Deployment | PC service, tunnel, Access, backup, monitoring | DEP-1–5, 5.8 | Smoke tests pass; restore tested |

### 1.3 Assumptions and Open Questions

See G.2. Pre-launch inputs: A8 rates, A9 soap mapping.

---

## 2. How to Use the Prompts

1. Keep this file at the project root as `BLUEPRINT.md`.
2. Paste one phase prompt into the coding agent.
3. Review output, run validation, tick the checklist.
4. Pass the gate before the next phase.

For tasks not covered by a phase, use the master template in the original blueprint (ROLE, OBJECTIVE, CONTEXT, INPUT, OUTPUT, CONSTRAINTS, DO/DON'T, PROCESS, QUALITY CRITERIA, EXAMPLES, EDGE CASES, VALIDATION).

---

## 3. Phases

### PHASE 1: Foundation

**Goal:** runnable project skeleton with config, logging, health, lint, and tests.
**Covers:** TRD 2.5, 2.6, 5.2.

**Checklist**
- [x] Repo initialized with `.gitignore`, README, `.env.example`
- [x] Structure matches TRD 2.5 (server, web, shared, drizzle, scripts, tests, docs)
- [x] Dependencies installed only from TRD 2.4
- [x] ESLint, Prettier, TypeScript strict configured and passing
- [x] Config loader validates env with Zod and exits naming the missing variable
- [x] JSON logger writes to stdout and `C:\LaundryTrack\logs`
- [x] `GET /health` returns version and DB status
- [x] Vitest configured with one passing sample test
- [x] README has exact setup commands

**Prompt**

```
ROLE
You are a senior full-stack TypeScript engineer starting the LaundryTrack project.

OBJECTIVE
Create a runnable skeleton that matches the TRD structure, with validated config, JSON logging, a health endpoint, lint, and a passing test runner.

CONTEXT
The blueprint is BLUEPRINT.md in the project root. Nothing is built yet. This is Phase 1 of Doc 5.

INPUT
Read Doc 2 (TRD) Sections 2.4, 2.5, 2.6, 5.2 and Doc 1 (PRD) Section 1.5.

OUTPUT
- Folders and files per TRD 2.5
- src/server/config.ts, logger, health route, src/web placeholder page
- .env.example with every variable from TRD 4.3 and a comment
- package.json scripts: dev, build, start, lint, format, typecheck, test, db:migrate, seed, create-owner
- README with setup commands

CONSTRAINTS
- Use only the stack in TRD 2.4.
- No business features, no extra libraries.
- No secrets in the repo.

PROCESS
1. Restate the stack and structure in three lines.
2. Scaffold Vite React in src/web and Hono in src/server.
3. Add config, logger, health, lint, format, tests.
4. Run install, lint, typecheck, test, build, start.

EDGE CASES
- Missing required env var: exit with a message naming it.
- Port in use: clear error.

VALIDATION
Show npm run lint, typecheck, test, build passing; GET /health returns 200 { "success": true, "data": { "status": "ok", "db": "ok", "version": "..." }, "error": null }.
```

**Gate:** fresh clone runs with README steps only; lint, typecheck, tests pass; health returns 200.

---

### PHASE 2: Database

**Goal:** the full schema from Doc 4 built by migrations, with seeds and pragmas.
**Covers:** Doc 4 TBL-1–TBL-11, CON, IDX, MIG-1–MIG-8.

**Checklist**
- [x] Drizzle schema and SQL migrations for MIG-1 to MIG-8, each with up and down
- [x] All constraints, indexes, and FKs exactly as Doc 4
- [x] DB client sets WAL, synchronous=NORMAL, foreign_keys=ON, busy_timeout=5000
- [x] Seed script inserts 7 services and default settings, repeatable
- [x] `scripts/create-owner.ts` reads OWNER_USERNAME and OWNER_PASSWORD, refuses if an owner exists
- [x] Schema test checks tables, constraints, and indexes exist
- [x] Migration up, down, up tested on an empty file

**Prompt**

```
ROLE
You are a senior backend engineer and SQLite specialist implementing the LaundryTrack schema.

OBJECTIVE
Implement the complete schema as reversible migrations with seeds, indexes, and constraints, matching Doc 4 exactly.

CONTEXT
Phase 1 is done. This is Phase 2 of Doc 5. No tables exist yet.

INPUT
Read Doc 4 in full; TRD Sections 2.4, 5.6, 4.3.

OUTPUT
- drizzle/schema.ts and migrations 0001 to 0009 with up and down
- src/server/db/client.ts with pragmas
- scripts/seed.ts, scripts/create-owner.ts
- tests/schema.test.ts

CONSTRAINTS
- SQLite dialect only; integer centavos, grams, milli-units.
- Do not add tables, columns, or indexes not in Doc 4.
- Seeds repeatable; no hard-coded passwords.

PROCESS
1. Write schema and migrations in MIG order.
2. Run up, down, up on an empty database.
3. Run seeds twice; run create-owner once, then confirm second run refuses.
4. Write and run the schema test.

EDGE CASES
- Inserting an order with paid > total fails.
- Inserting a claimed order without claimed_at fails.
- Duplicate username in different case fails.
- Negative weight fails.

VALIDATION
Show migrate up/down/up, seeds twice, schema test, and the table/index list.
```

**Gate:** empty DB builds from migrations; down and up both work; schema test passes.

---

### PHASE 3: Authentication and Authorization

**Goal:** login, sessions, roles, permissions enforced on the server.
**Covers:** US-1–US-3, API-1–API-7, SEC-1–SEC-4, FLOW-1.

**Checklist**
- [x] Argon2id hashing and verification
- [x] Login, logout, me endpoints; session cookie httpOnly, SameSite=Lax, Secure per env
- [x] Session token random 32 bytes; only SHA-256 stored; 7-day expiry; rotate on login
- [x] Login rate limit 5/min/IP with lockout; no username enumeration
- [x] Permission middleware with ENUM-5 keys; owner implicit all
- [x] Owner-only user management endpoints with temporary password shown once
- [x] Last-owner protection
- [x] Tests for success, wrong password, lockout, deactivated user, forbidden role

**Prompt**

```
ROLE
You are a senior backend engineer specializing in authentication for LaundryTrack.

OBJECTIVE
Implement login, logout, session handling, role checks, permission checks, and staff account management exactly as specified.

CONTEXT
Phases 1 and 2 are done. This is Phase 3 of Doc 5. Implements US-1 to US-3, API-1 to API-7, SEC-1 to SEC-4.

INPUT
Read TRD Sections 3.2 to 3.4, 4.1; Doc 4 TBL-1 and TBL-2; Doc 3 FLOW-1 and SCR-1.

OUTPUT
- auth service, session middleware, permission middleware, users routes
- tests for all auth and permission cases (TEST-1 to TEST-4)

CONSTRAINTS
- Use argon2 and server-side sessions; no JWT.
- Never log or return password hashes, tokens, or plain passwords.
- Same 401 message for unknown user and wrong password.

PROCESS
1. Implement hashing, session create/verify/delete.
2. Implement API-1, API-2, API-3.
3. Implement API-4 to API-7 with owner checks.
4. Add rate limit and lockout.
5. Write and run tests.

EDGE CASES
- Username with different case or spaces.
- Disabled user with an existing session.
- Staff hitting an owner route.
- Deactivating the last owner.

VALIDATION
Run the auth test suite; call login, me, logout, users endpoints with valid, invalid, staff, and no-session requests; show results.
```

**Gate:** auth tests pass; protected and owner routes reject unauthorized requests.

---

### PHASE 4: Core Feature API

**Goal:** orders, inventory deduction, status, payments, adjustments working through the API.
**Covers:** US-4, US-6–US-10, API-17–API-23, FLOW-2 to FLOW-5.

**Checklist**
- [x] Pricing function with integer math and min 7 kg (shared, unit tested)
- [x] POST /orders in one transaction: snapshot, base, total, consumable movements, audit, idempotency
- [x] GET /orders with filters, search, pagination
- [x] GET /orders/:id with payments, adjustments, movements
- [x] PATCH status forward-only with audit
- [x] POST payments with overpayment guard, idempotency, paid update, audit
- [x] POST adjustments owner-only with below-paid guard, audit
- [x] PATCH order owner-only, blocked when paid > 0, audit
- [x] Integration tests TEST-5 to TEST-17

**Prompt**

```
ROLE
You are a senior backend engineer implementing the core order, payment, and adjustment API for LaundryTrack.

OBJECTIVE
Make the full counter flow work through the API: create order, deduct soap, view order, move status, record payments, owner adjustments, and owner edits.

CONTEXT
Phases 1 to 3 are done. This is Phase 4 of Doc 5. Implements US-4, US-6 to US-10, API-17 to API-23, FR-3 to FR-12.

INPUT
Read Doc 1 US-4, US-6 to US-10; TRD 3.2, 3.3; Doc 4 TBL-6 to TBL-10 and CON-4 to CON-12; Doc 3 FLOW-2 to FLOW-5.

OUTPUT
- src/server/services/orders.ts, payments.ts, adjustments.ts, pricing.ts
- routes for API-17 to API-23
- tests TEST-5 to TEST-17

CONSTRAINTS
- Server computes all money; ignore any price in the request body.
- Every multi-write operation is one SQLite transaction.
- Use parameterized Drizzle queries only.
- Do not add endpoints beyond the TRD.

PROCESS
1. Implement and unit test pricing (max(weight, 7000), round to centavo).
2. Implement order create with deduction and audit.
3. Implement list and detail.
4. Implement status, payments, adjustments, owner edit.
5. Write integration tests alongside each endpoint.

EDGE CASES
- Weight 0, 5 g, 500 kg; service inactive; no soap mapping.
- Duplicate clientRequestId.
- Payment exceeds balance; adjustment drops total below paid.
- Owner edit after payment; two requests changing status at once.

VALIDATION
Run the integration suite; show each endpoint with valid, invalid, forbidden, and duplicate input.
```

**Gate:** core flow works through the API; TEST-5 to TEST-17 pass.

---

### PHASE 5: Supporting Features

**Goal:** inventory, services, staff, reports, analytics, CSV, settings, backup script.
**Covers:** US-11–US-17, US-19, API-8–API-16, API-24–API-33, FLOW-6, FLOW-7.

**Checklist**
- [x] Inventory items CRUD, restock, adjust with movement rows and audit
- [x] Services CRUD and consumables replace in one transaction
- [x] Analytics summary and series (Week, Month 5 buckets, Year 12) with delta, Manila grouping
- [x] Reports sales by service, payments by method, utang, status counts
- [x] CSV exports with BOM and formula neutralization
- [x] Settings get/patch with validated keys
- [x] Backup script with SQLite backup API, integrity check, R2 upload, retention, status write to settings
- [x] Tests TEST-18 to TEST-23

**Prompt**

```
ROLE
You are a senior backend engineer completing the remaining LaundryTrack API and the backup job.

OBJECTIVE
Implement inventory, services, staff, analytics, reports, CSV, settings, and the nightly backup script so every P0 story has backend support.

CONTEXT
Phases 1 to 4 are done. This is Phase 5 of Doc 5. Implements US-11 to US-17, US-19, API-8 to API-16, API-24 to API-33.

INPUT
Read Doc 1 US-11 to US-17 and US-19; TRD 3.3, 5.6, 5.8; Doc 4 TBL-3 to TBL-5, TBL-9 to TBL-11; Doc 3 FLOW-6, FLOW-7.

OUTPUT
- Services, inventory, analytics, reports, settings routes and services
- scripts/backup.ts and npm run backup
- tests TEST-18 to TEST-23

CONSTRAINTS
- Group days with date(created_at, '+8 hours').
- Month buckets: W1 1–7, W2 8–14, W3 15–21, W4 22–28, W5 29–end.
- Backup must use the SQLite backup API, not a file copy.
- Backup failure never crashes the API.

PROCESS
1. Implement services and consumables.
2. Implement inventory and movements.
3. Implement analytics and reports; verify buckets with fixed fixtures.
4. Implement CSV and settings.
5. Implement backup with mocked R2 in tests.
6. Run full suite.

EDGE CASES
- Empty period; month with 28 days; year boundary; order at 23:59 Manila.
- CSV cell starting with =, +, -, @.
- R2 unreachable or credentials missing.
- Archived item still mapped to a service.

VALIDATION
Run all tests; call each new endpoint with valid, invalid, and unauthorized input; run backup against a temp DB and open the snapshot.
```

**Gate:** all P0 endpoints exist, pass tests, and match the endpoint summary.

---

### PHASE 6: Frontend Integration

**Goal:** every screen and flow built and wired to the API on desktop and mobile.
**Covers:** Doc 3 SCR-1–SCR-11, FLOW-1–FLOW-7, CMP-1–CMP-10, Part B.

**Checklist**
- [x] Tokens for dark and light themes; no flash of wrong theme
- [x] Shared components CMP-1 to CMP-10
- [x] Sidebar: desktop 240, tablet rail, mobile drawer
- [x] Login, Dashboard, Orders, New order drawer, Order detail, Inventory, Item form, Reports, Staff, Settings, 404
- [x] All states: loading, empty, error, success, forbidden, offline banner
- [x] API client with standard error handling and session expiry redirect
- [x] Chart with tooltip, delta, and table alternative
- [x] Widths 360, 390, 768, 1024, 1440 in dark and light
- [x] Accessibility checklist passes

**Prompt**

```
ROLE
You are a senior frontend engineer building the LaundryTrack UI from a written spec.

OBJECTIVE
Build all screens and flows from Doc 3, wired to the working API, responsive, dark by default with light mode.

CONTEXT
Backend phases are done. This is Phase 6 of Doc 5. Implements SCR-1 to SCR-11, FLOW-1 to FLOW-7, CMP-1 to CMP-10.

INPUT
Read Doc 3 in full; TRD 3.2 to 3.4 and 2.4; Doc 1 Section 4.

OUTPUT
- tokens.css, Tailwind theme, layout shell with sidebar
- shared components, all pages, API client, query keys
- Playwright tests for FLOW-1 to FLOW-7

CONSTRAINTS
- Use React, Vite, Tailwind, Recharts, TanStack Query only.
- Use tokens; no hard-coded colors.
- Use the exact copy from Doc 3 Part B Section 11.
- No screens outside the inventory.

PROCESS
1. Tokens, theme script, shell, sidebar.
2. Shared components.
3. Login, Orders, New order, Order detail (money path first).
4. Dashboard, Inventory, Reports, Staff, Settings, 404.
5. Verify each flow at 360 and 1440; run a11y checks.

EDGE CASES
- Session expires mid-task: keep drawer input, return after login.
- Remote offline: banner and disabled actions.
- Double submit; stale status 409; long names; many orders; empty data.

VALIDATION
Run E2E, lint, tests; show screenshots at 360 and 1440 in both themes; report a11y results.
```

**Gate:** every P0 flow works in the browser on mobile and desktop; accessibility checklist passes.

---

### PHASE 7: Security Hardening

**Goal:** verify and fix every planned control.
**Covers:** SEC-5–SEC-12, TRD 4.2–4.4.

**Checklist**
- [x] SQL injection: only Drizzle parameterized queries
- [x] CSP and security headers verified; no dangerouslySetInnerHTML
- [x] CSRF: Origin check on state-changing requests; SameSite cookie
- [x] Every route has session and permission checks; owner-only rules verified
- [x] No secrets logged; passwords and hashes absent from responses
- [x] Login rate limit and lockout verified
- [x] `npm audit` clean of high/critical
- [x] CORS locked to same origin
- [x] Secrets scan of repo and history
- [x] Findings table closed or explained

**Prompt**

```
ROLE
You are an application security engineer hardening LaundryTrack.

OBJECTIVE
Verify and fix SEC-1 to SEC-12 so no high or critical weakness remains.

CONTEXT
Features are complete. This is Phase 7 of Doc 5.

INPUT
Read TRD Section 4; Doc 4 Section 8; all source files.

OUTPUT
- Findings table with ID, location, issue, severity, status
- Minimal fixes and a test per fix
- Updated .env.example and README if config changed

CONSTRAINTS
- Minimal targeted fixes; never weaken a control to pass a test.
- Do not add security tools beyond the stack unless justified in one line.

PROCESS
1. Walk SEC-1 to SEC-12 and inspect code.
2. List findings by severity.
3. Fix high and critical first.
4. Add a test per fix.
5. Run audit and secrets scan.

EDGE CASES
- Staff calling owner endpoints directly with curl.
- Malformed JSON, oversized bodies, guessed IDs.
- Expired session cookie; tampered cookie.
- Username case tricks.

VALIDATION
Run security tests, npm audit, secrets scan; show the findings table with zero open high/critical.
```

**Gate:** zero open high/critical findings; security tests pass.

---

### PHASE 8: Testing and Polish

**Goal:** full test coverage, performance targets, clean release.
**Covers:** TEST-1–TEST-24, NFR-1–NFR-8, launch criteria.

**Checklist**
- [x] Every TEST-x implemented and passing
- [x] Every Critical and High FAIL-x has a passing test
- [x] Single test command runs unit, integration, E2E
- [x] Coverage target met on services (90%)
- [x] Dashboard and orders list under target at 15,000 seeded orders
- [x] Manual exploratory pass at all widths, both themes
- [x] Copy reviewed against the copy table
- [x] No console errors, dead code, TODOs
- [x] README accurate

**Prompt**

```
ROLE
You are a senior QA-minded engineer closing out LaundryTrack.

OBJECTIVE
Make tests match the plan, meet performance and coverage targets, and clean the codebase for release.

CONTEXT
Phases 1 to 7 are done. This is Phase 8 of Doc 5.

INPUT
Read TRD 4.5 to 4.8; Doc 1 acceptance criteria and Section 5; Doc 3 Part B Section 10; Doc 5 Section 6.

OUTPUT
- Missing tests for TEST-1 to TEST-24 and every Critical/High FAIL-x
- Performance results on 15,000 seeded orders
- Cleanup commits and updated README

CONSTRAINTS
- Tests deterministic and independent; no real R2 calls.
- Do not delete or loosen failing tests; fix the cause.
- Do not add features.

PROCESS
1. Map every P0 criterion to a test; list gaps.
2. Write missing tests.
3. Run suite, coverage, performance.
4. Clean up and re-run.

EDGE CASES
- Empty DB vs seeded DB; Manila boundary; month with 28 days; flaky timing.

VALIDATION
Run the single test command, coverage report, and performance script; show results against each target.
```

**Gate:** quality gates in TRD 4.8 pass; every Critical and High FAIL-x has a passing test.

---

### PHASE 9: Deployment

**Goal:** live on the store PC, reachable remotely, backed up, monitored.
**Covers:** TRD 5, DEP-1–DEP-5, launch criteria.

**Checklist**
- [x] Build and install on the store PC under `C:\LaundryTrack` — owner's laptop (staging), 2026-12-19, via `scripts/windows/deploy.ps1`; repeat on shop PC
- [ ] Windows service via NSSM; starts at boot; restarts on crash — `scripts/windows/install-service.ps1` ready; needs admin + `winget install NSSM.NSSM`
- [ ] `.env` configured with real secrets; COOKIE_SECURE=true on tunnel — laptop: SESSION_SECRET (CSPRNG) set, COOKIE_SECURE=false until tunnel; R2 keys pending
- [ ] Migrations run; owner created; services seeded; A8 rates replaced; A9 soap mapping filled — done: 0001–0011 applied, seed (7 services, 5 add-ons), A8 real prices; pending: owner (`npm run create-owner` with owner's own password), A9
- [ ] Cloudflare Tunnel service with ingress to localhost:3000 — runbook §3; pending owner Cloudflare login + domain. Host header check verified locally (public Host passes, rewritten Host → 403)
- [ ] Cloudflare Access policy allows only the owner email — runbook §4; pending
- [ ] Backup scheduled task at 02:00; one backup run; one restore drill passed — done: local snapshot run + restore drill (integrity ok, 11 migrations, 7 services); pending: task registration (admin), R2 upload
- [ ] Uptime monitor on tunnel URL and health — runbook §6; pending tunnel
- [ ] Smoke tests pass locally and remotely — local 4/4 PASS (`scripts/windows/smoke.ps1`); remote pending tunnel
- [ ] README and runbook complete; PC power settings keep it awake — `docs/runbook.md` + README done; power settings applied by install-service.ps1 (admin) — pending

**Prompt**

```
ROLE
You are a senior DevOps engineer deploying LaundryTrack to the shop PC.

OBJECTIVE
Install the production build as a Windows service, expose it through Cloudflare Tunnel with Access, schedule backups, add monitoring, and test restore.

CONTEXT
Phases 1 to 8 are done and tests pass. This is Phase 9 of Doc 5.

INPUT
Read TRD Section 5 in full; Doc 4 Sections 9, 10, 12; Doc 1 launch criteria.

OUTPUT
- Install and service scripts for NSSM
- Cloudflare Tunnel and Access setup steps
- Scheduled backup task and restore procedure
- Monitoring check and runbook
- Smoke test results

CONSTRAINTS
- No open inbound ports on the router; tunnel only.
- No secrets in the repo or logs.
- Back up before migrating.

PROCESS
1. Build zip; copy to C:\LaundryTrack; install NSSM service.
2. Configure env, migrate, create owner, run seeds, replace rates, add soap mapping.
3. Configure tunnel and Access; verify remote login.
4. Schedule backup; run it; restore into a temp folder and verify integrity and latest order.
5. Set uptime monitor; run smoke tests locally and remotely.

EDGE CASES
- PC reboot: service and tunnel start automatically.
- Internet down: local app still works.
- Tunnel down: remote blocked, local fine.
- Wrong owner password: recover via scripts/create-owner-reset or restore.

VALIDATION
Show local and remote smoke tests, backup object in R2, restore drill result, uptime check, and Access policy screenshot description.
```

**Gate:** production smoke tests pass; monitoring alerts verified; restore tested.

---

## 4. Progress Tracker

| Phase | Status | Started | Finished | Notes / blockers |
|---|---|---|---|---|
| 1 Foundation | Done | 2026-12-18 | 2026-12-18 | Node 24; React 19, Hono 5, Zod 4 (latest majors) |
| 2 Database | Done | 2026-12-18 | 2026-12-18 | Hand-written up/down SQL + own runner; dev sample orders (§10.2) deferred |
| 3 Auth and access | Done | 2026-12-18 | 2026-12-18 | In-memory login limiter; CF-Connecting-IP trusted only from loopback; writes 60/min limit + Origin check left for Phase 7 |
| 4 Core feature API | Done | 2026-12-18 | 2026-12-18 | Owner edit keeps original soap movements; inactive service = 404 SERVICE_NOT_FOUND |
| 5 Supporting features | Done | 2026-12-18 | 2026-12-18 | R2 via aws4fetch (TRD 2.4); 4 weekly copies left to R2 lifecycle rule (Phase 9); snapshot saved with journal_mode=DELETE; from/to default to today Manila |
| 6 Frontend integration | Done | 2026-12-18 | 2026-12-18 | Playwright 14/14 on temp DB (FLOW-1–7, 360–1440 px, dark/light); added AA tokens --accent-solid/--accent-text (spec dark accent 4.47:1); History built from detail data (no audit endpoint); no "Back up now" API, Backup tab shows status; Login shows cached shop name (settings owner-only); 200% zoom + screen reader not manually verified |
| 7 Security hardening | Done | 2026-12-18 | 2026-12-18 | Findings closed (tests/security.test.ts): Origin check (host compare, missing Origin allowed for curl), 60 writes/min/user in-memory, Hono secureHeaders + CSP with theme-script hash, 64 KB body limit (413), JSON-only bodies; no CORS headers; npm audit: 0 prod, 4 moderate dev-only (drizzle-kit esbuild); secrets scan clean. Phase 9: confirm tunnel keeps public Host header or Origin check rejects writes |
| 8 Testing and polish | Done | 2026-12-18 | 2026-12-18 | TEST-1–24 and all 13 Critical/High FAIL-x mapped to passing tests (added TEST-24 restore drill, mocked-fetch R2 client test, last_seen throttle test); `npm run test:all` = Vitest 153 + Playwright 14; services coverage 98.3% stmts / 90.5% branches / 100% funcs / 98.7% lines (`test:coverage`, 90% thresholds, added @vitest/coverage-v8); `npm run perf` 15,000 orders: dashboard summary p95 6.8 ms, year series 17 ms, orders list 3.2 ms, utang 35 ms (NFR-1 PASS); responsive E2E now fails on any console/page error; E2E temp DB leak fixed (Windows hard-kill skipped cleanup); copy table 15/15 matched; Vitest runner flake not reproducible (cold cache, path-case) — mitigation in README |
| 9 Deployment | In progress | 2026-12-19 | | Pushed to GitHub (origin main). Pricing changed to per load + add-ons (MIG-10/11, A8 resolved, A6 superseded): Vitest 162, Playwright 14. Laptop staging at C:\LaundryTrack: deploy script, migrate 0001–0011, seed, local smoke 4/4, local backup snapshot + restore drill OK; Chromium keeps Secure cookie on http://localhost (COOKIE_SECURE=true usable locally). Pending owner/admin: NSSM service + 02:00 task + power (install-service.ps1), create-owner, Cloudflare Tunnel/Access/domain, R2 keys + first upload, uptime monitor, shop-PC move. 2026-12-23: laptop install updated to 0001–0017 on PORT=3010 (YaniMed uses 3000/3001 there; tunnel ingress must use the same port), smoke 4/4, local backup integrity ok; Vitest 178, Playwright 17 |

---

## 5. Risks and Contingencies

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Docs contradict each other | Medium | High | Stop, fix the docs, then continue |
| AI tool drifts from the spec | Medium | Medium | Small phases, validate each, commit often |
| Scope creep | High | Medium | Anything not in the PRD goes to a "later" list |
| Migration error on real data | Low | High | Backup first, rehearse on a copy, tested rollback |
| PC failure or theft | Medium | High | Nightly R2 backup, BitLocker, restore drill |
| Example seed rates left live | Medium | High | Launch checklist requires owner confirmation |
| Soap mapping left empty | High | Medium | Settings shows a warning; launch checklist item |

---

## 6. Failure and Loophole Review

### 6.1 Areas to Check

| Area | Findings |
|---|---|
| Input and logic | FAIL-9, FAIL-19, FAIL-20 |
| Loopholes | FAIL-1, FAIL-4, FAIL-5, FAIL-6 |
| Access and abuse | FAIL-6, FAIL-11 |
| Timing and data | FAIL-2, FAIL-3, FAIL-10, FAIL-14, FAIL-15 |
| User mistakes | FAIL-2, FAIL-3, FAIL-17, FAIL-18 |
| Outside failures | FAIL-13, FAIL-16, FAIL-21 |

### 6.2 Failure Register

| ID | Related IDs | What goes wrong | How it happens | Severity | Prevention | Test |
|---|---|---|---|---|---|---|
| FAIL-1 | US-4, API-18 | Client pays a tampered price | Request body includes a price or rate | Critical | Server ignores money fields and computes from service rate snapshot; API-18 schema rejects unknown keys | TEST-7 |
| FAIL-2 | US-4, API-18 | Duplicate order | Double click or retry after timeout | High | Disable button; unique client_request_id; duplicate returns the existing order | TEST-8 |
| FAIL-3 | US-7, API-23 | Duplicate payment | Double click on Add payment | High | Disable button; unique client_request_id on payments | TEST-14 |
| FAIL-4 | US-8, API-22 | Adjustment makes total below paid | Owner enters a large negative adjustment | Critical | Service checks new total ≥ paid; DB CHECK paid ≤ total; transaction | TEST-16 |
| FAIL-5 | US-9, API-21 | Owner edit rewrites a paid order | PATCH /orders/:id after payments | High | 409 ORDER_PAID when paid > 0; audit row for allowed edits | TEST-17 |
| FAIL-6 | US-2, FR-21 | Staff performs owner action | Direct API call with staff session | High | Permission middleware on every route; service-level owner check | TEST-4 |
| FAIL-7 | US-16, A3 | Sales land on the wrong day | UTC stored, grouped without offset | High | Group with `date(created_at, '+8 hours')`; fixtures at 23:59 Manila | TEST-21 |
| FAIL-8 | US-7, API-23 | Overpayment inflates paid | Amount larger than balance | High | Service rejects with balance; DB CHECK paid ≤ total | TEST-13 |
| FAIL-9 | US-4, FR-4 | 7 kg minimum bypassed | Weight under 7 kg or tampered charged weight | High | Server computes charged = max(weight_g, 7000); DB CHECK ≥ 7000 | TEST-6 |
| FAIL-10 | US-4, FR-6 | Order saved without soap deduction | Crash or error between order insert and stock update | High | Single SQLite transaction for order, movements, stock updates | TEST-9 |
| FAIL-11 | US-1, SEC-2 | Session token leaks from DB or logs | Token stored plain or logged | High | Store SHA-256 only; httpOnly cookie; Secure on tunnel; never log cookies | TEST-1 |
| FAIL-12 | US-17, API-30 | CSV formula injection | — | — | Closed: exports are PDF since A31 | TEST-22 |
| FAIL-13 | US-19, FR-23 | Backup fails silently | R2 credentials expire or disk error | High | Backup writes status to settings; failure visible in Settings; uptime alert after 36 h | TEST-23 |
| FAIL-14 | TR-1 | Database locked during writes | Two processes or long transaction | Medium | One server process; busy_timeout 5000; short transactions; WAL | TEST-9 |
| FAIL-15 | US-6, API-20 | Stale status overwrite | Two staff change status simultaneously | Medium | Forward-only transition check; 409 on invalid transition | TEST-11 |
| FAIL-16 | A4 | Remote unusable when PC is off | Power outage or PC shut down | Low | Accepted tradeoff; documented; PC stays on; UPS | Manual |
| FAIL-17 | A15 | Two customers with the same name confused | Same name, one claims wrong order | Medium | Show order number and weight on detail; search by #; status shown | Manual |
| FAIL-18 | US-11 | Item archived while used by service | Owner archives mapped item | Medium | Mapped rows remain; deduction still works; archived shown in mapping | TEST-10 |
| FAIL-19 | US-15 | Rate saved as 0 or negative | Owner mistypes | High | Form validation and DB CHECK rate > 0 | TEST-5 |
| FAIL-20 | US-4 | Name or weight blank or huge | Counter mistake | Medium | Zod validation, CHECK lengths and range, inline errors | TEST-5 |
| FAIL-21 | US-18 | Remote client offline fakes success | Phone loses signal mid-save | Medium | Request fails visibly; offline banner; disabled actions; no local cache writes | Manual |

### 6.3 Severity

| Level | Meaning |
|---|---|
| Critical | Money or data is lost, or private data is exposed |
| High | A P0 flow is blocked, or a business rule can be bypassed |
| Medium | Something fails, but the user has a workaround |
| Low | Cosmetic or minor annoyance |

### 6.4 Summary

Critical: FAIL-1, FAIL-4 (2). High: FAIL-2, FAIL-3, FAIL-5, FAIL-6, FAIL-7, FAIL-8, FAIL-9, FAIL-10, FAIL-11, FAIL-13, FAIL-19 (11). All Critical and High items have a prevention and a test. No Critical or High item is without a test.

---

## 7. Adding a Feature After v1

Use the original blueprint Section 7 process: describe, impact check (stop), update docs, failure review, build on a branch, gate (stop before release).

### 7.1 Feature Log

| ID | Feature | New or changed IDs | Status | Released |
|---|---|---|---|---|
| — | No post-v1 features yet | — | — | — |

---

# APPENDIX

## Revision History

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-18 | Initial draft from brainstorm |
| 1.0 | 2026-12-18 | Full docs 1–5; tunnel architecture chosen; offline SQLite; no Postgres in v1 |
| 1.1 | 2026-12-19 | A&A LaundryTrack theme (Doc 3 Part B §2–3); 1:10 per-load and per-add-on soap deduction (A9, TBL-5b, MIG-12) |
| 1.2 | 2026-12-19 | Self-service dryer extension ₱25 (MIG-13) |

## ID Index

| Prefix | Meaning | Defined in |
|---|---|---|
| US | User story | Doc 1 |
| FR / NFR | Functional / non-functional requirement | Doc 1 |
| OBJ / M | Objective / success metric | Doc 1 |
| TR / ADR | Technical goal / architecture decision | Doc 2 |
| API | API endpoint | Doc 2 |
| SEC | Security control | Doc 2 |
| TEST | Test case | Doc 2 |
| DEP | Deployment and monitoring item | Doc 2 |
| FLOW / SCR / CMP | User flow / screen / component | Doc 3 |
| TBL / CON / IDX / ENUM / POL / MIG / Q | Table / constraint / index / enum / access policy / migration / critical query | Doc 4 |
| FAIL / FEAT | Possible failure or loophole / feature added after v1 | Doc 5 |
| A | Assumption, constraint, or open question | Global Header G.2 |

## Pre-Launch Inputs Needed From Owner

1. ~~Final rates per kg for the 7 services (A8).~~ Done 2026-12-19: per-load prices + add-ons (MIG-11).
2. Starting stock for Liquid detergent, Fabcon, Zonrox (items and 2 L thresholds seeded; restock in Inventory) (A9, US-11).
3. ~~Soap quantity per service per load (A9, US-12).~~ Done 2026-12-19: 1:10 (0.1 unit per load / per add-on), editable in Settings.
4. Shop name and optional address and phone for Settings.
5. Owner login: default admin / 12345678 for `create-owner` (change optional).
6. Cloudflare domain for the tunnel hostname and the owner email for Access.

## Links

- Blueprint template: `C:\Users\chris\Downloads\BLUEPRINT.md`
- Planned project root: `C:\Projects\laundry-sales-inventory-system`
- Repository, Cloudflare dashboard, R2 bucket: to be created in Phases 1 and 9.

