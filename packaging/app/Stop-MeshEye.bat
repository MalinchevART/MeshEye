@echo off
REM MeshEye - stop
start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0MeshEye-Stop.ps1"
