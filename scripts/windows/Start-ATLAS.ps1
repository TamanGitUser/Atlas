$ErrorActionPreference = "Stop"

$AtlasRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$NodePath = Join-Path $AtlasRoot "runtime\node.exe"
$ServerDir = Join-Path $AtlasRoot "server"
$CollectorDir = Join-Path $AtlasRoot "collector"
$ServerStorage = Join-Path $ServerDir "storage"
$LogsDir = Join-Path $AtlasRoot "runtime-logs"
$ServerEnv = Join-Path $ServerDir ".env"
$ServerEnvExample = Join-Path $ServerDir ".env.example"
$CollectorEnv = Join-Path $CollectorDir ".env"
$CollectorEnvExample = Join-Path $CollectorDir ".env.example"

function New-RandomSecret([int]$Length = 48) {
  $bytes = New-Object byte[] $Length
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  return [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
}

function Set-EnvLine([string]$Content, [string]$Name, [string]$Value) {
  $escaped = [Regex]::Escape($Name)
  $line = $Name + '="' + $Value + '"'
  if ($Content -match "(?m)^$escaped=.*$") {
    return [Regex]::Replace($Content, "(?m)^$escaped=.*$", [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $line }, 1)
  }
  return $Content + [Environment]::NewLine + $line + [Environment]::NewLine
}

Write-Host ""
Write-Host "ATLAS - LAN browser access" -ForegroundColor Cyan
Write-Host "Preparing the local ATLAS services..." -ForegroundColor Gray

if (-not (Test-Path $NodePath)) { throw "The bundled Node.js runtime is missing: $NodePath" }
if (-not (Test-Path (Join-Path $ServerDir "index.js"))) { throw "ATLAS server files are missing." }
if (-not (Test-Path (Join-Path $CollectorDir "index.js"))) { throw "ATLAS document collector files are missing." }

New-Item -ItemType Directory -Force -Path $ServerStorage, (Join-Path $CollectorDir "storage"), $LogsDir | Out-Null

# Initialize a fresh environment once. Existing configuration is never replaced.
if (-not (Test-Path $ServerEnv)) {
  if (-not (Test-Path $ServerEnvExample)) { throw "The server environment template is missing." }
  Copy-Item $ServerEnvExample $ServerEnv
  $envText = Get-Content -Raw -Path $ServerEnv
  $envText = Set-EnvLine $envText "JWT_SECRET" (New-RandomSecret 48)
  $envText = Set-EnvLine $envText "SIG_KEY" (New-RandomSecret 48)
  $envText = Set-EnvLine $envText "SIG_SALT" (New-RandomSecret 48)
  [System.IO.File]::WriteAllText($ServerEnv, $envText, [System.Text.UTF8Encoding]::new($false))
  Write-Host "Created a fresh, private ATLAS configuration." -ForegroundColor Green
}
if (-not (Test-Path $CollectorEnv) -and (Test-Path $CollectorEnvExample)) {
  Copy-Item $CollectorEnvExample $CollectorEnv
}

# Bind the web app to the LAN, but keep the document-processing service loopback-only.
$env:NODE_ENV = "production"
$env:SERVER_HOST = "0.0.0.0"
$env:SERVER_PORT = "3001"
$env:COLLECTOR_HOST = "127.0.0.1"
$env:COLLECTOR_PORT = "8888"
$env:STORAGE_DIR = $ServerStorage
$env:PUPPETEER_CACHE_DIR = Join-Path $AtlasRoot "puppeteer-cache"
$env:PATH = "$(Join-Path $AtlasRoot 'runtime');$env:PATH"

# Add a private-profile firewall rule restricted to the local subnet.
# Windows may ask once for administrator approval. Public networks are never enabled.
$ruleName = "ATLAS LAN TCP 3001"
$ruleCheck = & netsh.exe advfirewall firewall show rule "name=$ruleName" 2>&1
if ($LASTEXITCODE -ne 0) {
  $firewallArgs = @(
    "advfirewall", "firewall", "add", "rule",
    'name="ATLAS LAN TCP 3001"', "dir=in", "action=allow", "protocol=TCP",
    "localport=3001", "profile=private", "remoteip=localsubnet"
  )
  try {
    $firewallProcess = Start-Process -FilePath (Join-Path $env:SystemRoot "System32\netsh.exe") -ArgumentList $firewallArgs -Verb RunAs -Wait -PassThru
    if ($firewallProcess.ExitCode -ne 0) {
      Write-Warning "Windows Firewall did not add the LAN rule. ATLAS still starts locally; phone access may be blocked."
    }
  } catch {
    Write-Warning "Firewall permission was not granted. ATLAS still starts locally; phone access may be blocked."
  }
}

# Avoid starting a second copy on top of another process already using the ATLAS port.
$portOwner = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($portOwner) {
  throw "Port 3001 is already in use. Close the existing ATLAS instance, then run Start-ATLAS.bat again."
}

# Apply database migrations before starting the API. This is safe to repeat on an existing database.
$PrismaCli = Join-Path $ServerDir "node_modules\prisma\build\index.js"
if (-not (Test-Path $PrismaCli)) { throw "The bundled Prisma CLI is missing." }
Push-Location $ServerDir
try {
  & $NodePath $PrismaCli migrate deploy --schema (Join-Path $ServerDir "prisma\schema.prisma")
  if ($LASTEXITCODE -ne 0) { throw "ATLAS database migration failed. See the console output above." }
} finally {
  Pop-Location
}

# Start the internal collector first.
$collectorOut = Join-Path $LogsDir "collector.out.log"
$collectorErr = Join-Path $LogsDir "collector.error.log"
$collectorProc = Start-Process -FilePath $NodePath -ArgumentList @("index.js") -WorkingDirectory $CollectorDir -RedirectStandardOutput $collectorOut -RedirectStandardError $collectorErr -WindowStyle Hidden -PassThru
Set-Content -Path (Join-Path $LogsDir "collector.pid") -Value $collectorProc.Id -Encoding ASCII

Start-Sleep -Seconds 2

# Start the ATLAS web/API server.
$serverOut = Join-Path $LogsDir "server.out.log"
$serverErr = Join-Path $LogsDir "server.error.log"
$serverProc = Start-Process -FilePath $NodePath -ArgumentList @("index.js") -WorkingDirectory $ServerDir -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr -WindowStyle Hidden -PassThru
Set-Content -Path (Join-Path $LogsDir "server.pid") -Value $serverProc.Id -Encoding ASCII

# Wait for the service before opening the local UI.
$ready = $false
for ($i = 0; $i -lt 45; $i++) {
  Start-Sleep -Seconds 1
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:3001/api/ping" -UseBasicParsing -TimeoutSec 2
    if ($response.StatusCode -eq 200) { $ready = $true; break }
  } catch {}
}
if (-not $ready) {
  Write-Warning "ATLAS did not report ready within 45 seconds. Check $serverErr and $serverOut."
  Write-Host "The startup attempt has been made; keep this window open to review the log paths."
  return
}

Write-Host ""
Write-Host "ATLAS is running." -ForegroundColor Green
Write-Host "On this PC: http://127.0.0.1:3001" -ForegroundColor Cyan
Write-Host "On your phone, open Chrome while connected to the same Wi-Fi:" -ForegroundColor Cyan
$addresses = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object {
    $_.AddressState -eq "Preferred" -and
    $_.IPAddress -notmatch "^(127\.|169\.254\.)"
  } |
  Select-Object -ExpandProperty IPAddress -Unique
foreach ($address in $addresses) {
  Write-Host ("  http://" + $address + ":3001") -ForegroundColor Yellow
}
Write-Host ""
Write-Host "Use the same ATLAS sign-in as on this PC. Keep the Wi-Fi network set to Private."
Write-Host "The firewall rule only allows the Private profile and local subnet."
Write-Host "Logs: $LogsDir"
Write-Host "Run Stop-ATLAS.bat to stop both services."
Start-Process "http://127.0.0.1:3001"
