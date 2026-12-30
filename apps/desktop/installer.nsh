!define GPU_KEY "Software\Microsoft\DirectX\UserGpuPreferences"
!define GPU_VALUE "GpuPreference=2;"
!define GPU_OWNER "Software\${APP_ID}\Setup"
!define DISPLAY_SOURCE "${__FILEDIR__}\DisplaySetup.cs"

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  ; Primary language ID 10 covers all Spanish locales.
  !macro SetupText OUT EN ES
    IntOp ${OUT} $LANGUAGE & 1023
    ${if} ${OUT} == 10
      StrCpy ${OUT} "${ES}"
    ${else}
      StrCpy ${OUT} "${EN}"
    ${endIf}
  !macroend

  Page custom SetupPage SetupLeave
  Var advanced
  Var folder
  Var browse
  Var gpu
  Var refresh
  Var useGpu
  Var offerRefresh
  Var originalFolder

  ; Register the page before electron-builder's progress page. Define its callbacks
  ; once the builder's MUI and per-user installation variables are available.
  !macro customHeader
    Function SetupPage
      ${if} ${isUpdated}
        Abort
      ${endIf}
      !insertmacro SetupText $R9 "Click Install to use the defaults, or open Advanced options to customize setup." "Pulsa Instalar para usar los valores predeterminados o abre Opciones avanzadas."
      !insertmacro SetupText $R8 "Install ${PRODUCT_NAME}" "Instalar ${PRODUCT_NAME}"
      !insertmacro MUI_HEADER_TEXT "$R8" "$R9"
      nsDialogs::Create 1018
      Pop $0
      ${if} $0 == error
        Quit
      ${endIf}
      StrCpy $originalFolder "$INSTDIR"
      !insertmacro SetupText $R8 "Install for this Windows user in" "Instalar para este usuario de Windows en"
      ${NSD_CreateLabel} 0 0 100% 11u "$R8"
      Pop $0
      ${NSD_CreateText} 0 13u -62u 14u "$INSTDIR"
      Pop $folder
      SendMessage $folder ${EM_SETREADONLY} 1 0
      !insertmacro SetupText $R8 "Browse..." "Examinar..."
      ${NSD_CreateButton} -58u 12u 58u 16u "$R8"
      Pop $browse
      ${NSD_OnClick} $browse PickFolder
      !insertmacro SetupText $R8 "Use advanced options" "Usar opciones avanzadas"
      ${NSD_CreateCheckbox} 0 39u 100% 13u "$R8"
      Pop $advanced
      ${NSD_OnClick} $advanced ToggleOptions
      !insertmacro SetupText $R8 "Prefer the high-performance GPU when Windows has no saved preference" "Preferir la GPU de alto rendimiento si Windows no tiene una preferencia guardada"
      ${NSD_CreateCheckbox} 10u 60u -10u 20u "$R8"
      Pop $gpu
      ${NSD_Check} $gpu
      !insertmacro SetupText $R8 "Ask me to try a higher monitor refresh rate if available" "Preguntarme si quiero probar una frecuencia de actualización superior si está disponible"
      ${NSD_CreateCheckbox} 10u 83u -10u 22u "$R8"
      Pop $refresh
      ${NSD_Check} $refresh
      Call ShowOptions
      nsDialogs::Show
    FunctionEnd

    Function ToggleOptions
      Pop $0
      ${NSD_GetState} $advanced $0
      ${if} $0 == ${BST_UNCHECKED}
        ${NSD_SetText} $folder "$originalFolder"
        ${NSD_Check} $gpu
        ${NSD_Check} $refresh
      ${endIf}
      Call ShowOptions
    FunctionEnd

    Function ShowOptions
      ${NSD_GetState} $advanced $0
      StrCpy $1 ${SW_HIDE}
      ${if} $0 == ${BST_CHECKED}
        StrCpy $1 ${SW_SHOW}
      ${endIf}
      ShowWindow $browse $1
      ShowWindow $gpu $1
      ShowWindow $refresh $1
    FunctionEnd

    Function PickFolder
      Pop $0
      !insertmacro SetupText $R8 "Choose where to put the ${APP_FILENAME} folder" "Elige dónde guardar la carpeta ${APP_FILENAME}"
      nsDialogs::SelectFolderDialog "$R8" "$LOCALAPPDATA"
      Pop $0
      ${if} $0 == error
        Return
      ${endIf}
      ; Always install into an app-specific folder. The uninstaller removes its tree.
      ${GetFileName} "$0" $1
      ${if} $1 != "${APP_FILENAME}"
        StrCpy $0 "$0\${APP_FILENAME}"
      ${endIf}
      ${NSD_SetText} $folder "$0"
    FunctionEnd

    Function SetupLeave
      ${NSD_GetText} $folder $INSTDIR
      ${if} $INSTDIR != $originalFolder
        ${if} ${FileExists} "$INSTDIR\*.*"
          !insertmacro SetupText $R8 "This destination already exists. Choose another location." "Este destino ya existe. Elige otra ubicación."
          MessageBox MB_ICONEXCLAMATION|MB_OK "$R8"
          Abort
        ${endIf}
        ClearErrors
        CreateDirectory "$INSTDIR"
        ${if} ${Errors}
          !insertmacro SetupText $R8 "Choose a folder where you have write access." "Elige una carpeta donde tengas permiso de escritura."
          MessageBox MB_ICONEXCLAMATION|MB_OK "$R8"
          Abort
        ${endIf}
      ${endIf}
      ${NSD_GetState} $gpu $useGpu
      ${NSD_GetState} $refresh $offerRefresh
    FunctionEnd
  !macroend
!endif

!macro removeOwnedGpu DIR
  ReadRegStr $0 HKCU "${GPU_OWNER}" "GpuPath"
  ${if} $0 == "${DIR}\${APP_EXECUTABLE_FILENAME}"
    ReadRegStr $1 HKCU "${GPU_KEY}" "$0"
    ${if} $1 == "${GPU_VALUE}"
      DeleteRegValue HKCU "${GPU_KEY}" "$0"
    ${endIf}
    DeleteRegValue HKCU "${GPU_OWNER}" "GpuPath"
    DeleteRegKey /ifempty HKCU "${GPU_OWNER}"
  ${endIf}
!macroend

!macro customInstall
  ${ifNot} ${isUpdated}
    ${if} $perUserInstallationFolder != ""
    ${andIf} $perUserInstallationFolder != $INSTDIR
      !insertmacro removeOwnedGpu "$perUserInstallationFolder"
    ${endIf}
    ${if} $useGpu == "0"
      !insertmacro removeOwnedGpu "$INSTDIR"
    ${else}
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
    ${endIf}
    ${ifNot} ${Silent}
    ${andIf} $offerRefresh != "0"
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
    !insertmacro removeOwnedGpu "$INSTDIR"
    ; The app registers this address for returning from browser sign-in.
    DeleteRegKey HKCU "Software\Classes\${APP_ID}"
    ClearErrors
  ${endIf}
!macroend
