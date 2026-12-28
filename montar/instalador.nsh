# A última tela pergunta do atalho na área de trabalho. O electron-builder junta este arquivo ao instalador dele.

!ifndef BUILD_UNINSTALLER
  # O MUI só tem duas caixinhas nessa tela: a de executar e a do "leia-me", que aqui cria o atalho.
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Criar atalho na área de trabalho"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION criarAtalho

  # Aqui as variáveis do instalador já existem.
  !macro customHeader
    Function criarAtalho
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
      System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
    FunctionEnd
  !macroend

  # O de uma instalação anterior sai: quem decide é a caixinha. Sem telas não há pergunta, e ele fica.
  !macro customInstall
    ${ifNot} ${Silent}
      Delete "$newDesktopLink"
    ${endIf}
  !macroend
!endif

!macro customUnInstall
  ${ifNot} ${isKeepShortcuts}
    WinShell::UninstShortcut "$oldDesktopLink"
    Delete "$oldDesktopLink"
  ${endIf}
!macroend
