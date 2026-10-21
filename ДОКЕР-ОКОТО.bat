@echo off
chcp 65001 >nul
cls
setlocal
title Okoto na Mesha - Docker

REM ============================================================
REM  Един файл за Docker на Windows. Сам:
REM   - иска администраторски права
REM   - проверява Windows, виртуализация, WSL2, Docker Desktop,
REM     usbipd, порт 8080 и USB радиото
REM   - инсталира липсващото (winget), продължава сам след рестарт
REM   - предава USB радиото на контейнера, build + старт
REM   - прави HTML отчет в папка logs
REM  Логиката е в tools\Docker-Okoto.ps1
REM ============================================================

net session >nul 2>&1
if errorlevel 1 (
    echo Okoto na Mesha: administrator rights needed - confirm the UAC prompt...
    if "%~1"=="" (
        powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    ) else (
        powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%~1' -Verb RunAs"
    )
    exit /b
)
cd /d "%~dp0"

if /i "%~1"=="resume" set "ACT=start" & set "RES=-Resume" & goto run
if /i "%~1"=="start"  set "ACT=start"  & goto run
if /i "%~1"=="stop"   set "ACT=stop"   & goto run
if /i "%~1"=="remove" set "ACT=remove" & goto run
if /i "%~1"=="status" set "ACT=status" & goto run

echo.
echo  ==========================================================
echo    ОКОТО НА МЕША — Docker
echo  ==========================================================
echo    [1]  Старт   — проверки + инсталация на липсващото + пускане
echo    [2]  Спиране — спира контейнера (данните остават)
echo    [3]  Премахване — маха контейнера и образа (данните остават)
echo    [4]  Състояние — само проверки, без промени
echo    [5]  Изход
echo  ==========================================================
choice /C 12345 /N /M "  Избери 1-5: "
if errorlevel 5 exit /b 0
if errorlevel 4 set "ACT=status" & goto run
if errorlevel 3 set "ACT=remove" & goto run
if errorlevel 2 set "ACT=stop" & goto run
set "ACT=start"

:run
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\Docker-Okoto.ps1" -Action %ACT% %RES% -BatPath "%~f0"
echo.
echo  Отчетът е отворен в браузъра (копие в папка logs).
pause
