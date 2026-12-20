param([switch]$SkipBuild)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$logDir = Join-Path $root "logs\local-live"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# Winget may have installed FFmpeg since the current shell was opened.
$env:Path = "$env:Path;$([Environment]::GetEnvironmentVariable('Path', 'User'))"
foreach ($tool in @("node", "ffmpeg", "ffprobe")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "$tool is required for the live pipeline."
  }
}

foreach ($path in @("backend\.env", ".env", "workers\video-worker\.env", "frontend\.env.local", "ai\.venv\Scripts\python.exe")) {
  if (-not (Test-Path -LiteralPath (Join-Path $root $path))) {
    throw "Missing local configuration or dependency: $path"
  }
}

if (-not $SkipBuild) {
  npm --prefix (Join-Path $root "backend") run build
  if ($LASTEXITCODE -ne 0) { throw "Backend build failed." }
  npm --prefix (Join-Path $root "workers\video-worker") run build
  if ($LASTEXITCODE -ne 0) { throw "Video worker build failed." }
}

function Start-ServiceProcess([string]$name, [string]$exe, [string[]]$arguments, [string]$workingDir) {
  $process = Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $workingDir `
    -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDir "$name.log") `
    -RedirectStandardError (Join-Path $logDir "$name.error.log") -PassThru
  Write-Host "$name PID $($process.Id)"
  return $process
}

function Wait-ForHealth([string]$url, [System.Diagnostics.Process]$process) {
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if ($process.HasExited) { throw "Service exited before it was ready. See $logDir." }
    try {
      return Invoke-RestMethod -Uri $url -TimeoutSec 2
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  throw "Service did not become ready: $url. See $logDir."
}

foreach ($port in @(3000, 4000, 8000)) {
  $client = [System.Net.Sockets.TcpClient]::new()
  try { $client.Connect("127.0.0.1", $port) } catch {} finally { $occupied = $client.Connected; $client.Dispose() }
  if ($occupied) { throw "Port $port is already in use. Stop the existing service before starting another stack." }
}

$node = (Get-Command node).Source
$python = Join-Path $root "ai\.venv\Scripts\python.exe"
$processes = @()
try {
  $backend = Start-ServiceProcess "backend" $node @("dist/server.js") (Join-Path $root "backend")
  $processes += $backend
  $health = Wait-ForHealth "http://127.0.0.1:4000/api/health" $backend
  if ($health.data.modes.aws -ne "live" -or $health.data.modes.auth -ne "cognito" -or $health.data.modes.aiService -ne "external-fastapi") {
    throw "Backend is not fully configured for live AWS, Cognito and AI."
  }

  $ai = Start-ServiceProcess "ai" $python @("-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", "8000") (Join-Path $root "ai")
  $processes += $ai
  $ready = Wait-ForHealth "http://127.0.0.1:8000/ready" $ai
  if (-not $ready.ready) { throw "AI service is not ready." }

  $worker = Start-ServiceProcess "worker" $node @("dist/index.js") (Join-Path $root "workers\video-worker")
  $processes += $worker
  $frontend = Start-ServiceProcess "frontend" $node @("node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3000") (Join-Path $root "frontend")
  $processes += $frontend
  # The first Next.js request compiles the landing page.
  for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if ($frontend.HasExited -or $worker.HasExited) { throw "Frontend or video worker exited. See $logDir." }
    try {
      $response = Invoke-WebRequest -Uri "http://127.0.0.1:3000" -TimeoutSec 5
      if ($response.StatusCode -eq 200) { break }
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  if ($attempt -ge 30) { throw "Frontend did not become ready. See $logDir." }

  $processes | Select-Object Id, ProcessName | ConvertTo-Json | Set-Content (Join-Path $logDir "processes.json")
  Write-Host "DrishtiAI live local app: http://localhost:3000"
  Write-Host "Logs: $logDir"
} catch {
  $processes | Where-Object { -not $_.HasExited } | Stop-Process -ErrorAction SilentlyContinue
  throw
}
