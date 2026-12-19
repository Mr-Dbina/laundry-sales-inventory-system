# Smoke test (TRD 5.3). Local: pwsh scripts/windows/smoke.ps1
# Remote:  pwsh scripts/windows/smoke.ps1 -Base https://laundry.example.com
param([string]$Base = 'http://localhost:3000')
$ErrorActionPreference = 'Stop'
$fail = 0
function Check($name, [scriptblock]$test) {
  try { if (& $test) { Write-Host "PASS $name" } else { Write-Host "FAIL $name"; $script:fail++ } }
  catch { Write-Host "FAIL $name ($($_.Exception.Message))"; $script:fail++ }
}
$uri = [Uri]$Base
Check 'GET /api/v1/health -> ok' {
  (Invoke-RestMethod "$Base/api/v1/health").data.status -eq 'ok'
}
Check 'login page loads' {
  (Invoke-WebRequest "$Base/login").Content -match '<div id="root">'
}
# originCheck: browser writes send Origin = public URL; the Host the app sees must match.
Check 'same-origin write passes origin check (not 403)' {
  $r = Invoke-WebRequest "$Base/api/v1/auth/logout" -Method Post -SkipHttpErrorCheck `
    -ContentType 'application/json' -Headers @{ Origin = "$($uri.Scheme)://$($uri.Authority)" } `
    -Body '{}'
  $r.StatusCode -ne 403
}
Check 'foreign-origin write is blocked (403)' {
  $r = Invoke-WebRequest "$Base/api/v1/auth/logout" -Method Post -SkipHttpErrorCheck `
    -ContentType 'application/json' -Headers @{ Origin = 'https://evil.example' } `
    -Body '{}'
  $r.StatusCode -eq 403
}
if ($fail) { Write-Host "$fail check(s) failed"; exit 1 } else { Write-Host 'All smoke checks passed' }
