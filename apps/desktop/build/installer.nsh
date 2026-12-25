; Lumio registers lumio:// links when it runs, so the uninstaller has to take that back: otherwise Windows keeps
; pointing the links at a program that is gone. An update also runs the uninstaller, and must leave them alone.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\lumio"
  ${endIf}
!macroend
