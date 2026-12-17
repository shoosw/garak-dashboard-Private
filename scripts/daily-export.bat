@echo off
rem Run by Windows Task Scheduler every day. Builds the favorites Excel file.
cd /d "%~dp0.."
node --no-warnings scripts\export-favorites.mjs
