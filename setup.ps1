$ErrorActionPreference = "Stop"

# Always run from the project root directory (handles paths with spaces safely)
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $ProjectRoot

Write-Host ""
Write-Host "===============================================" -ForegroundColor Yellow
Write-Host "  Cutline - Local Windows Setup" -ForegroundColor Yellow
Write-Host "===============================================" -ForegroundColor Yellow
Write-Host "Project directory: $ProjectRoot"
Write-Host ""

# 1. Verify Node.js & npm
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $nodeCmd -or -not $npmCmd) {
    Write-Host "[ERROR] Node.js (v20 LTS or newer) is required but was not found on PATH." -ForegroundColor Red
    Write-Host "Install Node.js on Windows by running:" -ForegroundColor White
    Write-Host "  winget install OpenJS.NodeJS.LTS" -ForegroundColor Cyan
    Write-Host "Then close this window, open a new terminal, and run setup.bat again."
    exit 1
}

$nodeVersionRaw = (& node -v).Trim()
$nodeMajor = [int]($nodeVersionRaw.TrimStart('v').Split('.')[0])
Write-Host "[OK] Found Node.js $nodeVersionRaw" -ForegroundColor Green
if ($nodeMajor -lt 20) {
    Write-Host "[WARN] Node.js 20 LTS or newer is recommended (found $nodeVersionRaw)." -ForegroundColor Yellow
}

# 2. Create .env from .env.example if missing (configured for private localhost Windows use)
$envPath = Join-Path $ProjectRoot ".env"
$envExamplePath = Join-Path $ProjectRoot ".env.example"
if (-not (Test-Path -LiteralPath $envPath)) {
    if (Test-Path -LiteralPath $envExamplePath) {
        $content = Get-Content -LiteralPath $envExamplePath -Raw
        $content = $content -replace 'HOST="0\.0\.0\.0"', 'HOST="127.0.0.1"'
        Set-Content -LiteralPath $envPath -Value $content -Encoding UTF8
        Write-Host "[OK] Created .env from .env.example (HOST set to 127.0.0.1 for local use)." -ForegroundColor Green
    } else {
        Write-Host "[WARN] .env.example not found; please create .env manually." -ForegroundColor Yellow
    }
} else {
    Write-Host "[OK] Existing .env preserved." -ForegroundColor Green
}

# 3. Install Node dependencies
Write-Host ""
Write-Host "Installing npm dependencies (this may take 1-2 minutes on first run)..." -ForegroundColor Cyan
& npm install
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] npm install failed. Check your internet connection and Node.js installation." -ForegroundColor Red
    exit 1
}
Write-Host "[OK] Dependencies installed." -ForegroundColor Green

# 4. Run Cutline environment doctor (auto-detects FFmpeg, FFprobe, yt-dlp across PATH, WinGet, Scoop, Choco, Python)
Write-Host ""
Write-Host "Checking local FFmpeg, FFprobe, yt-dlp, storage, and Gemini configuration..." -ForegroundColor Cyan
& npm run doctor
$doctorExit = $LASTEXITCODE

# 5. Offer helpful Windows install commands if FFmpeg or yt-dlp are missing
$wingetCmd = Get-Command winget -ErrorAction SilentlyContinue
if ($doctorExit -ne 0) {
    Write-Host ""
    Write-Host "[ACTION NEEDED] One or more required local tools are missing." -ForegroundColor Yellow
    if ($wingetCmd) {
        Write-Host "You can install missing Windows tools with:" -ForegroundColor White
        Write-Host "  winget install Gyan.FFmpeg" -ForegroundColor Cyan
        Write-Host "  winget install yt-dlp.yt-dlp" -ForegroundColor Cyan
    } else {
        Write-Host "Install FFmpeg (https://www.gyan.dev/ffmpeg/builds/) and yt-dlp (https://github.com/yt-dlp/yt-dlp/releases), or set FFMPEG_PATH / FFPROBE_PATH / YTDLP_PATH in .env."
    }
}

Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. Open .env in Notepad and add your GEMINI_API_KEY for AI highlight discovery."
Write-Host "     (Optional) Set STORAGE_DIR to any local folder where you want videos & clips stored."
Write-Host "  2. Double-click start.bat to launch Cutline at http://localhost:3000"
Write-Host ""
