; The installer for Windows. Built by scripts/build-setup.sh. It needs no administrator: Copper goes into the user's own folder.
; Setup.exe /S installs without windows, /D=<folder> (last) chooses the folder. With a folder in the
; environment variable COPPER_UNPACK it only unpacks the files to there, for updates.
Unicode true
ManifestDPIAware true
ManifestSupportedOS Win10
RequestExecutionLevel user
SetCompressor lzma
!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
!include WinMessages.nsh
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Copper"
!define SPACE 1700 ; MB that installing needs for a moment
Name "Copper"
BrandingText "Copper ${VERSION}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Copper"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "Copper"
VIAddVersionKey FileDescription "Copper Setup"
VIAddVersionKey CompanyName "David Shapsis"
VIAddVersionKey LegalCopyright ""
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow

!define MUI_ICON "${ROOT}/resources/icon.ico"
!define MUI_UNICON "${ROOT}/resources/icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${ROOT}/scripts/setup.bmp"
!define MUI_ABORTWARNING
!define MUI_DIRECTORYPAGE_TEXT_TOP "Copper is installed only for you, so Windows does not ask for an administrator. Your settings stay as they are."
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE checkFolder
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Copper.exe"
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Put an icon on the desktop"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION desktopIcon
!define MUI_FINISHPAGE_NOREBOOTSUPPORT
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "This removes the program. Your settings, Python environments and board backups stay in the folder .copper in your user folder."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro waitClosed un
; A program that runs cannot be replaced, so ask to close it. Without windows, wait a little and then give up.
Function ${un}waitClosed
  StrCpy $R9 0
  again:
  IfFileExists "$INSTDIR\Copper.exe" 0 done
  ClearErrors
  FileOpen $R8 "$INSTDIR\Copper.exe" a
  ${IfNot} ${Errors}
    FileClose $R8
    Goto done
  ${EndIf}
  ${If} ${Silent}
    IntOp $R9 $R9 + 1
    ${If} $R9 > 20
      SetErrorLevel 3
      Quit
    ${EndIf}
    Sleep 500
    Goto again
  ${EndIf}
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Copper is running. Close it and try again." IDRETRY again
  SetErrorLevel 3
  Quit
  done:
FunctionEnd

; Deletes only what belongs to Copper: the names in its own list. Other files in the folder stay.
Function ${un}removeParts
  ClearErrors
  FileOpen $R7 "$INSTDIR\resources\app\parts.txt" r
  ${IfNot} ${Errors}
    FileClose $R7
    InitPluginsDir
    CopyFiles /SILENT "$INSTDIR\resources\app\parts.txt" "$PLUGINSDIR\parts.txt"
    FileOpen $R7 "$PLUGINSDIR\parts.txt" r
    next:
    ClearErrors
    FileRead $R7 $R6
    ${If} ${Errors}
      FileClose $R7
      Goto end
    ${EndIf}
    ${${un}TrimNewLines} $R6 $R6
    ${If} $R6 == ""
      Goto next
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\$R6\*.*"
      RMDir /r "$INSTDIR\$R6"
    ${Else}
      Delete "$INSTDIR\$R6"
    ${EndIf}
    Goto next
  ${EndIf}
  end:
  ClearErrors
FunctionEnd
!macroend
!include TextFunc.nsh
!insertmacro TrimNewLines
!insertmacro un.TrimNewLines
!insertmacro waitClosed ""
!insertmacro waitClosed "un."

Function checkFolder
  ; A folder that already has other things in it gets a folder of its own for Copper.
  ${IfNot} ${FileExists} "$INSTDIR\Copper.exe"
    ${DirState} "$INSTDIR" $0
    ${If} $0 == 1
      StrCpy $INSTDIR "$INSTDIR\Copper"
    ${EndIf}
  ${EndIf}
  ${GetRoot} "$INSTDIR" $1
  ClearErrors
  ${DriveSpace} "$1\" "/D=F /S=M" $0
  ${IfNot} ${Errors}
  ${AndIf} $0 < ${SPACE}
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONEXCLAMATION "There is not enough room on $1. Copper needs about ${SPACE} MB to install, and less than half of that afterward."
      Abort
    ${EndIf}
  ${EndIf}
FunctionEnd

Function desktopIcon
  CreateShortCut "$DESKTOP\Copper.lnk" "$INSTDIR\Copper.exe"
FunctionEnd

; Unpacks all files into the folder $R0. $0 is 0 when it worked.
Function unpack
  InitPluginsDir
  SetDetailsPrint none
  SetOutPath "$PLUGINSDIR"
  SetCompress off
  File "/oname=copper.7z" "${PAYLOAD}"
  SetCompress auto
  File "/oname=7zr.exe" "${SEVENZIP}"
  SetDetailsPrint textonly
  DetailPrint "Unpacking. This takes about a minute."
  nsExec::Exec '"$PLUGINSDIR\7zr.exe" x -y -bd -o"$R0" "$PLUGINSDIR\copper.7z"'
  Pop $0
  Delete "$PLUGINSDIR\copper.7z"
  ${IfNot} ${FileExists} "$R0\Copper.exe"
    StrCpy $0 "no program"
  ${EndIf}
FunctionEnd

Function .onInit
  ReadEnvStr $R0 "COPPER_UNPACK"
  ${If} $R0 != ""
    SetSilent silent
    Call unpack
    ${If} $0 != 0
      SetErrorLevel 2
    ${Else}
      SetErrorLevel 0
    ${EndIf}
    Quit
  ${EndIf}
FunctionEnd

Section
  AddSize ${SIZE}
  ${If} ${Silent}
    Call checkFolder
  ${EndIf}
  Call waitClosed
  ; the bar moves without numbers, because the unpacking does not tell how far it is
  ${IfNot} ${Silent}
    FindWindow $1 "#32770" "" $HWNDPARENT
    GetDlgItem $1 $1 1004
    System::Call 'user32::GetWindowLong(p r1, i -16) i .r2'
    IntOp $2 $2 | 8
    System::Call 'user32::SetWindowLong(p r1, i -16, i r2)'
    SendMessage $1 1034 1 30
  ${EndIf}
  SetDetailsPrint textonly
  DetailPrint "One moment"
  CreateDirectory "$INSTDIR"
  ; First next to the old version, so that a failure leaves that one as it is.
  StrCpy $R0 "$INSTDIR\.new"
  RMDir /r "$R0"
  Call unpack
  SetOutPath "$INSTDIR"
  ${If} $0 != 0
    RMDir /r "$INSTDIR\.new"
    RMDir "$INSTDIR"
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONSTOP "Copper could not be unpacked ($0). Check that there is enough room, or use the zip file instead."
    ${EndIf}
    SetErrorLevel 2
    Quit
  ${EndIf}
  DetailPrint "Almost done"
  StrCpy $3 ""
  Call removeParts
  ClearErrors
  FindFirst $1 $2 "$INSTDIR\.new\*.*"
  ${DoWhile} $2 != ""
    ${If} $2 != "."
    ${AndIf} $2 != ".."
      ${If} ${FileExists} "$INSTDIR\$2\*.*"
        RMDir /r "$INSTDIR\$2"
      ${Else}
        Delete "$INSTDIR\$2"
      ${EndIf}
      ClearErrors
      Rename "$INSTDIR\.new\$2" "$INSTDIR\$2"
      ${If} ${Errors}
        StrCpy $3 "$2"
      ${EndIf}
    ${EndIf}
    FindNext $1 $2
  ${Loop}
  FindClose $1
  ${If} $3 != ""
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONSTOP "Windows did not allow replacing $3. Restart the computer and run Setup again."
    ${EndIf}
    SetErrorLevel 4
    Quit
  ${EndIf}
  RMDir "$INSTDIR\.new"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Copper.lnk" "$INSTDIR\Copper.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Copper"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "David Shapsis"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Copper.exe"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "URLInfoAbout" "https://github.com/DavidShapsis/Copper-IDE"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE}
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section Uninstall
  ${IfNot} ${FileExists} "$INSTDIR\resources\app\parts.txt"
    Abort "This is not the folder of Copper."
  ${EndIf}
  Call un.waitClosed
  Call un.removeParts
  RMDir /r "$INSTDIR\.new"
  RMDir /r "$INSTDIR\.old"
  Delete "$INSTDIR\Uninstall.exe"
  SetOutPath "$TEMP"
  RMDir "$INSTDIR" ; only when nothing else is in it
  Delete "$SMPROGRAMS\Copper.lnk"
  Delete "$DESKTOP\Copper.lnk"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
