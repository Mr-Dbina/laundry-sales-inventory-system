# One-time setup. Run in an ELEVATED PowerShell (Run as Administrator):
#   pwsh -File C:\LaundryTrack\app\scripts\windows\install-service.ps1
# Installs: NSSM service (boot start, restart on crash), 02:00 nightly backup task, stay-awake on AC.
param(
  [string]$Target = 'C:\LaundryTrack',
  [string]$Service = 'LaundryTrack'
)
$ErrorActionPreference = 'Stop'
$app = Join-Path $Target 'app'
$logs = Join-Path $Target 'logs'
$node = (Get-Command node).Source
$nssm = (Get-Command nssm -ErrorAction SilentlyContinue).Source
if (-not $nssm) { throw 'nssm not found. Install: winget install NSSM.NSSM  (then open a new shell)' }
if (-not (Test-Path "$app\dist\server\index.js")) { throw "Build missing. Run scripts/windows/deploy.ps1 first." }

if (-not (Get-Service $Service -ErrorAction SilentlyContinue)) {
  & $nssm install $Service $node '--env-file-if-exists=.env' 'dist/server/index.js'
}
& $nssm set $Service AppDirectory $app
& $nssm set $Service DisplayName 'LaundryTrack'
& $nssm set $Service Start SERVICE_AUTO_START
& $nssm set $Service AppExit Default Restart
& $nssm set $Service AppRestartDelay 5000
& $nssm set $Service AppStdout "$logs\service.out.log"
& $nssm set $Service AppStderr "$logs\service.err.log"
& $nssm set $Service AppRotateFiles 1
& $nssm set $Service AppRotateBytes 10485760
Restart-Service $Service -ErrorAction SilentlyContinue
Start-Service $Service

# Nightly backup at 02:00 local time (PC timezone must be UTC+8 / Manila).
$npm = (Get-Command npm.cmd).Source
$action = New-ScheduledTaskAction -Execute 'cmd.exe' `
  -Argument "/c `"$npm`" run backup >> `"$logs\backup-task.log`" 2>&1" -WorkingDirectory $app
$trigger = New-ScheduledTaskTrigger -Daily -At 2:00am
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName 'LaundryTrack Backup' -Action $action -Trigger $trigger `
  -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null

# Stay awake on AC power; closing the lid does nothing (laptop as server).
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT

Get-Service $Service | Format-Table Name, Status, StartType
Get-ScheduledTask 'LaundryTrack Backup' | Format-Table TaskName, State
