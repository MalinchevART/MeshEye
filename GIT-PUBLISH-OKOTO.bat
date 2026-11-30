@echo off
chcp 65001 >nul
cls
rem ============================================================================
rem  MeshEye (Окото на Меша) - качване в GitHub (ПУБЛИЧНО repo)
rem  Продукт на N&M Control · Автор Malinchev ART · съвместно с екипа на MeshControl
rem  Първи път: git хранилище, .gitignore, публично repo в GitHub (с gh) и качване.
rem  После: записва промените, качва, слага таг с версията и прави GitHub Release
rem  с Setup / Portable от dist\ (exe файловете НЕ влизат в git, само в Release-а).
rem ============================================================================
cd /d "%~dp0"
set "REPO=malinchevart/MeshEye"
where git >nul 2>&1
if errorlevel 1 (
  echo Git не е инсталиран. Инсталирай го с:  winget install --id Git.Git -e
  echo След това затвори и пусни отново този файл.
  pause
  exit /b 1
)
for /f "tokens=2 delims='" %%v in ('findstr /c:"const VERSION = " server\server.js') do set "VER=%%v"
echo MeshEye v%VER%  -^>  https://github.com/%REPO%  (публично)
echo.
set "P=%CD:\=/%"
git config --global --get-all safe.directory | findstr /x /c:"%P%" >nul || git config --global --add safe.directory "%P%"
if not exist ".git" (
  echo === Ново git хранилище ===
  git init -b main
)
if not exist ".gitignore" (
  > .gitignore echo # MeshEye - не влизат в git
  >> .gitignore echo data/
  >> .gitignore echo server/data/
  >> .gitignore echo node_modules/
  >> .gitignore echo dist/
  >> .gitignore echo _backup/
  >> .gitignore echo _to_delete/
  >> .gitignore echo logs/
  >> .gitignore echo tools/node-v*/
  >> .gitignore echo *.log
  >> .gitignore echo *.db
  >> .gitignore echo *.db-wal
  >> .gitignore echo *.db-shm
  >> .gitignore echo sync.ffs_db
  >> .gitignore echo *.ffs_db
)
git remote get-url origin >nul 2>&1 || git remote add origin https://github.com/%REPO%.git
rem --- repo-то в GitHub: с gh го създаваме сами (публично), без gh - ръчно на github.com/new ---
where gh >nul 2>&1
if errorlevel 1 goto nogh
gh auth status >nul 2>&1 || gh auth login -w
gh repo view %REPO% >nul 2>&1
if not errorlevel 1 goto haverepo
echo === Създавам публичното repo %REPO% ===
gh repo create %REPO% --public --description "MeshEye (Eye of the Mesh) - free local monitor and client for Meshtastic and MeshCore mesh networks: up to 4 radios, map, nodes, packets, RF analysis, MQTT, USB / Bluetooth / Wi-Fi. A product of N&M Control by Malinchev ART." --homepage "https://github.com/%REPO%"
gh repo edit %REPO% --add-topic meshtastic --add-topic meshcore --add-topic lora --add-topic mesh-network --add-topic monitoring >nul 2>&1
goto haverepo
:nogh
echo (gh не е инсталиран - ако repo-то го няма, създай ПУБЛИЧНО ПРАЗНО repo "MeshEye" на https://github.com/new и натисни клавиш)
echo  gh може да се инсталира с:  winget install --id GitHub.cli -e   и после:  gh auth login
pause
:haverepo
rem --- описанието на repo-то (About) на английски ---
where gh >nul 2>&1 && gh repo edit %REPO% --description "MeshEye (Eye of the Mesh) - free local monitor and client for Meshtastic and MeshCore mesh networks: up to 4 radios, map, nodes, packets, RF analysis, MQTT, USB / Bluetooth / Wi-Fi. A product of N&M Control by Malinchev ART." --homepage "https://github.com/%REPO%" >nul 2>&1
rem --- кой подписва промените (само за това repo, ако git още не знае) ---
git config user.email >nul 2>&1 || goto setid
goto idok
:setid
set "GHLOGIN="
for /f "delims=" %%u in ('gh api user --jq .login 2^>nul') do set "GHLOGIN=%%u"
if "%GHLOGIN%"=="" set "GHLOGIN=malinchevart"
git config user.name "Malinchev ART"
git config user.email "%GHLOGIN%@users.noreply.github.com"
:idok
echo.
git status --short
git add -A
git diff --cached --quiet && goto push
set "MSG="
set /p MSG=Кратко описание (Enter = "MeshEye %VER%"): 
if "%MSG%"=="" set "MSG=MeshEye %VER%"
git commit -m "%MSG%"
:push
echo.
echo === Качване в GitHub ===
git push -u origin main
if errorlevel 1 (
  echo Качването не мина. Провери входа в GitHub ^(ще поиска вход в браузъра^) и интернета.
  pause
  exit /b 1
)
git tag -l "v%VER%" | findstr . >nul || git tag -a "v%VER%" -m "MeshEye %VER%"
git push origin --tags
rem --- GitHub Release с exe файловете (само с gh) ---
where gh >nul 2>&1
if errorlevel 1 goto done
set "NOTES=RELEASE.md"
if not exist "%NOTES%" set "NOTES=CHANGELOG.md"
if not exist "dist\MeshEye-%VER%-Setup.exe" (
  echo [!] Няма dist\MeshEye-%VER%-Setup.exe - първо ГЕНЕРИРАЙ-ВЕРСИЯ.bat, после пусни пак този файл.
  goto done
)
gh release view "v%VER%" -R %REPO% >nul 2>&1
if errorlevel 1 (
  echo === GitHub Release v%VER% ^(работна версия^) с Setup и Portable ===
  gh release create "v%VER%" -R %REPO% -t "MeshEye %VER% — working (test) release" -F "%NOTES%" "dist\MeshEye-%VER%-Setup.exe" "dist\MeshEye-%VER%-Portable.exe" "dist\SHA256SUMS-%VER%.txt"
) else (
  echo === Release v%VER% вече го има - качвам файловете наново ===
  gh release edit "v%VER%" -R %REPO% -F "%NOTES%" >nul 2>&1
  gh release upload "v%VER%" -R %REPO% --clobber "dist\MeshEye-%VER%-Setup.exe" "dist\MeshEye-%VER%-Portable.exe" "dist\SHA256SUMS-%VER%.txt"
)
:done
echo.
echo Готово: https://github.com/%REPO%
start "" "https://github.com/%REPO%"
echo Linux с една команда:  curl -fsSL https://raw.githubusercontent.com/%REPO%/main/linux/install.sh ^| sudo bash
pause
