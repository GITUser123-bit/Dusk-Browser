; Dusk Browser NSIS customisation (electron-builder include file).
;
; Install folder forced to C:\Program Files\Dusk_Browser.
; Uninstall: after files are removed, ask about data with a MessageBox.
; Keep (IDOK / Yes) is the default button. Data is deleted only on No.
; electron-builder removes program files, shortcuts and the Apps entry.

!include "LogicLib.nsh"

!macro customInit
  StrCpy $INSTDIR "$PROGRAMFILES64\Dusk_Browser"
!macroend

!macro customInstall
  ; Also provide uninstall.exe in the install folder.
  CopyFiles /SILENT "$INSTDIR\${UNINSTALL_FILENAME}" "$INSTDIR\uninstall.exe"
  ${if} $installMode == "all"
    StrCpy $R9 " /allusers"
  ${else}
    StrCpy $R9 " /currentuser"
  ${endIf}
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$INSTDIR\uninstall.exe"$R9'
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" QuietUninstallString '"$INSTDIR\uninstall.exe"$R9 /S'
!macroend

!macro customUnInstall
  Delete "$INSTDIR\uninstall.exe"
  ${IfNot} ${Silent}
    MessageBox MB_YESNO|MB_ICONQUESTION "Keep your browsing data?$\r$\n$\r$\nYes: keep your profile, bookmarks, history and passwords.$\r$\nNo: delete them too." IDYES duskKeepData IDNO duskDeleteData
    Goto duskUninstallDone
    duskKeepData:
      Goto duskUninstallDone
    duskDeleteData:
      RMDir /r "$APPDATA\Dusk Browser"
    duskUninstallDone:
  ${EndIf}
!macroend
