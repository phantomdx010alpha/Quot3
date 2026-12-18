; Phase 337 (Milestone 28) - installer text for Quot3 (Windows 7). Copy of the modern build/installer.nsh behaviour plus the prerequisites note.

; Windows 7 prerequisites (design D12, API_CONTRACTS.md M28-F13). Shown once before installing; a silent run (an update) skips it.
!macro customInit
  ${IfNot} ${Silent}
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Quot3 (Windows 7 edition)$\r$\n$\r$\nThis edition is for Windows 7 SP1 (64-bit). Before you continue, make sure these Windows updates are installed:$\r$\n$\r$\n1. KB4490628 (servicing stack update), then restart$\r$\n2. KB4474419 (SHA-2 code signing support)$\r$\n3. KB3118401 (Universal C Runtime)$\r$\n$\r$\nWindows 7 is no longer supported by Microsoft and gets no security fixes. Use this edition only on your old PCs.$\r$\n$\r$\nPress OK to install, or Cancel to stop." /SD IDOK IDOK quot3LegacyGo
      Quit
    quot3LegacyGo:
  ${EndIf}
!macroend

; Uninstall asks before touching the owner's data. Bills, backups, themes and logs live in %LOCALAPPDATA%\Quot3Legacy (not in the install folder), so a plain uninstall keeps them.
; An update runs the old uninstaller silently: the data is never asked about or removed then.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your Quot3 (Windows 7) data (bills, backups, themes, logs)?$\r$\n$\r$\nChoose No to keep it, for example if you plan to reinstall.$\r$\n$\r$\nFolder: $LOCALAPPDATA\Quot3Legacy" /SD IDNO IDNO quot3LegacyKeepData
      RMDir /r "$LOCALAPPDATA\Quot3Legacy"
    quot3LegacyKeepData:
  ${endIf}
!macroend
