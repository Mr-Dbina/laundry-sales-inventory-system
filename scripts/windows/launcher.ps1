# Opens LaundryTrack in its own window and runs the server until that window is closed.
# Installed to C:\LaundryTrack by install-launcher.ps1.
$ErrorActionPreference = 'Stop'
$port = 3010 # same as PORT in app\.env
$url = "http://localhost:$port"
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
# Its own profile keeps this window separate from normal Edge, so closing it can be noticed.
$edgeArgs = "--app=$url --no-first-run --disable-background-mode --user-data-dir=`"$PSScriptRoot\window`""

function Get-Listener { Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction Ignore | Select-Object -First 1 }
function Test-Health {
  try { (Invoke-WebRequest "$url/api/v1/health" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 } catch { $false }
}
function Stop-Server {
  $listener = Get-Listener
  if (-not $listener) { return }
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
  # Never kill another program that happens to use the port. npm exits by itself once node is gone.
  if ($process.CommandLine -like '*dist/server/index.js*') { Stop-Process -Id $process.ProcessId -Force }
}

$mutex = [Threading.Mutex]::new($false, "Local\LaundryTrack-$port")
try { $first = $mutex.WaitOne(3000) } catch [Threading.AbandonedMutexException] { $first = $true }
if (-not $first) {
  # Already open: show another window. The first launcher still stops the server when all are closed.
  if (Test-Health) { Start-Process $edge $edgeArgs }
  exit
}

$npm = $null
try {
  if (-not (Get-Listener)) {
    $npm = Start-Process cmd "/c npm start > `"$PSScriptRoot\logs\launcher.log`" 2>&1" -WorkingDirectory "$PSScriptRoot\app" -WindowStyle Hidden -PassThru
  }
  $deadline = (Get-Date).AddMinutes(3) # a cold start can take most of a minute
  while (-not (Test-Health)) {
    if (($npm -and $npm.HasExited) -or (Get-Date) -gt $deadline) {
      throw "LaundryTrack did not start on port $port.`nSee $PSScriptRoot\logs\launcher.log"
    }
    Start-Sleep -Milliseconds 500
  }
  (Start-Process $edge $edgeArgs -PassThru).WaitForExit()
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [void][Windows.Forms.MessageBox]::Show("$_", 'LaundryTrack')
} finally {
  Stop-Server
  $mutex.ReleaseMutex()
}
