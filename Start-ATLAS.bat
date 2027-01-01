@echo off
setlocal
powershell.exe -NoProfile -NoExit -ExecutionPolicy Bypass -File "%~dp0scripts\Start-ATLAS.ps1"
