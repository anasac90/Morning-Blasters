@echo off
cd /d "%~dp0.."
set "EXCEL=C:\Users\anasa\Documents\Morning Blasters\Daily Play\January 2027.xlsm"
node --env-file=scripts\.env scripts\sync.mjs "%EXCEL%"
pause