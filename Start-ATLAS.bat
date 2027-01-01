@echo off
setlocal
powershell.exe -NoProfile -NoExit -ExecutionPolicy Bypass -File "%~dp0scripts\windows\Start-ATLAS.ps1"
