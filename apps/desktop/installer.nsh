!define GPU_KEY "Software\Microsoft\DirectX\UserGpuPreferences"
!define GPU_VALUE "GpuPreference=2;"
!define GPU_OWNER "Software\${APP_ID}\Setup"
!define DISPLAY_SOURCE "${__FILEDIR__}\DisplaySetup.cs"

!macro customInstall
  ${ifNot} ${isUpdated}
    ; Only create a missing value. Even a Windows default can contain other graphics options.
    ClearErrors
    ReadRegStr $0 HKCU "${GPU_KEY}" "$appExe"
    ${if} ${Errors}
      ClearErrors
      WriteRegStr HKCU "${GPU_KEY}" "$appExe" "${GPU_VALUE}"
      ${ifNot} ${Errors}
        WriteRegStr HKCU "${GPU_OWNER}" "GpuPath" "$appExe"
      ${endIf}
    ${endIf}
    ${ifNot} ${Silent}
      ; Build with Windows' .NET Framework compiler. Only the installer contains this dialog.
      !tempfile displayExe
      !system '"%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe" /nologo /target:winexe /out:"${displayExe}" "${DISPLAY_SOURCE}"' = 0
      InitPluginsDir
      File "/oname=$PLUGINSDIR\DisplaySetup.exe" "${displayExe}"
      !delfile "${displayExe}"
      !undef displayExe
      ExecWait '"$PLUGINSDIR\DisplaySetup.exe"' $0
    ${endIf}
    ClearErrors
  ${endIf}
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ReadRegStr $0 HKCU "${GPU_OWNER}" "GpuPath"
    ${if} $0 == "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ReadRegStr $1 HKCU "${GPU_KEY}" "$0"
      ${if} $1 == "${GPU_VALUE}"
        DeleteRegValue HKCU "${GPU_KEY}" "$0"
      ${endIf}
      DeleteRegValue HKCU "${GPU_OWNER}" "GpuPath"
      DeleteRegKey /ifempty HKCU "${GPU_OWNER}"
    ${endIf}
    ; The app registers this address for returning from browser sign-in.
    DeleteRegKey HKCU "Software\Classes\${APP_ID}"
    ClearErrors
  ${endIf}
!macroend
