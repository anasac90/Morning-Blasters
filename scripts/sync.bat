@echo off
rem Drag a monthly Excel file onto this file, or run:  sync.bat "C:\path\November_2026.xlsm"
cd /d "%~dp0.."
node --env-file=scripts\.env scripts\sync.mjs %*
pause
