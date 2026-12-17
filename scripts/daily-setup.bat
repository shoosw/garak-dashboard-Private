@echo off
rem Double-click once to turn ON the daily Excel update (every day 09:00).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0daily-setup.ps1"
pause
