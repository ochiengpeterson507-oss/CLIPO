@echo off
setlocal
cd /d "%~dp0"

echo Starting Cutline Windows Setup...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo Setup finished with warnings or errors (exit code %EXIT_CODE%).
) else (
  echo Setup completed successfully.
)
pause
exit /b %EXIT_CODE%
