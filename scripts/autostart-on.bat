@echo off
rem Double-click once: start the dashboard automatically when you log in to Windows.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0autostart-on.ps1"
pause
