@echo off
rem Doble clic: abre el instalador como administrador (Windows pedira permiso).
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -NoExit -File \"%~dp0instalar.ps1\"'"
