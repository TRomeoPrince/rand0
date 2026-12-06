@echo off
setlocal
title SPARK Launcher
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-SPARK.ps1"
if errorlevel 1 (
  echo.
  echo SPARK could not start. Read the message above.
  pause
)
endlocal
