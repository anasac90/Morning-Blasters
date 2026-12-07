@echo off
cd /d "%~dp0.."
node --env-file=scripts\.env scripts\sync.mjs "C:\Users\anasa\Documents\Morning Blasters\Daily Play\November 2026.xlsm" "C:\Users\anasa\Documents\Morning Blasters\Daily Play\December 2026.xlsm" --backfill
pause