; labiia_quali: R for the statistical tests, in the Windows installer.
;
; After the program's files are copied, the installer looks for R
; (installer\r-setup.ps1, the same places the program looks). Five tests
; need it: Word cloud, CHD, Similitude, Emotions and LDA topics.
;  - With R 4.5 or newer it offers to install every CRAN package they need,
;    in a folder of labiia_quali's own.
;  - Without it, it offers to download R 4.6.1 from CRAN (SHA-256 checked,
;    for this user only, no administrator password) and then the packages.
; Either way the program works without R; the tests that need it say so.
;
; Command line (silent installs and tests):
;   /R=install-r | packages | skip   what to do about R (default with /S: skip)
;   /SIMULARSEMR                     behave as if this computer had no R
;
; When uninstalling, it offers to delete the downloaded transcription models,
; hundreds of megabytes that nobody would look for in the user's folders, and
; the R packages it installed in its own folder. R itself, and the packages in
; R's own folders, serve other programs and are never touched.
; Command line of the uninstaller (default of both with /S or /P: manter):
;   /MODELOS=apagar | manter         what to do about the models
;   /R=apagar | manter               what to do about the R packages

; Every message is in Portuguese, Spanish and English, in the language the
; installer opened in (Windows' own; English when it is none of the three).

!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"

; Sets a variable to the text in the installer's language. The numbers are
; NSIS's for Brazilian Portuguese and International Spanish.
!macro LABIIA_T VAR PT ES EN
  ${If} $LANGUAGE == 1046
    StrCpy ${VAR} "${PT}"
  ${ElseIf} $LANGUAGE == 3082
    StrCpy ${VAR} "${ES}"
  ${Else}
    StrCpy ${VAR} "${EN}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/R=" $1
  ${If} ${Errors}
    StrCpy $1 ""
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/SIMULARSEMR" $2
  ${If} ${Errors}
    StrCpy $2 ""
  ${Else}
    StrCpy $2 " -SimulateNoR"
  ${EndIf}
  StrCpy $5 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\installer\r-setup.ps1"'
  !insertmacro LABIIA_T $6 "pt" "es" "en"
  StrCpy $5 "$5 -Language $6"

  ${If} $1 == ""
    IfSilent 0 +3
      StrCpy $1 "skip"
      Goto labiia_r_decided
    nsExec::ExecToStack '$5 -Action check$2'
    Pop $3
    Pop $4
    ${WordFind} "$4" "|" "+1" $3
    ${If} $3 == "ok"
      ${WordFind} "$4" "|" "+2" $4
      !insertmacro LABIIA_T $6 "R para os testes estatísticos$\r$\n$\r$\nO labiia_quali encontrou o R $4 neste computador.$\r$\n$\r$\nInstalar agora todos os pacotes R dos testes (recomendado)? Precisa de internet e leva de 5 a 15 minutos. Os pacotes vão para uma pasta própria do labiia_quali e não alteram outros projetos em R.$\r$\n$\r$\nSe responder Não, o labiia_quali oferece instalar cada pacote quando um teste precisar dele." "R para las pruebas estadísticas$\r$\n$\r$\nlabiia_quali encontró R $4 en esta computadora.$\r$\n$\r$\n¿Instalar ahora todos los paquetes de R que usan las pruebas (recomendado)? Hace falta internet y tarda entre 5 y 15 minutos. Los paquetes van a una carpeta propia de labiia_quali y no cambian otros proyectos en R.$\r$\n$\r$\nSi respondes No, labiia_quali te ofrece instalar cada paquete cuando una prueba lo necesite." "R for the statistical tests$\r$\n$\r$\nlabiia_quali found R $4 on this computer.$\r$\n$\r$\nInstall all the R packages the tests use now (recommended)? This needs an internet connection and takes 5 to 15 minutes. The packages go into labiia_quali's own folder and do not change your other R projects.$\r$\n$\r$\nIf you answer No, labiia_quali offers to install each package when a test needs it."
      MessageBox MB_YESNO|MB_ICONQUESTION "$6" IDYES labiia_r_packages
      StrCpy $1 "skip"
      Goto labiia_r_decided
      labiia_r_packages:
      StrCpy $1 "packages"
    ${Else}
      ${If} $3 == "old"
        ${WordFind} "$4" "|" "+2" $4
        !insertmacro LABIIA_T $3 "Encontramos apenas o R $4, mais antigo que o 4.5, para o qual o CRAN já não oferece todos os pacotes prontos (ele não será removido)." "Solo encontramos R $4, anterior a la 4.5, para el que CRAN ya no ofrece todos los paquetes listos (no se va a eliminar)." "We only found R $4, older than 4.5, and CRAN no longer offers all the ready-made packages for it (it will not be removed)."
      ${Else}
        !insertmacro LABIIA_T $3 "Não encontramos o R neste computador." "No encontramos R en esta computadora." "We did not find R on this computer."
      ${EndIf}
      !insertmacro LABIIA_T $6 "R para os testes estatísticos$\r$\n$\r$\nO labiia_quali funciona sem o R, mas cinco testes precisam dele: Nuvem de palavras, CHD, Similitude, Emoções e Tópicos LDA. $3$\r$\n$\r$\nBaixar e instalar o R 4.6.1 e todos os pacotes agora (recomendado)? São cerca de 90 MB do site oficial do R (CRAN), só para este usuário, sem senha de administrador.$\r$\n$\r$\nSe responder Não, os testes que usam R avisam que ele falta." "R para las pruebas estadísticas$\r$\n$\r$\nlabiia_quali funciona sin R, pero cinco pruebas lo necesitan: Nube de palabras, CHD, Similitud, Emociones y Tópicos LDA. $3$\r$\n$\r$\n¿Descargar e instalar ahora R 4.6.1 y todos los paquetes (recomendado)? Son unos 90 MB del sitio oficial de R (CRAN), solo para este usuario y sin contraseña de administrador.$\r$\n$\r$\nSi respondes No, las pruebas que usan R avisan que falta." "R for the statistical tests$\r$\n$\r$\nlabiia_quali works without R, but five tests need it: Word Cloud, CHD, Similarity Analysis, Emotions, and LDA Topics. $3$\r$\n$\r$\nDownload and install R 4.6.1 and all the packages now (recommended)? It is about 90 MB from R's official site (CRAN), for this user only, with no administrator password.$\r$\n$\r$\nIf you answer No, the tests that use R will tell you it is missing."
      MessageBox MB_YESNO|MB_ICONQUESTION "$6" IDYES labiia_r_install
      StrCpy $1 "skip"
      Goto labiia_r_decided
      labiia_r_install:
      StrCpy $1 "install-r"
    ${EndIf}
  ${EndIf}
  labiia_r_decided:

  ${If} $1 == "install-r"
  ${OrIf} $1 == "packages"
    SetDetailsView show
    ${If} $1 == "install-r"
      !insertmacro LABIIA_T $6 "Instalando o R e os pacotes dos testes estatísticos..." "Instalando R y los paquetes de las pruebas estadísticas..." "Installing R and the packages for the statistical tests..."
    ${Else}
      !insertmacro LABIIA_T $6 "Instalando os pacotes R dos testes estatísticos..." "Instalando los paquetes de R de las pruebas estadísticas..." "Installing the R packages for the statistical tests..."
    ${EndIf}
    DetailPrint "$6"
    nsExec::ExecToLog '$5 -Action $1$2'
    Pop $0
    ${If} $0 == 2
      !insertmacro LABIIA_T $3 "Não foi possível baixar o R (verifique a internet). O labiia_quali foi instalado; os testes que usam R pedirão o R depois. Você também pode instalá-lo em https://cran.r-project.org/bin/windows/base/" "No se pudo descargar R (revisa tu conexión a internet). labiia_quali quedó instalado; las pruebas que usan R lo pedirán después. También puedes instalarlo desde https://cran.r-project.org/bin/windows/base/" "R could not be downloaded (check your internet connection). labiia_quali is installed; the tests that use R will ask for it later. You can also install it from https://cran.r-project.org/bin/windows/base/"
    ${ElseIf} $0 == 3
      !insertmacro LABIIA_T $3 "O R foi baixado, mas a instalação não terminou. O labiia_quali foi instalado; instale o R em https://cran.r-project.org/bin/windows/base/" "R se descargó, pero la instalación no terminó. labiia_quali quedó instalado; instala R desde https://cran.r-project.org/bin/windows/base/" "R was downloaded, but its installation did not finish. labiia_quali is installed; install R from https://cran.r-project.org/bin/windows/base/"
    ${ElseIf} $0 == 4
      !insertmacro LABIIA_T $3 "Alguns pacotes R não foram instalados. O labiia_quali oferece instalá-los quando um teste precisar deles." "Algunos paquetes de R no se instalaron. labiia_quali te ofrece instalarlos cuando una prueba los necesite." "Some R packages were not installed. labiia_quali offers to install them when a test needs them."
    ${ElseIf} $0 == 5
      !insertmacro LABIIA_T $3 "Nenhum R 4.5 ou mais novo foi encontrado; os pacotes não foram instalados." "No se encontró R 4.5 o posterior; los paquetes no se instalaron." "No R 4.5 or newer was found; the packages were not installed."
    ${ElseIf} $0 != 0
      !insertmacro LABIIA_T $3 "A etapa do R não terminou corretamente (código $0). O labiia_quali foi instalado." "El paso de R no terminó bien (código $0). labiia_quali quedó instalado." "The R step did not finish correctly (code $0). labiia_quali is installed."
    ${Else}
      StrCpy $3 ""
    ${EndIf}
    ${If} $3 != ""
      !insertmacro LABIIA_T $6 "Registro" "Registro" "Log"
      DetailPrint "$3"
      DetailPrint "$6: $LOCALAPPDATA\labiia_quali\logs\instalador-r.log"
      IfSilent +2
        MessageBox MB_OK|MB_ICONEXCLAMATION "$3$\r$\n$\r$\n$6: $LOCALAPPDATA\labiia_quali\logs\instalador-r.log"
    ${Else}
      !insertmacro LABIIA_T $6 "R e pacotes prontos." "R y los paquetes están listos." "R and the packages are ready."
      DetailPrint "$6"
    ${EndIf}
  ${EndIf}
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; Where the program keeps the models (speech_dir, in labiia/speech.rs). Nothing
; of the researcher's is in it: projects and preferences are elsewhere.
!define /ifndef LABIIA_TRANSCRIPTION "$APPDATA\labiia_quali\transcription"

; The program's own folder in LocalAppData, and the R packages in it, one
; subfolder for each R version (libDirFor, in lexical/r-runtime.ts; $DataDir, in
; r-setup.ps1). It is a fixed place, even when the program was installed elsewhere.
!define /ifndef LABIIA_LOCAL "$LOCALAPPDATA\labiia_quali"
!define LABIIA_R_PACKAGES "${LABIIA_LOCAL}\R\library"

; Asked after the program is gone, so a cancelled uninstall deletes nothing.
; An update never gets here: it would make people download everything again.
!macro NSIS_HOOK_POSTUNINSTALL
  Push $0
  Push $1
  Push $2
  Push $3
  SetShellVarContext current
  ${If} $UpdateMode <> 1
  ${AndIf} ${FileExists} "${LABIIA_TRANSCRIPTION}\models\*.*"
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "/MODELOS=" $1
    ${If} ${Errors}
      StrCpy $1 ""
    ${EndIf}
    ${If} $1 == ""
      StrCpy $1 "manter"
      ${IfNot} ${Silent}
      ${AndIf} $PassiveMode <> 1
        ${GetSize} "${LABIIA_TRANSCRIPTION}" "/S=0M" $0 $2 $3
        !insertmacro LABIIA_T $2 "Modelos de transcrição$\r$\n$\r$\nOs modelos de inteligência artificial baixados para transcrever áudios e vídeos ocupam $0 MB neste computador.$\r$\n$\r$\nApagar esses modelos também?$\r$\n$\r$\nSeus projetos, gravações e transcrições não são apagados. Se for instalar o labiia_quali de novo, responda Não para não precisar baixá-los outra vez." "Modelos de transcripción$\r$\n$\r$\nLos modelos de inteligencia artificial descargados para transcribir audios y videos ocupan $0 MB en esta computadora.$\r$\n$\r$\n¿Eliminar también esos modelos?$\r$\n$\r$\nTus proyectos, grabaciones y transcripciones no se eliminan. Si vas a instalar labiia_quali de nuevo, responde No para no tener que descargarlos otra vez." "Transcription models$\r$\n$\r$\nThe artificial intelligence models downloaded to transcribe audio and video take up $0 MB on this computer.$\r$\n$\r$\nDelete these models too?$\r$\n$\r$\nYour projects, recordings, and transcripts are not deleted. If you are going to install labiia_quali again, answer No so you don't have to download them again."
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$2" IDNO labiia_models_decided
        StrCpy $1 "apagar"
        labiia_models_decided:
      ${EndIf}
    ${EndIf}
    ${If} $1 == "apagar"
      RMDir /r "${LABIIA_TRANSCRIPTION}"
      ${If} ${FileExists} "${LABIIA_TRANSCRIPTION}\models\*.*"
        !insertmacro LABIIA_T $2 "Alguns modelos de transcrição não puderam ser apagados. Eles estão nesta pasta:" "Algunos modelos de transcripción no se pudieron eliminar. Están en esta carpeta:" "Some transcription models could not be deleted. They are in this folder:"
        DetailPrint "$2 ${LABIIA_TRANSCRIPTION}"
        ${IfNot} ${Silent}
          MessageBox MB_OK|MB_ICONEXCLAMATION "$2$\r$\n$\r$\n${LABIIA_TRANSCRIPTION}"
        ${EndIf}
      ${Else}
        !insertmacro LABIIA_T $2 "Modelos de transcrição apagados." "Modelos de transcripción eliminados." "Transcription models deleted."
        DetailPrint "$2"
      ${EndIf}
    ${EndIf}
  ${EndIf}

  ${If} $UpdateMode <> 1
  ${AndIf} ${FileExists} "${LABIIA_R_PACKAGES}\*.*"
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "/R=" $1
    ${If} ${Errors}
      StrCpy $1 ""
    ${EndIf}
    ${If} $1 == ""
      StrCpy $1 "manter"
      ${IfNot} ${Silent}
      ${AndIf} $PassiveMode <> 1
        ; Thousands of small files: measuring them takes some seconds.
        !insertmacro LABIIA_T $2 "Verificando os pacotes do R..." "Revisando los paquetes de R..." "Checking the R packages..."
        DetailPrint "$2"
        ${GetSize} "${LABIIA_R_PACKAGES}" "/S=0M" $0 $2 $3
        !insertmacro LABIIA_T $2 "Pacotes do R$\r$\n$\r$\nOs pacotes que o labiia_quali instalou para os testes estatísticos ocupam $0 MB neste computador.$\r$\n$\r$\nApagar esses pacotes também?$\r$\n$\r$\nO R continua instalado, com os pacotes que você usa em outros programas. Seus projetos não são apagados. Se for instalar o labiia_quali de novo, responda Não para não precisar baixá-los outra vez." "Paquetes de R$\r$\n$\r$\nLos paquetes que labiia_quali instaló para las pruebas estadísticas ocupan $0 MB en esta computadora.$\r$\n$\r$\n¿Eliminar también esos paquetes?$\r$\n$\r$\nR sigue instalado, con los paquetes que usas en otros programas. Tus proyectos no se eliminan. Si vas a instalar labiia_quali de nuevo, responde No para no tener que descargarlos otra vez." "R packages$\r$\n$\r$\nThe packages labiia_quali installed for the statistical tests take up $0 MB on this computer.$\r$\n$\r$\nDelete these packages too?$\r$\n$\r$\nR stays installed, with the packages you use in other programs. Your projects are not deleted. If you are going to install labiia_quali again, answer No so you don't have to download them again."
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$2" IDNO labiia_r_packages_decided
        StrCpy $1 "apagar"
        labiia_r_packages_decided:
      ${EndIf}
    ${EndIf}
    ${If} $1 == "apagar"
      !insertmacro LABIIA_T $2 "Apagando os pacotes do R..." "Eliminando los paquetes de R..." "Deleting the R packages..."
      DetailPrint "$2"
      ; Windows' own rd removes a link to another folder without entering it;
      ; NSIS's RMDir /r would delete what is on the other side.
      nsExec::Exec '"$SYSDIR\cmd.exe" /d /s /c "rd /s /q "${LABIIA_R_PACKAGES}""'
      Pop $0
      ${If} ${FileExists} "${LABIIA_R_PACKAGES}\*.*"
        !insertmacro LABIIA_T $2 "Alguns pacotes do R não puderam ser apagados. Eles estão nesta pasta:" "Algunos paquetes de R no se pudieron eliminar. Están en esta carpeta:" "Some R packages could not be deleted. They are in this folder:"
        DetailPrint "$2 ${LABIIA_R_PACKAGES}"
        ${IfNot} ${Silent}
          MessageBox MB_OK|MB_ICONEXCLAMATION "$2$\r$\n$\r$\n${LABIIA_R_PACKAGES}"
        ${EndIf}
      ${Else}
        ; Without /r: these folders only go when nothing else is in them.
        RMDir "${LABIIA_LOCAL}\R"
        RMDir "${LABIIA_LOCAL}"
        !insertmacro LABIIA_T $2 "Pacotes do R apagados." "Paquetes de R eliminados." "R packages deleted."
        DetailPrint "$2"
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend
