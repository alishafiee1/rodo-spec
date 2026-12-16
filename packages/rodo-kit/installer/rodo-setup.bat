@echo off
rem Starts rodo-setup.ps1 (next to this file) and keeps the window open at the end.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0rodo-setup.ps1"
echo.
pause
