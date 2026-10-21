@echo off
chcp 65001 >nul
cls
title MeshEye - build release
REM ============================================================
REM  Generates a test release of MeshEye for Windows:
REM    dist\MeshEye-<version>-Setup.exe     (installer)
REM    dist\MeshEye-<version>-Portable.exe  (portable, unpacks to a folder)
REM  Checks / installs by itself: portable Node 22, npm packages, NSIS.
REM  Runs the automatic tests first. HTML report in logs\.
REM  Logic: tools\Build-Release.ps1
REM ============================================================
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\Build-Release.ps1" %*
echo.
echo  Done - report opened in the browser (copy in logs folder), files in dist folder.
pause
