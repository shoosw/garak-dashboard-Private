@echo off
rem Starts the dashboard (npm run dev). Opens the browser once the server is up.
title Garak Dashboard - do not close this window
cd /d "%~dp0.."
start "" /min cmd /c "timeout /t 12 /nobreak >nul & start http://localhost:3000"
call npm run dev
