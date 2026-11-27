@echo off
rem Drag one or more monthly .xlsm files onto this file (or run: update.bat "December_2026.xlsm")
cd /d "%~dp0.."
python scripts\convert.py %*
if errorlevel 1 (echo Convert failed & pause & exit /b 1)
git add data
git commit -m "Update results"
git push
pause
