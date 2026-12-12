@echo off
title AI Search Audit
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Opening the download page...
  echo Install the LTS version, then double-click this file again.
  start https://nodejs.org/en/download
  pause
  exit /b
)
if not exist node_modules (
  echo First run: installing, this takes about a minute...
  call npm install --omit=dev --no-audit --no-fund
)
echo.
echo Starting AI Search Audit at http://localhost:8787
echo Keep this window open while you use it. Close it to stop.
start "" http://localhost:8787
call npm run web
pause
