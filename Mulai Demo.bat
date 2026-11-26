@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\demo-server.ps1"
if errorlevel 1 (
  echo.
  echo Demo server tidak dapat dijalankan. Pastikan Windows PowerShell tersedia.
  pause
)
