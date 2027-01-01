param(
  [Parameter(Mandatory = $true)][string]$InstallDir,
  [Parameter(Mandatory = $true)][string]$UvPath
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$FastApiCommit = "1f1f67f5e61cae42f90a90651779d773defe88ac"
$FastApiZip = "https://github.com/remsky/Kokoro-FastAPI/archive/$FastApiCommit.zip"
$UvZip = "https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip"
$ExpectedModelHash = "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4"
$ExpectedConfigHash = "5abb01e2403b072bf03d04fde160443e209d7a0dad49a423be15196b9b43c17f"

$VoicePacks = @(
  @{ Name = "am_puck"; Commit = "f0f6f4d4f58a8407a05bae4974d8491c3a2a2637"; Sha256 = "dd1d8973f4ce4b7d8ae407c77a435f485dabc052081b80ea75c4f30b84f36223" },
  @{ Name = "af_heart"; Commit = "b963f751c12a31c236a4fc21059fe0e53761981f"; Sha256 = "0ab5709b8ffab19bfd849cd11d98f75b60af7733253ad0d67b12382a102cb4ff" },
  @{ Name = "bf_emma"; Commit = "f48a184bdc2f5f7c73c5f4c8f9e28a3b0fd0ff0a"; Sha256 = "d0a423deabf4a52b4f49318c51742c54e21bb89bbbe9a12141e7758ddb5da701" },
  @{ Name = "am_onyx"; Commit = "4d9ba51463e6c4cb290807f95d6368d03de0c536"; Sha256 = "e8452be16cd0f6da7b4579eaf7b1e4506e92524882053d86d72b96b9a7fed584" }
)

function Write-Step([string]$Message) {
  Write-Output "[Kokoro] $Message"
}

function Invoke-Checked([string]$Executable, [string[]]$Arguments, [string]$FailureMessage) {
  & $Executable @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$FailureMessage (exit code $LASTEXITCODE)"
  }
}

function Download-VerifiedVoice($Voice, [string]$Destination) {
  $Target = Join-Path $Destination ($Voice.Name + ".pt")
  if (Test-Path $Target) {
    $ExistingHash = (Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($ExistingHash -eq $Voice.Sha256) {
      Write-Step "Verified existing voice pack $($Voice.Name)."
      return
    }
    Remove-Item -LiteralPath $Target -Force
  }

  $Temporary = $Target + ".download"
  $Url = "https://huggingface.co/hexgrad/Kokoro-82M/resolve/$($Voice.Commit)/voices/$($Voice.Name).pt"
  Write-Step "Downloading voice pack $($Voice.Name)..."
  Invoke-WebRequest -Uri $Url -OutFile $Temporary -UseBasicParsing
  $DownloadedHash = (Get-FileHash -LiteralPath $Temporary -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($DownloadedHash -ne $Voice.Sha256) {
    Remove-Item -LiteralPath $Temporary -Force -ErrorAction SilentlyContinue
    throw "SHA-256 verification failed for $($Voice.Name).pt. The file was not installed."
  }
  Move-Item -LiteralPath $Temporary -Destination $Target -Force
  Write-Step "Verified and installed $($Voice.Name)."
}

try {
  if ([string]::IsNullOrWhiteSpace($InstallDir) -or [string]::IsNullOrWhiteSpace($UvPath)) {
    throw "InstallDir and UvPath are required."
  }

  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  New-Item -ItemType Directory -Path (Split-Path -Parent $UvPath) -Force | Out-Null
  $TempRoot = Join-Path $env:TEMP ("atlas-kokoro-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null

  try {
    if (-not (Test-Path $UvPath)) {
      Write-Step "Downloading the official Astral uv Windows runtime..."
      $UvArchive = Join-Path $TempRoot "uv.zip"
      $UvExtract = Join-Path $TempRoot "uv"
      Invoke-WebRequest -Uri $UvZip -OutFile $UvArchive -UseBasicParsing
      Expand-Archive -LiteralPath $UvArchive -DestinationPath $UvExtract -Force
      $UvExecutable = Get-ChildItem -LiteralPath $UvExtract -Filter "uv.exe" -Recurse -File | Select-Object -First 1
      if (-not $UvExecutable) { throw "The uv Windows executable was not found in the downloaded archive." }
      Copy-Item -LiteralPath $UvExecutable.FullName -Destination $UvPath -Force
    }

    $UvVersion = & $UvPath --version
    if ($LASTEXITCODE -ne 0) { throw "The downloaded uv executable could not be started." }
    Write-Step "Using $UvVersion."

    Write-Step "Downloading the pinned Kokoro-FastAPI source release..."
    $SourceArchive = Join-Path $TempRoot "kokoro-fastapi.zip"
    $SourceExtract = Join-Path $TempRoot "source"
    Invoke-WebRequest -Uri $FastApiZip -OutFile $SourceArchive -UseBasicParsing
    Expand-Archive -LiteralPath $SourceArchive -DestinationPath $SourceExtract -Force
    $SourceRoot = Get-ChildItem -LiteralPath $SourceExtract -Directory | Select-Object -First 1
    if (-not $SourceRoot) { throw "The Kokoro-FastAPI source archive was empty." }

    Write-Step "Preparing the local Kokoro FastAPI environment (CPU mode for broad GPU compatibility)..."
    Copy-Item -Path (Join-Path $SourceRoot.FullName "*") -Destination $InstallDir -Recurse -Force
    Push-Location $InstallDir
    try {
      Invoke-Checked $UvPath @("python", "install", "3.12") "Could not install Python 3.12 through uv."
      Invoke-Checked $UvPath @("sync", "--extra", "cpu", "--python", "3.12") "Could not install Kokoro FastAPI dependencies."
      
      $env:PYTHONUTF8 = "1"
      $env:PROJECT_ROOT = $InstallDir
      $env:USE_GPU = "false"
      $env:MODEL_DIR = "src/models"
      $env:VOICES_DIR = "src/voices/v1_0"
      $env:DEFAULT_VOICE = "am_puck"
      $env:HOST = "127.0.0.1"
      $env:PORT = "8880"
      $env:PYTHONPATH = "$InstallDir;$InstallDir\api"
      $env:HF_HUB_DISABLE_TELEMETRY = "1"
      $env:WEB_PLAYER_PATH = "web"

      $EspeakLibrary = Join-Path $env:ProgramFiles "eSpeak NG\libespeak-ng.dll"
      if (Test-Path $EspeakLibrary) {
        $env:PHONEMIZER_ESPEAK_LIBRARY = $EspeakLibrary
      }

      $ModelDirectory = Join-Path $InstallDir "api\src\models\v1_0"
      New-Item -ItemType Directory -Path $ModelDirectory -Force | Out-Null
      $ModelFile = Join-Path $ModelDirectory "kokoro-v1_0.pth"
      $ModelConfig = Join-Path $ModelDirectory "config.json"
      if ((Test-Path $ModelFile) -and (Get-FileHash -LiteralPath $ModelFile -Algorithm SHA256).Hash.ToLowerInvariant() -ne $ExpectedModelHash) {
        Remove-Item -LiteralPath $ModelFile -Force
        Write-Step "Removed a Kokoro model file that failed hash verification; it will be downloaded again."
      }
      if ((Test-Path $ModelConfig) -and (Get-FileHash -LiteralPath $ModelConfig -Algorithm SHA256).Hash.ToLowerInvariant() -ne $ExpectedConfigHash) {
        Remove-Item -LiteralPath $ModelConfig -Force
        Write-Step "Removed a Kokoro config file that failed hash verification; it will be downloaded again."
      }

      Write-Step "Downloading the pinned Kokoro base model with the upstream SHA-256-checked downloader..."
      $DownloadModelCommand = "from runpy import run_path; run_path('docker/scripts/download_model.py')['download_model']('api/src/models/v1_0')"
      Invoke-Checked $UvPath @("run", "--no-sync", "python", "-c", $DownloadModelCommand) "The Kokoro base model download or its integrity check failed."

      $VoiceDirectory = Join-Path $InstallDir "api\src\voices\v1_0"
      New-Item -ItemType Directory -Path $VoiceDirectory -Force | Out-Null
      foreach ($Voice in $VoicePacks) {
        Download-VerifiedVoice $Voice $VoiceDirectory
      }
    }
    finally {
      Pop-Location
    }

    $VoiceDirectory = Join-Path $InstallDir "api\src\voices\v1_0"
    if (-not (Test-Path $ModelFile) -or -not (Test-Path $ModelConfig)) {
      throw "Kokoro base model files are missing after installation."
    }
    $ActualModelHash = (Get-FileHash -LiteralPath $ModelFile -Algorithm SHA256).Hash.ToLowerInvariant()
    $ActualConfigHash = (Get-FileHash -LiteralPath $ModelConfig -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($ActualModelHash -ne $ExpectedModelHash -or $ActualConfigHash -ne $ExpectedConfigHash) {
      throw "The local Kokoro base model or config failed its SHA-256 check. Remove the mismatched file and retry."
    }
    Write-Step "Verified the installed Kokoro model weights and config."
    foreach ($Voice in $VoicePacks) {
      $VoiceFile = Join-Path $VoiceDirectory ($Voice.Name + ".pt")
      if (-not (Test-Path $VoiceFile)) { throw "Required voice pack is missing: $($Voice.Name)." }
    }

    Set-Content -LiteralPath (Join-Path $InstallDir ".atlas-kokoro-ready") -Value @(
      "fastapi_commit=$FastApiCommit",
      "default_voice=am_puck",
      "execution=cpu",
      "installed_at=$([DateTime]::UtcNow.ToString('o'))"
    ) -Encoding UTF8

    Write-Step "Kokoro and all four verified voice packs are installed."
    Write-Output "ATLAS_KOKORO_INSTALL_SUCCESS"
  }
  finally {
    Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
catch {
  Write-Error $_
  exit 1
}
