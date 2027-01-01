$ErrorActionPreference = "Continue"
$AtlasRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$LogsDir = Join-Path $AtlasRoot "runtime-logs"

foreach ($service in @("server", "collector")) {
  $pidFile = Join-Path $LogsDir "$service.pid"
  if (-not (Test-Path $pidFile)) { continue }
  $targetPid = 0
  [void][int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$targetPid)
  if ($targetPid -gt 0) {
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($proc) {
      Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue
      Write-Host "Stopped ATLAS $service (PID $targetPid)." -ForegroundColor Green
    }
  }
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}
Write-Host "ATLAS has been stopped."
