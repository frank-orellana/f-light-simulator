; What the uninstaller also removes: the app's own address for coming back from the browser (signIn.ts), which the
; app registers for this Windows user when signing in with Google or Steam. An update keeps it.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\${APP_ID}"
  ${endIf}
!macroend
