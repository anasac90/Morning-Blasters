@echo off
cd /d "%~dp0.."
rem One-time: learn when each pending player's debt started / when he last paid toward it. Writes nothing else.
rem Fix the folder and file names if yours differ. Keep the order: oldest month first.
set "DIR=C:\Users\anasa\Documents\Morning Blasters\Daily Play"
node --env-file=scripts\.env scripts\sync.mjs "%DIR%\October 2026 .xlsm" "%DIR%\November 2026.xlsm" "%DIR%\December 2026.xlsm" --backfill
pause
