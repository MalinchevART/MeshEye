@echo off
title Okoto na Mesha - START

REM ============================================================
REM  START on Okoto na Mesha (Eye of the Mesh) - double click.
REM  Not Docker, not an installation - it just runs the program
REM  from this folder. Stop it with STOP-OKOTO.bat or by closing
REM  its minimized window "Okoto na Mesha - survar".
REM ============================================================

set "ROOT=%~dp0"
cd /d "%~dp0server"

REM 3.9.2: something already on :8080? - open it only if it is THIS version, else offer to stop the old one
netstat -aon | findstr ":8080" | findstr "LISTENING" >nul 2>&1
if errorlevel 1 goto notrunning
set "RUNVER="
set "MYVER="
for /f "delims=" %%v in ('powershell -NoProfile -Command "try{(Invoke-RestMethod -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:8080/api/health).version}catch{'other'}"') do set "RUNVER=%%v"
for /f "delims=" %%v in ('powershell -NoProfile -Command "(Get-Content '%~dp0server\package.json' -Raw | ConvertFrom-Json).version"') do set "MYVER=%%v"
if "%RUNVER%"=="%MYVER%" (
    echo.
    echo  Okoto na Mesha v%MYVER% is ALREADY running at http://localhost:8080
    start http://localhost:8080
    timeout /t 2 >nul
    exit /b 0
)
echo.
echo  Port 8080 is used by ANOTHER version: v%RUNVER%   ^(this folder is v%MYVER%^)
choice /c 12 /n /m "  [1] stop the old one and start v%MYVER%   [2] just open the old one : "
if errorlevel 2 (
    start http://localhost:8080
    exit /b 0
)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.ProcessId -ne $PID -and $_.CommandLine -match 'MeshEye\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
ping -n 3 127.0.0.1 >nul
:notrunning

set "NODE_EXE="
call :findnode
if not defined NODE_EXE (
    echo.
    echo  Node.js not found - downloading portable Node.js 22 into the tools folder ^(once, ~30 MB^)...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%tools\get-node.ps1"
    call :findnode
)
if not defined NODE_EXE (
    echo.
    echo  !!! Node.js not found. Install Node 22 LTS from https://nodejs.org
    echo.
    pause
    exit /b 1
)

echo.
echo  Starting Okoto na Mesha... (it sits minimized in the taskbar as
echo  a small window "Okoto na Mesha - survar")
echo  TO STOP: run STOP-OKOTO.bat
echo.
start "Okoto na Mesha - survar" /min "%NODE_EXE%" server.js

set /a TRIES=0
:waitloop
ping -n 2 127.0.0.1 >nul
netstat -aon | findstr ":8080" | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 goto ready
set /a TRIES+=1
if %TRIES% lss 15 goto waitloop
echo  !!! Did not come up in time - check the minimized window for errors.
pause
exit /b 1

:ready
echo  Ready! Running at http://localhost:8080
start http://localhost:8080
timeout /t 2 >nul
exit /b 0
exit /b 0

:findnode
REM portable Node in this folder\tools, then ..\tools, then the system one (needs 22.5+ for node:sqlite)
for /d %%D in ("%ROOT%tools\node-v22*-win-x64") do if exist "%%D\node.exe" set "NODE_EXE=%%D\node.exe"
if defined NODE_EXE exit /b 0
for /d %%D in ("%ROOT%..\tools\node-v22*-win-x64") do if exist "%%D\node.exe" set "NODE_EXE=%%D\node.exe"
if defined NODE_EXE exit /b 0
where node >nul 2>&1 && set "NODE_EXE=node"
exit /b 0
