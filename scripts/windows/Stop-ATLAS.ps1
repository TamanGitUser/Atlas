$ErrorActionPreference = "Continue"
$AtlasRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogsDir = Join-Path $AtlasRoot "runtime-logs"

foreach ($service in @("server", "collector")) {
  $pidFile = Join-Path $LogsDir "$service.pid"
  if (-not (Test-Path $pidFile)) { continue }
  $processId = 0
  [void][int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$processId)
  if ($processId -gt 0) {
    $proc = Get-Process -Id $processId -ErrorAction SilentlyContinue
    if ($proc) {
      Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
      Write-Host "Stopped ATLAS $service (PID $processId)." -ForegroundColor Green
    }
  }
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}
Write-Host "ATLAS has been stopped."
