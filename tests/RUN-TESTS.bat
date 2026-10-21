@echo off
chcp 65001 >nul
title MeshEye - тестове
REM Автоматичен тест: фалшив нод (TCP + HTTP) срещу сървъра. Не пипа истинските данни.
cd /d "%~dp0"
set "NODE_EXE="
for /d %%D in ("%~dp0..\tools\node-v22*-win-x64" "%~dp0..\..\tools\node-v22*-win-x64") do if exist "%%D\node.exe" set "NODE_EXE=%%D\node.exe"
if not defined NODE_EXE ( where node >nul 2>&1 && set "NODE_EXE=node" )
if not defined NODE_EXE ( echo Няма Node.js & pause & exit /b 1 )
"%NODE_EXE%" run-tests.js
echo.
pause
