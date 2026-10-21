@echo off
title Okoto na Mesha - STOP

REM Stops Okoto na Mesha (the program listening on port 8080).
REM It only kills OUR process (node server.js) - if some other
REM application owns port 8080, it will NOT be touched.

set "FOUND=0"
for /f "tokens=5" %%P in ('netstat -aon ^| findstr ":8080" ^| findstr "LISTENING"') do (
    tasklist /FI "PID eq %%P" 2>nul | findstr /i "node.exe" >nul 2>&1 && (
        taskkill /PID %%P /T /F >nul 2>&1 && set "FOUND=1"
    )
)

if "%FOUND%"=="1" (
    echo.
    echo  Okoto na Mesha is now STOPPED.
) else (
    echo.
    echo  Not running right now - nothing to stop.
)
timeout /t 2 >nul
exit /b 0
