@echo off
rem Double-click to turn OFF the daily Excel update.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Unregister-ScheduledTask -TaskName 'GarakFavoritesExcel' -Confirm:$false -ErrorAction SilentlyContinue; Write-Host 'Daily Excel update is OFF.'"
pause
