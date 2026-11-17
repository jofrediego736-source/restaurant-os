@echo off
rem Doble clic para ejecutar respaldar.ps1.
powershell.exe -NoProfile -ExecutionPolicy Bypass -NoExit -File "%~dp0respaldar.ps1" -Motivo manual
