@echo off
setlocal EnableExtensions
cd /d "%~dp0"
set "CUTLINE_ROOT=%~dp0"

title Cutline - Personal AI Video Clipper (Local Windows)

echo ===============================================
echo   Cutline - Starting Local Windows Studio
echo ===============================================
echo Folder: %CUTLINE_ROOT%
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not on PATH.
  echo Install Node.js LTS on Windows: winget install OpenJS.NodeJS.LTS
  echo Then close this window and double-click start.bat again.
  pause
  exit /b 1
)

if not exist "%CUTLINE_ROOT%node_modules" (
  echo First-time launch detected - running setup.ps1 first...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%CUTLINE_ROOT%setup.ps1"
  if errorlevel 1 (
    echo [ERROR] Setup failed. Fix the issue above and try again.
    pause
    exit /b 1
  )
)

if not exist "%CUTLINE_ROOT%.env" (
  if exist "%CUTLINE_ROOT%.env.example" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$root = $env:CUTLINE_ROOT; $c = Get-Content -LiteralPath (Join-Path $root '.env.example') -Raw; $c = $c -replace 'HOST=\"0\.0\.0\.0\"', 'HOST=\"127.0.0.1\"'; Set-Content -LiteralPath (Join-Path $root '.env') -Value $c -Encoding UTF8"
    echo [OK] Created .env from .env.example ^(bound to 127.0.0.1^).
  )
)

rem Run local diagnostics (checks FFmpeg, FFprobe, yt-dlp, storage, Gemini key)
call npm run doctor
if errorlevel 1 (
  echo.
  echo [WARNING] FFmpeg/FFprobe or storage check reported an issue above.
  echo Install FFmpeg on Windows with: winget install Gyan.FFmpeg
  echo Press any key to attempt launching anyway, or Ctrl+C to cancel...
  pause >nul
)

rem Read PORT from .env if set, otherwise default to 3000
set "APP_PORT=3000"
if exist "%CUTLINE_ROOT%.env" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%CUTLINE_ROOT%.env") do (
    if /i "%%~A"=="PORT" set "APP_PORT=%%~B"
  )
)
set "APP_PORT=%APP_PORT:"=%"
if "%APP_PORT%"=="" set "APP_PORT=3000"

rem Default to localhost-only binding for personal Windows use unless .env overrides HOST
if "%HOST%"=="" set "HOST=127.0.0.1"

echo Starting Cutline frontend + backend server on http://localhost:%APP_PORT% ...
echo Your browser will open automatically once the server is ready.
echo Keep this window open while using Cutline. Press Ctrl+C to stop.
echo.

rem Open browser automatically as soon as /api/health responds
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$port = $env:APP_PORT; for ($i = 0; $i -lt 45; $i++) { Start-Sleep -Milliseconds 700; try { $r = Invoke-WebRequest -UseBasicParsing -Uri \"http://127.0.0.1:$port/api/health\" -TimeoutSec 2; if ($r.StatusCode -eq 200) { Start-Process \"http://localhost:$port\"; break } } catch {} }"

call npm run dev
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo Cutline server exited with code %EXIT_CODE%.
  pause
)
exit /b %EXIT_CODE%
