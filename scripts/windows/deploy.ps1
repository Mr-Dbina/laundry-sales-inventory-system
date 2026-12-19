# Release checklist (TRD 5.3): backup DB -> stop service -> copy -> install/build -> migrate -> seed -> start.
# Run from the repo: pwsh scripts/windows/deploy.ps1   (no admin needed unless the service exists)
param(
  [string]$Target = 'C:\LaundryTrack',
  [string]$Service = 'LaundryTrack'
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$app = Join-Path $Target 'app'
$data = Join-Path $Target 'data'
$db = Join-Path $data 'laundry.db'
New-Item -ItemType Directory -Force $app, $data, (Join-Path $Target 'logs'), (Join-Path $data 'backups') | Out-Null

$svc = Get-Service $Service -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq 'Running') {
  Write-Host "Stopping service $Service"
  Stop-Service $Service # needs an elevated shell
}

# Back up before migrating (TRD 5.6). Service is stopped, so copying the file and its WAL is consistent.
if (Test-Path $db) {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  foreach ($ext in '', '-wal', '-shm') {
    if (Test-Path "$db$ext") { Copy-Item "$db$ext" (Join-Path $data "backups\pre-deploy-$stamp.db$ext") }
  }
  Write-Host "Pre-deploy backup: data\backups\pre-deploy-$stamp.db"
}

# Copy source. .env, data, logs, node_modules stay untouched in the target.
robocopy $repo $app /MIR /NFL /NDL /NJH /NJS /NP `
  /XD node_modules dist data logs coverage test-results playwright-report .git .playwright-mcp .claude `
  /XF .env *.db *.db-wal *.db-shm | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }

if (-not (Test-Path (Join-Path $app '.env'))) {
  throw "Missing $app\.env. Copy .env.example to it and fill real values (see docs/runbook.md), then rerun."
}

Push-Location $app
try {
  # Full install: migrate/seed/backup scripts run through tsx (a dev dependency).
  npm ci --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm ci failed' }
  npm run build;               if ($LASTEXITCODE) { throw 'build failed' }
  npm run db:migrate;          if ($LASTEXITCODE) { throw 'migrate failed: restore the pre-deploy backup' }
  npm run seed;                if ($LASTEXITCODE) { throw 'seed failed' }
} finally { Pop-Location }

if ($svc) {
  Start-Service $Service
  Write-Host "Service $Service started"
} else {
  Write-Host "No $Service service yet: run scripts/windows/install-service.ps1 as Administrator."
}
