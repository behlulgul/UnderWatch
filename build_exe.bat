@echo off
REM Double-click to build release\Underwatch.exe
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build_exe.ps1"
pause
