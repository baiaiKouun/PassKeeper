!macro customUnInstall
  ${ifNot} ${isUpdated}
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "PassKeeper"
    ${if} $0 == '"$INSTDIR\PassKeeper.exe"'
    ${orIf} $0 == "$INSTDIR\PassKeeper.exe"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "PassKeeper"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "PassKeeper"
    ${endIf}
  ${endIf}
!macroend
