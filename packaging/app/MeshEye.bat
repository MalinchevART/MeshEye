@echo off
REM MeshEye - start (no console window stays open)
start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0MeshEye.ps1"
