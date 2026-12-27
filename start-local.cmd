@echo off
cd /d "%~dp0"
curl.exe -fsS --max-time 3 http://127.0.0.1:8787/ >nul 2>nul
if not errorlevel 1 (
  echo NNS is already running: http://127.0.0.1:8787/
  if exist "%LOCALAPPDATA%\NNS-local\startup.log" echo For the background session see "%LOCALAPPDATA%\NNS-local\startup.log"
  pause
  exit /b 0
)
call npm.cmd start
pause
