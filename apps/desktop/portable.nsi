; The portable exe: the game in one file. electron-builder's own portable target unpacks its 410 MB again on
; every start (12 s) and deletes them after; this one unpacks a build once (6 s), and later starts open it at once.
; build.ts gives it to electron-builder in place of its installer script, with the same defines.
;
; The unpacked builds are in %LOCALAPPDATA%\<product name> portable, not in Temp, where Windows' clean-up takes
; files one by one. Each has a folder named after its content, so a newer one never uses files of an older one,
; and gets that name once it is whole. Unpacking a build deletes the others, but those that are running.
Unicode true
!include "common.nsh"
!include "LogicLib.nsh"

RequestExecutionLevel user
ManifestDPIAware true
Icon "${MUI_ICON}"
Caption "${PRODUCT_NAME}"
SubCaption 3 " "
SubCaption 4 " "
AutoCloseWindow true
ShowInstDetails nevershow
Page instfiles

!define HOME "$LOCALAPPDATA\${PRODUCT_NAME} portable"
Var BUILD

Function openGame
  SetOutPath $EXEDIR
  ${StdUtils.GetAllParameters} $R0 0
  Exec '"${HOME}\$BUILD\${APP_EXECUTABLE_FILENAME}" $R0'
FunctionEnd

Function .onInit
  !insertmacro check64BitAndSetRegView
  StrCpy $BUILD "${APP_64_HASH}" 16
  ${If} ${FileExists} "${HOME}\$BUILD\${APP_EXECUTABLE_FILENAME}"
    Call openGame
    !insertmacro quitSuccess
  ${EndIf}
FunctionEnd

Section
  SetDetailsPrint none
  ; One unpacks at a time; the mutex goes with this process. A second start waits, then finds it done.
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "${PRODUCT_NAME} portable") p .r0'
  System::Call 'kernel32::WaitForSingleObject(p r0, i 300000)'
  ${IfNot} ${FileExists} "${HOME}\$BUILD\${APP_EXECUTABLE_FILENAME}"
    ; What is here goes first, to make room. Windows does not rename the folder of a running program.
    FindFirst $1 $2 "${HOME}\*"
    ${DoWhile} $2 != ""
      ${If} $2 != "."
      ${AndIf} $2 != ".."
        ClearErrors
        ${If} $2 != "old"
          Rename "${HOME}\$2" "${HOME}\old"
        ${EndIf}
        RMDir /r "${HOME}\old"
      ${EndIf}
      FindNext $1 $2
    ${Loop}
    FindClose $1

    InitPluginsDir
    SetOutPath $PLUGINSDIR
    SetCompress off ; it is compressed already
    File /oname=$PLUGINSDIR\app.7z "${APP_64}"
    SetCompress auto
    SetOutPath "${HOME}\new"
    ClearErrors
    Nsis7z::Extract "$PLUGINSDIR\app.7z"
    SetOutPath $EXEDIR
    Delete "$PLUGINSDIR\app.7z"
    ${If} ${FileExists} "${HOME}\new\${APP_EXECUTABLE_FILENAME}"
      Rename "${HOME}\new" "${HOME}\$BUILD"
    ${EndIf}
    ${IfNot} ${FileExists} "${HOME}\$BUILD\${APP_EXECUTABLE_FILENAME}"
      SetErrorLevel 1
      Abort
    ${EndIf}
  ${EndIf}
  Call openGame
SectionEnd
