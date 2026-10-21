; MeshEye („Окото на Меша“) — инсталатор и преносима версия (NSIS 3)
; makensis /DVERSION=0.7.0 /DSTAGE=<папка с app> /DOUTFILE=<exe> [/DPORTABLE] MeshEye.nsi
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!define APP "MeshEye"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MeshEye"
!define PS '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"'
!define PSARGS '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File'

!ifdef PORTABLE
  Name "${APP} ${VERSION} (преносима)"
  InstallDir "$DESKTOP\MeshEye-Portable"
!else
  Name "${APP} ${VERSION}"
  InstallDir "$LOCALAPPDATA\Programs\MeshEye"
  InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
!endif
OutFile "${OUTFILE}"
RequestExecutionLevel user
BrandingText "MeshEye ${VERSION} · Окото на Меша"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=0 "ProductName" "MeshEye"
VIAddVersionKey /LANG=0 "FileDescription" "MeshEye — Meshtastic monitor"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "LegalCopyright" "GPL-3.0"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION StartApp
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\README-TEST.txt"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED

!insertmacro MUI_PAGE_WELCOME
!ifndef PORTABLE
  !insertmacro MUI_PAGE_COMPONENTS
!endif
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!ifndef PORTABLE
  !insertmacro MUI_UNPAGE_CONFIRM
  !insertmacro MUI_UNPAGE_INSTFILES
!endif
!insertmacro MUI_LANGUAGE "Bulgarian"
!insertmacro MUI_LANGUAGE "English"

LangString S_MAIN ${LANG_BULGARIAN} "MeshEye (задължително)"
LangString S_MAIN ${LANG_ENGLISH} "MeshEye (required)"
LangString S_DESK ${LANG_BULGARIAN} "Икона на работния плот"
LangString S_DESK ${LANG_ENGLISH} "Desktop shortcut"
LangString S_AUTO ${LANG_BULGARIAN} "Пускане заедно с Windows"
LangString S_AUTO ${LANG_ENGLISH} "Start with Windows"
LangString S_DOCK ${LANG_BULGARIAN} "Docker вариант (за напреднали — вместо нативния)"
LangString S_DOCK ${LANG_ENGLISH} "Docker variant (advanced — instead of native)"
LangString S_STOP ${LANG_BULGARIAN} "Спри MeshEye"
LangString S_STOP ${LANG_ENGLISH} "Stop MeshEye"
LangString S_UNI ${LANG_BULGARIAN} "Деинсталирай MeshEye"
LangString S_UNI ${LANG_ENGLISH} "Uninstall MeshEye"
LangString S_DATA ${LANG_BULGARIAN} "Да изтрия ли и данните (история, настройки, радиа)?$\n$\nНе = остават в %LOCALAPPDATA%\MeshEye и се ползват при нова инсталация."
LangString S_DATA ${LANG_ENGLISH} "Also delete the data (history, settings, radios)?$\n$\nNo = kept in %LOCALAPPDATA%\MeshEye for a later install."

Function .onInit
  !insertmacro MUI_LANGDLL_DISPLAY
FunctionEnd

Var DockerChosen
Function StartApp
  StrCmp $DockerChosen "1" 0 +3
    ExecShell "open" "$INSTDIR\MeshEye-Docker.bat" "start"
    Return
  Exec '${PS} ${PSARGS} "$INSTDIR\MeshEye.ps1"'
FunctionEnd

Function StopRunning
  IfFileExists "$INSTDIR\MeshEye-Stop.ps1" 0 +3
    nsExec::Exec '${PS} ${PSARGS} "$INSTDIR\MeshEye-Stop.ps1" -Quiet'
    Pop $0
  Sleep 800
FunctionEnd

Section "!$(S_MAIN)" SecMain
  SectionIn RO
  Call StopRunning
  SetOutPath "$INSTDIR"
  ; previous program files are replaced, the data folder is never touched
  RMDir /r "$INSTDIR\server"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\tools"
  File /r "${STAGE}\*.*"
!ifdef PORTABLE
  FileOpen $0 "$INSTDIR\portable.flag" w
  FileWrite $0 "data next to MeshEye.bat"
  FileClose $0
!else
  Delete "$INSTDIR\portable.flag"
  CreateDirectory "$SMPROGRAMS\MeshEye"
  CreateShortcut "$SMPROGRAMS\MeshEye\MeshEye.lnk" ${PS} '${PSARGS} "$INSTDIR\MeshEye.ps1"' "$INSTDIR\icon.ico" 0 SW_SHOWMINIMIZED
  CreateShortcut "$SMPROGRAMS\MeshEye\$(S_STOP).lnk" ${PS} '${PSARGS} "$INSTDIR\MeshEye-Stop.ps1"' "$INSTDIR\icon.ico" 0 SW_SHOWMINIMIZED
  CreateShortcut "$SMPROGRAMS\MeshEye\$(S_UNI).lnk" "$INSTDIR\uninstall.exe"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "MeshEye (Окото на Меша)"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "MeshEye"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" $0
!endif
SectionEnd

!ifndef PORTABLE
Section "$(S_DESK)" SecDesk
  CreateShortcut "$DESKTOP\MeshEye.lnk" ${PS} '${PSARGS} "$INSTDIR\MeshEye.ps1"' "$INSTDIR\icon.ico" 0 SW_SHOWMINIMIZED
SectionEnd

Section /o "$(S_DOCK)" SecDock
  StrCpy $DockerChosen "1"
  CreateShortcut "$SMPROGRAMS\MeshEye\MeshEye Docker.lnk" "$INSTDIR\MeshEye-Docker.bat" "" "$INSTDIR\icon.ico"
SectionEnd

Section /o "$(S_AUTO)" SecAuto
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MeshEye" '${PS} ${PSARGS} "$INSTDIR\MeshEye.ps1" -NoBrowser'
SectionEnd

Section "Uninstall"
  IfFileExists "$INSTDIR\MeshEye-Stop.ps1" 0 +3
    nsExec::Exec '${PS} ${PSARGS} "$INSTDIR\MeshEye-Stop.ps1" -Quiet'
    Pop $0
  Sleep 800
  RMDir /r "$INSTDIR\server"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\tools"
  RMDir /r "$INSTDIR\logs"
  Delete "$INSTDIR\*.*"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\MeshEye.lnk"
  RMDir /r "$SMPROGRAMS\MeshEye"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MeshEye"
  DeleteRegKey HKCU "${UNKEY}"
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(S_DATA)" IDNO +2
    RMDir /r "$LOCALAPPDATA\MeshEye"
SectionEnd

Function un.onInit
  !insertmacro MUI_UNGETLANGUAGE
FunctionEnd
!endif
