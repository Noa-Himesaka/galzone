; ============================================================================
;  GalZone 安装脚本（NSIS 3.x + Modern UI 2）
;
;  说明：
;   - 安装到 %LOCALAPPDATA%\Programs\GalZone，无需管理员权限。
;   - 目标目录内容由 makensis 的 /DSRC=<win-unpacked 目录> 传入。
;   - 主程序 GalZone.exe 是原生 stub，会以 --no-sandbox 拉起 GalZoneCore.exe，
;     因此快捷方式无需额外参数，双击 exe 也可直接运行。
;   - 安装/卸载前自动结束正在运行的 GalZone 进程，避免文件占用导致失败。
; ============================================================================

Unicode true
SetCompressor zlib
SetDatablockOptimize off

!include "MUI2.nsh"
!include "FileFunc.nsh"

; 7z 解包插件（nsis-resources 自带 nsis7z.dll）
!ifndef PLUGINDIR
  !define PLUGINDIR "../.eb-cache/nsis/nsis-resources-3.4.1/plugins/x86-unicode"
!endif
!addplugindir "${PLUGINDIR}"

; 预压缩的程序载荷（单个 7z），避免 makensis 对上百个大文件做 solid 压缩时
; 触发 "error creating mmap" 内部编译器错误。
!ifndef PAYLOAD
  !define PAYLOAD "release/payload.7z"
!endif

!define APP_NAME    "GalZone"
!define APP_VERSION "1.0.0"
!define APP_PUBLISHER "GalZone"
!define APP_EXE     "GalZone.exe"
!define APP_ID      "GalZone"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "Software\${APP_ID}" "InstallDir"
RequestExecutionLevel user
BrandingText "${APP_NAME} ${APP_VERSION}"
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName"     "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} 安装程序"
VIAddVersionKey "FileVersion"     "${APP_VERSION}.0"
VIAddVersionKey "ProductVersion"  "${APP_VERSION}.0"
VIAddVersionKey "CompanyName"     "${APP_PUBLISHER}"
VIAddVersionKey "LegalCopyright"  "Copyright © 2025 ${APP_PUBLISHER}"

; ---------------------------------------------------------------------------
; 界面
; ---------------------------------------------------------------------------
!define MUI_ABORTWARNING
!define MUI_ICON   "${ICONFILE}"
!define MUI_UNICON "${ICONFILE}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "立即运行 ${APP_NAME}"
!define MUI_FINISHPAGE_LINK "GalZone 使用说明"
!define MUI_FINISHPAGE_LINK_LOCATION "$INSTDIR\resources\README.md"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

; ---------------------------------------------------------------------------
; 结束可能正在运行的实例
; ---------------------------------------------------------------------------
Function KillRunning
  DetailPrint "检查正在运行的 ${APP_NAME} 进程…"
  nsExec::Exec 'taskkill /F /T /IM ${APP_EXE}'
  Pop $0
  nsExec::Exec 'taskkill /F /T /IM GalZoneCore.exe'
  Pop $0
  Sleep 600
FunctionEnd

; ---------------------------------------------------------------------------
; 安装
; ---------------------------------------------------------------------------
Section "主程序" SecMain
  SectionIn RO
  Call KillRunning

  SetOutPath "$INSTDIR"
  SetOverwrite on

  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  ; 载荷分片（每片 8MB），规避 makensis 大数据块 mmap 失败
  !include "payload.inc.nsh"
  SetOutPath "$INSTDIR"
  DetailPrint "正在合并安装数据…"
  nsExec::Exec 'cmd /c copy /b ${CONCAT_PARTS} "$PLUGINSDIR\payload.7z"'
  Pop $1
  DetailPrint "正在解压程序文件，请稍候…"
  Nsis7z::ExtractWithDetails "$PLUGINSDIR\payload.7z" "正在安装 %s%%…"
  Delete "$PLUGINSDIR\payload.part.*"
  Delete "$PLUGINSDIR\payload.7z"

  SetOutPath "$INSTDIR"

  DetailPrint "正在写入卸载信息…"
  WriteRegStr HKCU "Software\${APP_ID}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\${APP_ID}" "Version" "${APP_VERSION}"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0

  WriteRegStr   HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayName"     "${APP_NAME}"
  WriteRegStr   HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayVersion"  "${APP_VERSION}"
  WriteRegStr   HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "Publisher"       "${APP_PUBLISHER}"
  WriteRegStr   HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayIcon"     "$INSTDIR\${APP_EXE}"
  WriteRegStr   HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "InstallLocation" "$INSTDIR"
  WriteRegStr   HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr   HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "NoRepair" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "EstimatedSize" "$0"

  DetailPrint "正在创建快捷方式…"
  SetShellVarContext current
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APP_NAME}\卸载 ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortCut "$QUICKLAUNCH\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  DetailPrint "安装完成。"
SectionEnd

; ---------------------------------------------------------------------------
; 卸载
; ---------------------------------------------------------------------------
Section "Uninstall"
  Call un.KillRunning

  SetShellVarContext current
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$QUICKLAUNCH\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\卸载 ${APP_NAME}.lnk"
  RMDir  "$SMPROGRAMS\${APP_NAME}"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
  DeleteRegKey HKCU "Software\${APP_ID}"

  DetailPrint "正在删除程序文件…"
  RMDir /r "$INSTDIR"

  DetailPrint "是否保留游戏库数据（%APPDATA%\GalZone\GalZoneData）？"
  DetailPrint "如需彻底清除，请手动删除该目录。"
SectionEnd

Function un.KillRunning
  nsExec::Exec 'taskkill /F /T /IM ${APP_EXE}'
  Pop $0
  nsExec::Exec 'taskkill /F /T /IM GalZoneCore.exe'
  Pop $0
  Sleep 600
FunctionEnd
