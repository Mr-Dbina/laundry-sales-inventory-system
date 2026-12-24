# Copies the launcher to C:\LaundryTrack and puts a LaundryTrack shortcut on the desktop. No admin needed.
# Run from the repo: pwsh scripts/windows/install-launcher.ps1
param([string]$Target = 'C:\LaundryTrack')
$ErrorActionPreference = 'Stop'
Copy-Item "$PSScriptRoot\launcher.ps1" "$Target\launcher.ps1"

# A .ico file is a 22-byte header followed by the PNG itself.
$png = [IO.File]::ReadAllBytes("$PSScriptRoot\..\..\src\web\public\icon-192.png")
$header = [byte[]](0, 0, 1, 0, 1, 0, 192, 192, 0, 0, 1, 0, 32, 0) + [BitConverter]::GetBytes([int]$png.Length) + [BitConverter]::GetBytes([int]22)
[IO.File]::WriteAllBytes("$Target\laundrytrack.ico", [byte[]]($header + $png))

$link = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\LaundryTrack.lnk")
$link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$link.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Target\launcher.ps1`""
$link.WorkingDirectory = $Target
$link.IconLocation = "$Target\laundrytrack.ico,0"
$link.WindowStyle = 7 # minimized, so the console does not flash
$link.Save()
Write-Host "Installed $Target\launcher.ps1 and the desktop shortcut"
