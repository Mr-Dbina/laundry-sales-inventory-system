# LaundryTrack deployment runbook

Two ways to run it. Use one at a time: two live databases drift apart.

- **Online (Railway):** section 0. Phone and PC work anywhere with internet, even while the shop PC is off.
- **On the shop PC (Windows):** sections 1 to 8. Works at the shop without internet; the phone needs the PC on.

## 0. Online on Railway

### First deploy (empty database)

1. Change the owner password in the PC app (Settings → Account), and any weak staff password. The login page
   will be public and the default password is in this repo.
2. Railway: New project → Deploy from GitHub repo. It builds the `Dockerfile`. Region Singapore, one replica.
3. Attach a volume with mount path `/data`. Health check path: `/api/v1/health`.
4. Variables:

| Key              | Value                                                           |
| ---------------- | --------------------------------------------------------------- |
| `NODE_ENV`       | `production`                                                    |
| `DATABASE_PATH`  | `/data/test.db` for now                                         |
| `LOG_DIR`        | `/data/logs`                                                    |
| `SESSION_SECRET` | New 64 hex chars, generated as in section 1; not the PC's value |
| `COOKIE_SECURE`  | `true`                                                          |
| `TRUST_PROXY`    | `true`                                                          |
| `SHOP_TZ`        | `Asia/Manila`                                                   |

5. Generate a public domain (Settings → Networking) and open it.

### Checks before real data

Create a throwaway owner with `railway ssh`, then
`OWNER_USERNAME=test OWNER_PASSWORD=<random> npm run create-owner`.

- Sign in and save a setting. `403 FORBIDDEN_ORIGIN` means the proxy does not keep `Host`: stop and fix that first.
- Send 6 wrong logins, each with a different forged `X-Real-IP` header. The 6th must return 429. If it returns 401,
  the header can be forged: set `TRUST_PROXY=false` and fix that first.
- Redeploy. The saved setting must still be there.

### Move the data

1. Stop the PC app so nobody adds an order during the move.
2. Take a snapshot (never copy a live `.db` file directly):

```powershell
cd C:\LaundryTrack\app
$env:SRC = 'C:\LaundryTrack\data\laundry.db'; $env:OUT = 'C:\LaundryTrack\data\to-railway.db'
node -e "const D=require('better-sqlite3');const d=new D(process.env.SRC,{fileMustExist:true});d.backup(process.env.OUT).then(()=>{d.close();const o=new D(process.env.OUT);o.pragma('journal_mode=DELETE');console.log(o.pragma('integrity_check',{simple:true}),o.prepare('select count(*) orders, max(id) latest from orders').get());o.close()})"
```

3. Upload under a **new** file name: `railway volume files upload C:\LaundryTrack\data\to-railway.db /laundry.db`
   (the path is inside the volume, so the app sees `/data/laundry.db`).
4. Set `DATABASE_PATH=/data/laundry.db` and redeploy. Never overwrite the file the running app has open.
5. Compare order count, latest order and stock with the PC. Then use only the online address. Keep the PC app stopped.

### Backups and restore

The server backs itself up to the R2 bucket `laundrytrack-backups` once a day after 02:00 Manila, and retries hourly if
it fails. Settings → Backup shows the result. Variables: `BACKUP_DAILY=true`, `BACKUP_R2_ENDPOINT`, `BACKUP_R2_BUCKET`, and
the key pair from section 5 step 2 (`BACKUP_R2_KEY_ID`, `BACKUP_R2_SECRET`), limited to that bucket.
Use one bucket per live database: a second copy would overwrite the same daily files.

To restore, download the newest `daily/` file, check it (restore drill, section 5), upload it to the volume under a new
name and point `DATABASE_PATH` at it.

### Install on the phone

- Android: open the address in Chrome → menu → Install app (or Add to Home screen).
- iPhone: open it in Safari → Share → Add to Home Screen.

---

# On the shop PC (Windows)

Target layout (laptop now, shop PC later; same steps):

```
C:\LaundryTrack\app      code + node_modules + dist + .env   (replaced on each deploy, .env kept)
C:\LaundryTrack\data     laundry.db + backups\               (never overwritten)
C:\LaundryTrack\logs     app logs, service logs, backup-task.log
```

Inbound router ports stay closed. Remote access goes only through Cloudflare Tunnel.

## 1. First install

Prerequisites: Node 24 LTS, Git, PowerShell 7.

```powershell
# a) Get the code (or use an existing checkout)
git clone https://github.com/Mr-Dbina/laundry-sales-inventory-system.git C:\Projects\laundry-sales-inventory-system
cd C:\Projects\laundry-sales-inventory-system

# b) Production .env (first time only). Fill real values; never commit or share this file.
New-Item -ItemType Directory -Force C:\LaundryTrack\app | Out-Null
Copy-Item .env.example C:\LaundryTrack\app\.env
notepad C:\LaundryTrack\app\.env
```

`.env` values for production:

| Key                                 | Value                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `NODE_ENV`                          | `production`                                                                             |
| `DATABASE_PATH`                     | `C:\LaundryTrack\data\laundry.db`                                                        |
| `LOG_DIR`                           | `C:\LaundryTrack\logs`                                                                   |
| `SESSION_SECRET`                    | 64 hex chars: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `COOKIE_SECURE`                     | `true` once the tunnel is live (see note below); `false` is fine before that             |
| `BACKUP_R2_*`                       | R2 endpoint, bucket, access key id, secret (section 5)                                   |
| `OWNER_USERNAME` / `OWNER_PASSWORD` | Only for `create-owner`; pick a strong password, then clear `OWNER_PASSWORD`             |

**COOKIE_SECURE note.** Verified 2026-12-19: Chromium (Chrome, Edge) keeps a `Secure` session cookie on
`http://localhost:3000`, so `COOKIE_SECURE=true` works both on the PC and through the tunnel (HTTPS).
It does **not** work over a plain-HTTP LAN address such as `http://192.168.1.20:3000`. If a phone on the shop
Wi-Fi uses the LAN address, keep `false` or have it use the tunnel URL instead.

```powershell
# c) Build, migrate (backup first), seed
pwsh scripts/windows/deploy.ps1

# d) Create the owner once (reads OWNER_USERNAME / OWNER_PASSWORD from .env)
cd C:\LaundryTrack\app
npm run create-owner
# then remove the password from .env:
(Get-Content .env) -replace '^OWNER_PASSWORD=.*','OWNER_PASSWORD=' | Set-Content .env
```

### Desktop launcher (no service)

Use this or the service in section 2, not both: closing the launcher window stops whatever LaundryTrack server is on port 3010.

```powershell
pwsh scripts/windows/install-launcher.ps1   # from the repo; no admin needed
```

The **LaundryTrack** desktop shortcut starts the server hidden, waits for the health check and opens the app in its own Edge
window. Closing the window stops the server. Startup errors: `C:\LaundryTrack\logs\launcher.log`.
Close the window before running `deploy.ps1`.

This is the PC's own database. It does not sync with Railway (section 0).

## 2. Windows service, nightly backup, power (Administrator)

```powershell
winget install NSSM.NSSM          # once; open a new elevated shell afterwards
pwsh -File C:\LaundryTrack\app\scripts\windows\install-service.ps1
```

This sets up:

- Service `LaundryTrack` (NSSM): starts at boot, restarts 5 s after a crash, logs to `C:\LaundryTrack\logs\service.*.log`.
- Task `LaundryTrack Backup`: daily 02:00 local time, runs as SYSTEM, wakes the PC. The PC timezone must be UTC+8.
  "Singapore Standard Time" is the same as Manila.
- Power: never sleep or hibernate on AC; closing the lid does nothing. Keep the laptop plugged in.

Service commands:

```powershell
Get-Service LaundryTrack
Restart-Service LaundryTrack      # elevated
Stop-Service LaundryTrack         # elevated
nssm edit LaundryTrack            # GUI for service settings
```

Then check: `pwsh scripts/windows/smoke.ps1`

## 3. Cloudflare Tunnel (remote access, no open ports)

Needs a domain on Cloudflare. Run as Administrator:

```powershell
winget install Cloudflare.cloudflared
cloudflared tunnel login                         # browser: pick the domain
cloudflared tunnel create laundrytrack           # prints the tunnel UUID + credentials file path
cloudflared tunnel route dns laundrytrack laundry.<your-domain>
```

Create `C:\Users\<you>\.cloudflared\config.yml`:

```yaml
tunnel: laundrytrack
credentials-file: C:\Users\<you>\.cloudflared\<TUNNEL-UUID>.json
ingress:
  - hostname: laundry.<your-domain>
    service: http://localhost:3000
  - service: http_status:404
```

**Do not set `originRequest.httpHostHeader`.** cloudflared forwards the public `Host` header
(`laundry.<your-domain>`) by default. The app's origin check compares the browser's `Origin` host with `Host`. A
rewrite to `localhost:3000` makes every remote save fail with `403 FORBIDDEN_ORIGIN`. Verified locally on
2026-12-19: `Host: laundry.example.com` + matching `Origin` passes; `Host: localhost:3000` + that `Origin` returns 403.

Run it as a service (starts at boot):

```powershell
cloudflared service install
# The Windows service runs as SYSTEM: copy config.yml and the credentials JSON to
# C:\Windows\System32\config\systemprofile\.cloudflared\ and update credentials-file to that path.
Restart-Service cloudflared
cloudflared tunnel info laundrytrack
```

Set `COOKIE_SECURE=true` in `.env`, `Restart-Service LaundryTrack`, then test remotely:
`pwsh scripts/windows/smoke.ps1 -Base https://laundry.<your-domain>` (after Access login, see below; or
run it from the PC with a service token).

## 4. Cloudflare Access (only the owner gets in remotely)

Cloudflare Zero Trust dashboard:

1. Access → Applications → Add → Self-hosted. Domain `laundry.<your-domain>`. Session 24 h.
2. Policy "Owner only": Action Allow, Include → Emails → the owner's email. No other rules.
3. Login method: One-time PIN (email code), or Google.
4. Check from a phone on mobile data: the Access email-code page appears first, then the LaundryTrack login.
   Another email must be refused.

Staff at the shop use `http://localhost:3000` on the PC and never pass through Access.

## 5. Backups to R2

1. Cloudflare dashboard → R2 → Create bucket `laundrytrack-backups`.
2. R2 → Manage API tokens → Create token, permission "Object Read & Write", limited to that bucket.
3. Put these in `.env`: `BACKUP_R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`, `BACKUP_R2_BUCKET`,
   `BACKUP_R2_KEY_ID`, `BACKUP_R2_SECRET`.
4. Optional, for the 4 weekly copies (TRD 5.6): add a bucket lifecycle rule, or copy one snapshot a week to a `weekly/` prefix.
5. Test now: `cd C:\LaundryTrack\app; npm run backup`. Exit code 0 means the upload worked. Settings → Backup shows the
   last success and size. Without R2 values the snapshot is still written to `C:\LaundryTrack\data\backups` and the run exits 1.
6. Test the task: `Start-ScheduledTask 'LaundryTrack Backup'`, then read `C:\LaundryTrack\logs\backup-task.log`.

### Restore drill (quarterly; also after the first R2 upload)

```powershell
# 1. Download the newest object from R2 (dashboard → bucket → download) to C:\Temp\restore\laundry.db
# 2. Check it without touching the live DB:
$env:DRILL_DB = 'C:\Temp\restore\laundry.db'
cd C:\LaundryTrack\app
node -e "const D=require('better-sqlite3');const db=new D(process.env.DRILL_DB,{readonly:true});console.log(db.pragma('integrity_check',{simple:true}));console.log(db.prepare('select id,customer_name,created_at from orders order by id desc limit 1').get())"
# Expect "ok" and the latest order you remember.
```

Real restore (only when the live DB is lost or broken):

```powershell
Stop-Service LaundryTrack
Rename-Item C:\LaundryTrack\data\laundry.db laundry.db.broken
Remove-Item C:\LaundryTrack\data\laundry.db-wal, C:\LaundryTrack\data\laundry.db-shm -ErrorAction SilentlyContinue
Copy-Item C:\Temp\restore\laundry.db C:\LaundryTrack\data\laundry.db
Start-Service LaundryTrack
pwsh C:\LaundryTrack\app\scripts\windows\smoke.ps1
```

## 6. Uptime monitor (DEP-1)

Free monitor (UptimeRobot, Better Stack, or Cloudflare Health Checks):

- URL `https://laundry.<your-domain>/api/v1/health`, every 5 min, alert after 2 failures, notify the owner's email.
- Access blocks anonymous checks. Add a second Access policy for that path: Action **Service Auth** with a service
  token, and send the token headers (`CF-Access-Client-Id`, `CF-Access-Client-Secret`) from the monitor.
  If the monitor can't send headers, use Access → Bypass for `/api/v1/health` only. That path returns
  only `{status, db, version}`.
- Check it: stop the service for 15 minutes and confirm the alert email arrives.

## 7. Upgrades

```powershell
cd C:\Projects\laundry-sales-inventory-system
git pull
npm ci; npm run test:all            # must pass
pwsh scripts/windows/deploy.ps1     # elevated if the service exists: stops it, backs up, migrates, starts it
pwsh scripts/windows/smoke.ps1
```

Rollback: `Stop-Service LaundryTrack`, copy `C:\LaundryTrack\data\backups\pre-deploy-<stamp>.db` (and its `-wal`, if any)
back to `laundry.db`, check out the previous git tag and run deploy again.

## 8. Moving to the shop PC

**First transfer (new shop, no orders yet).** The laptop copy already has the `admin` account and shop name:

1. On the shop PC install Node 24 LTS, PowerShell 7 and NSSM (`winget install NSSM.NSSM`).
2. With the app stopped on the laptop, copy the whole `C:\LaundryTrack` folder to `C:\LaundryTrack` on the shop PC.
3. Section 2 there, as Administrator: run `install-service.ps1` (auto-start, nightly backup).
4. Open `http://localhost:3010` (the `PORT` in `.env`), sign in as `admin` with the default password in `.env.example`,
   then change it at once in **Settings → Account**. The default is public: do this before anyone else uses the app
   and before any remote access.
5. Add the soap items and starting stock in Inventory, then set Settings → Soap mapping.

**Moving a shop that already has orders.** Repeat sections 1–2 on the shop PC. Stop the laptop service, copy `C:\LaundryTrack\data\laundry.db` across (or restore
from R2), then move the tunnel. Running `cloudflared service install` on the new PC with the same credentials JSON
reuses the `laundrytrack` tunnel. Uninstall it from the laptop: `cloudflared service uninstall`.

## Troubleshooting

See TRD 5.9 in BLUEPRINT.md. Quick checks: `Get-Service LaundryTrack, cloudflared`, `C:\LaundryTrack\logs\service.err.log`,
`pwsh scripts/windows/smoke.ps1`.
