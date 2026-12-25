# Distribuição MSIX para Windows x64

O pacote permite distribuir o mesmo aplicativo pela Microsoft Store. O EXE continua disponível pelo processo NSIS já adotado. Gerar o MSIX não cria uma release nem envia uma submissão. Um pacote de desenvolvimento usa identidade independente e não serve para a loja.

## Como gerar

1. No GitHub, abra Actions → MSIX → Run workflow. Um envio ao ramo `loja-microsoft` também gera o pacote de desenvolvimento, com todos os testes.
2. Escolha `dev` para ensaios ou `store` com os campos oficiais configurados. Informe a sequência numérica.
3. Aguarde todos os testes. Baixe o artefato `msix-x64-<execução>-<tentativa>` em Summary → Artifacts até trinta dias depois. Extraia o ZIP e execute `Get-FileHash *.msix -Algorithm SHA256` na pasta. Compare com o arquivo de mesmo nome acrescido de `.sha256`. O hash do ZIP do GitHub será outro. O inventário `files.sha256` cobre os arquivos de entrada. O artefato fica disponível antes dos testes de execução para diagnosticar falhas. Descarte qualquer candidato com falhas pendentes.
4. Guarde o MSIX original e o hash em conjunto. A assinatura da Store muda os bytes do pacote. Não distribua o artefato de desenvolvimento como instalador público.

Para repetir a construção fora da automação, use uma cópia limpa no Windows x64 com PowerShell 7, Git, Node 24.22.2, Rust MSVC, ferramentas de C++ e Windows SDK x64. A pasta de compilação do Cargo é descoberta pelo script. Cada execução exige pastas de saída novas para não misturar versões.

```powershell
$env:LABIIA_DATA_DIR = Join-Path $env:TEMP ([guid]::NewGuid())
npm ci
npm run build -- --no-bundle -- --locked
./scripts/msix/package.ps1 -Channel dev -Sequence 0
```

A automação usa windows-2025 padrão, Actions oficiais fixadas por commit, permissão de leitura do código e checkout sem credenciais persistidas. Os arquivos de bloqueio controlam npm e Cargo. O Node distribuído tem SHA-256 fixado em scripts/helper-node.json e conferido novamente antes de copiar. O SDK x64 mais novo presente na imagem fornece MakeAppx e SignTool. A ausência de ferramenta necessária interrompe a etapa. O ambiente hospedado muda com o tempo, inclusive Rust, SDK, WebView2 e bibliotecas do Windows. O procedimento é repetível, sem promessa de binários idênticos entre compilações. Para comparar builds, registre commit, versão da imagem, rustc, Node e SDK nos logs.

O uso do runner padrão em repositório público é gratuito nas condições atuais do GitHub. O limite geral por job hospedado é de seis horas. Este job tem limite de 90 minutos. Antes de tornar o repositório privado ou trocar o tipo de runner, reavalie cobrança, armazenamento e concorrência. Não há serviço pago, certificado comercial ou credencial da Store no fluxo.

## Decisão de empacotamento

| Alternativa | Avaliação |
|---|---|
| Tauri | A configuração Windows usa NSIS. A documentação do Tauri 2 descreve MSI e NSIS. A compilação sem bundle reaproveita o processamento de recursos e evita executar o instalador. |
| Windows SDK | Opção adotada. MakeAppx valida o manifesto, monta e extrai o pacote. A comparação de hashes detecta alterações e arquivos inesperados na extração. |
| winapp CLI | O exemplo oficial de Tauri demonstra identidade, preparação de diretório e assinatura. Aqui acrescentaria outra ferramenta ao SDK já disponível. O GeoLibre exemplifica a montagem direta de Tauri com processo auxiliar. |
| Package Support Framework | Reservado a falha reproduzível de caminho, registro ou escrita. Nenhuma correção genérica de acesso foi introduzida. |

O manifesto usa Windows.Desktop, x64, mínimo 10.0.19041.0 e MaxVersionTested 10.0.26100.0 como alvo de compatibilidade do esquema. A matriz de Windows 10 e 11 ainda requer ensaios. Windows.FullTrustApplication com runFullTrust mantém o modelo Win32 de processos e acesso aos arquivos do usuário. A capacidade exige justificativa na submissão e não concede elevação administrativa. O aplicativo abre arquivos externos, inicia o Node e chama Rscript. Registra .qdpx e .qdc sem forçar o aplicativo padrão. Os ícones ficam em scripts/msix/Assets, nos tamanhos que o Windows pede para cada escala de tela, com fundo transparente. icons.py os refaz a partir de graphic_files. O script gera resources.pri, o índice que leva o Windows ao tamanho certo, sem divisão por escala, porque o pacote é um só.

## O que entra no pacote

- O executável principal compilado pelo Tauri, com interface React/Vite incorporada, e o Node x64 renomeado para labiia-node.exe. A pasta helper vai inteira: o ajudante, o preparo do corpus, o reconhecimento de texto e o conector das análises feitas por aplicativos de IA. O script para se faltar uma dessas partes.
- O projeto de exemplo, em example, conferido por SHA-256 contra resources/example/manifest.json.
- Recursos rastreados de resources/lexical e resources/ai nas pastas lexical e ai, sem o diretório de testes do método e sem .gitignore. Revise a lista de extensões e a estrutura de recursos sempre que alterar tauri.conf.json. Não copie toda a pasta de compilação.
- LICENSE, THIRD-PARTY-LICENSES.txt, créditos léxicos e licença do método. Os scripts NSIS e o instalador de R não são executados pelo pacote. Não entram projetos, preferências, credenciais, certificados, compiladores, bibliotecas locais de R ou ferramentas de desenvolvimento.
- WebView2 Evergreen é necessário para a interface. Verifique sua presença em máquinas limpas, especialmente instalações antigas do Windows 10. Não há bootstrapper NSIS no MSIX. A ausência do runtime ou de DLLs externas em um equipamento suportado deve ser resolvida antes da publicação.

## Identidade e atualizações

No produto MSIX do Partner Center, abra Product management → Product identity. Em Settings → Secrets and variables → Actions → Variables do GitHub, cadastre os valores textuais exatos, incluindo CN= quando presente. São identificadores públicos do manifesto.

| Partner Center | Variável no GitHub | Parâmetro de ambiente no script |
|---|---|---|
| Package/Identity/Name | MSIX_IDENTITY_NAME | STORE_NAME |
| Package/Identity/Publisher | MSIX_PUBLISHER | STORE_PUBLISHER |
| Package/Properties/PublisherDisplayName | MSIX_PUBLISHER_DISPLAY_NAME | STORE_DISPLAY |

O modo store interrompe a montagem se faltarem campos. Só o Partner Center pode confirmar a correspondência definitiva. O nome de exibição previsto é labiia_quali. Confira a reserva antes de enviar. Registre separadamente Package Family Name e Store ID do novo produto para suporte e links. Nenhum deles substitui Name ou Publisher. Não reutilize o identificador do cadastro EXE.

A versão vem de package.json. Mantenha src-tauri/Cargo.toml em sincronia. Para A.B.C, o MSIX usa (A+1).B.(200×C+faixa+sequência).0. O primeiro campo começa acima de zero e o quarto fica reservado à Store. A faixa vale 0 com sufixo de pré-lançamento e 100 na versão estável. Metadados após + não incrementam a versão. A sequência de 0 a 99 deve crescer entre pacotes publicados da mesma faixa, inclusive entre sufixos distintos. Não derive a ordem da grafia de beta ou rc. Uma reconstrução com os mesmos parâmetros dá a mesma versão. Antes do envio compare com o maior número já aceito, inclusive em voos de teste. Avance a versão de origem ao esgotar a sequência. Limites aceitos de A, B e C são 65534, 65535 e 326.

| Origem | Sequência | MSIX |
|---|---|---|
| 0.4.0-teste-ia | 0 | 1.4.0.0 |
| 0.4.2-rc.1 | 99 | 1.4.499.0 |
| 0.4.2 | 0 | 1.4.500.0 |
| 0.4.2 | 1 | 1.4.501.0 |
| 0.4.3-dev | 0 | 1.4.600.0 |

Em versões futuras, depois de aprovada a integração, um job com `uses: ./.github/workflows/msix.yml`, `permissions: { contents: read }` e `with: { channel: store, sequence: '0' }` pode usar o mesmo commit da release. Não repasse segredos. Mantenha a submissão separada. UPDATES_ENABLED está desativado em Rust e na interface. Antes de habilitar atualização externa no EXE, preserve essa desativação nas compilações da Store. A atualização da loja usa o mesmo produto e identidade com versão maior.

## Compatibilidade e limites

A interface envia comandos ao Rust. O ajudante recebe diretórios absolutos de recursos e dados e troca mensagens JSON pelo canal de entrada e saída do processo. O worker prepara o corpus. Quando necessário o ajudante chama Rscript. A versão pública auditada usa Tauri 2.12.5, CLI 2.12.4, React 18.3.1, Vite 8.3.8 e Node auxiliar 24.22.2. Consulte Cargo.lock, package-lock.json e scripts/helper-node.json em cada atualização.

| Componente | Comportamento e cuidado de manutenção |
|---|---|
| Projetos e preferências | O projeto externo .qdpx é um arquivo com conteúdo estruturado e resultados léxicos. Livros de códigos usam .qdc. As preferências e arquivos recentes são JSON em %APPDATA%\labiia_quali. Não foi identificado servidor de banco de dados necessário ao projeto. Testes devem usar LABIIA_DATA_DIR temporário e cópias. |
| Processamento | helper.rs procura o Node junto do executável. O código remove o prefixo de caminho longo incompatível com R. Os recursos são lidos na pasta do aplicativo. A preparação usa lexical-cache-v2 na área do usuário. As execuções escrevem no diretório temporário labiia-lexical. Não se identificou necessidade de gravar ao lado do EXE nesses fluxos. |
| R | O EXE oferece R 4.6.1 verificado por hash se não achar R 4.5 ou mais novo. No MSIX use o botão de download do painel de R se necessário. Escolha Rscript.exe nas preferências ou use a busca automática por ambiente, registro HKCU/HKLM e pastas do sistema e do usuário. O caminho configurado inválido requer correção. Teste a conta comum com e sem R. |
| Pacotes científicos | O painel instala dependências do CRAN em %LOCALAPPDATA%\labiia_quali\R\library\<maior.menor>. O ajudante define R_LIBS_USER e LABIIA_R_LIBS e prepara scripts temporários. Bibliotecas com DLLs devem corresponder ao R e à arquitetura. O arquivo build/installer/r_packages.txt vem de LEXICAL_R_PACKAGES em src/renderer/models/lexical-api.ts. As versões transitivas do CRAN não ficam congeladas no MSIX. Registre sessionInfo() para replicar análises. |
| IA | O cofre usa keyring e o Gerenciador de Credenciais do Windows. As pastas de trabalho estão em ia-analises nos dados do usuário. Há provedores HTTP para OpenAI, ChatGPT, Anthropic, Gemini, OpenRouter e OpenCode Go. Este último usa a API remota. Ollama usa o endereço configurado e /api/chat. Nenhum desses serviços é instalado. A integração com Claude Desktop grava o nome fixo do programa com --mcp (veja abaixo). A auditoria dessa base não confirmou dependência de um executável OpenCode no PATH. |
| Ferramentas externas | A conversão de documentos pode usar Word por PowerShell ou LibreOffice. Verifique os dois caminhos quando aplicáveis. Não confiar no diretório de trabalho do processo para localizar recursos ou gravar resultados. |

Os 20 pacotes diretos da base são ape, ca, cluster, fmsb, ggplot2, ggwordcloud, igraph, intergraph, irlba, jsonlite, Matrix, network, png, RColorBrewer, slam, sna, syuzhet, textometry, topicmodels e wordcloud. Bigramas e trigramas não exigem R. Nuvem de palavras, classificação hierárquica, similitude, emoções e LDA dependem de conjuntos diferentes da lista.

### O que muda na versão da loja

As regras ficam em src-tauri/src/labiia/package.rs. Fora do pacote, nada muda.

- **Outros programas não abrem a pasta do pacote, e o nome dela muda a cada versão.** O Windows oferece um nome fixo, `%LOCALAPPDATA%\Microsoft\WindowsApps\labiia_quali.exe`. É ele que entra nas configurações do Claude Desktop, do Claude Code, do Codex e do Antigravity, e continua valendo depois de uma atualização. Se a pessoa o desligar em Aliases de execução do aplicativo, a tela da Assistência de IA explica como religar.
- **As análises feitas pelo Claude Code e pelo Antigravity** chamam `labiia_quali.exe --agent-steps`, que inicia o Node do pacote por eles. A pasta de cada conversa fica na pasta temporária, que o Windows não isola.
- **Um arquivo novo em AppData fica escondido dos outros programas.** Por isso, a conexão com o Claude Desktop escreve no próprio arquivo de configurações dele e, se esse arquivo não existir, pede que a pessoa o crie no Claude, em vez de dizer que conectou.
- **As pastas de registros e de pontos de restauração** abrem no Explorador pelo endereço verdadeiro.
- **Contribuição por Pix** não aparece (Preferências e menu Ajuda): a política 10.8.2 só aceita doações por um serviço de pagamento reconhecido. A janela sabe que veio da loja por `window.__LABIIA_STORE__`.
- **Conteúdo escrito por IA:** a política 11.16 pede um meio de relatar conteúdo inadequado, aviso na descrição e indicação no envio. O botão fica nas telas de IA de todas as versões.
- **WebView2:** o pacote não o instala, e a loja ignora a dependência declarada no manifesto. Sem ele, o programa explica o que falta e onde baixar.
- **Preferências, biblioteca de pacotes do R e análises guardadas** criadas pelo pacote ficam na área privada dele e somem ao desinstalar. Num computador que já teve a versão EXE, o Windows deixa o pacote ler o que ela gravou em AppData; não conte com isso como migração. Os projetos ficam onde a pessoa os salvou.

## Ensaios antes de distribuir

O fluxo extrai o pacote em um caminho com espaço e acento. O diagnóstico testa dados, temporários e recursos. Quando encontra R adequado verifica stats e graphics e faz um cálculo. A etapa científica envia uma inicialização MCP e verifica exportação CSV de bigramas e trigramas em um corpus sintético. A inicialização gráfica procura uma janela em até 45 segundos. Um handle de janela não comprova renderização ou interação. Os testes de código Rust e Vitest complementam o ensaio do binário.

Apenas em dev no runner descartável, install-test.ps1 cria uma chave não exportável, assina uma cópia com SignTool SHA-256 e confia no certificado público em TrustedPeople para o ensaio. Verifica a assinatura e o registro, abre um projeto QDPX sintético e confere a janela e o processo Node iniciado pelo aplicativo. Depois, outside.mjs usa o pacote como os aplicativos de IA o usam: chama as etapas e o conector pelo nome fixo, instala pacotes do R pelo próprio programa e roda a nuvem de palavras e a CHD, conecta e desconecta um Claude Desktop inventado e confere que as outras configurações não mudaram. Por fim, remove o pacote. Com WACK disponível, passa a cópia assinada ao kit por -appxpackagepath e exige saída zero e OVERALL_RESULT igual a PASS. O artefato wack guarda o XML e o console separadamente. Confira também os testes opcionais no XML. Blocked executables pode sinalizar CreateProcessW e ShellExecute, usados para iniciar processos externos. Documente essas chamadas na submissão. A limpeza final remove a instalação de teste e a confiança temporária. O pacote original enviado aos artefatos permanece sem assinatura. O Windows Server do runner pode não permitir implantação, sessão interativa ou execução do kit. Abrir o executável registrado com um projeto não comprova ativação pelo menu Iniciar. Não execute o script de confiança no computador pessoal.

Para uma decisão de publicação, use máquina virtual Windows 10/11 x64 descartável e conta padrão. Com autorização para essa máquina de teste, use uma cópia dev assinada por certificado temporário cujo Subject seja igual ao Publisher. Confie somente no certificado público na máquina descartável. Use o Windows App Certification Kit pelo menu, selecione a validação de aplicativo da Store, escolha o pacote instalado e guarde o XML. A assinatura da Store é independente. Verifique também uma distribuição privada de teste da Store quando autorizada.

1. Registre o estado inicial e instale sem alterar a instalação EXE. Abra pelo menu Iniciar, confirme que a interface carrega e registre o diagnóstico do programa. Teste também uma máquina sem R e uma com o runtime WebView2 ausente. Registre falhas de dependência.
2. Com dados inventados, crie um projeto externo, importe texto, PDF e livro de códigos, codifique, exporte e reabra. Confira número e conteúdo das codificações. Abra cópias de projetos antigos por associação, teste salvamento, recuperação e acesso a uma pasta sem permissão. Verifique que o original ficou intacto.
3. Teste descoberta automática e caminho manual de R com espaços e acentos, instalação de pacotes, falta de rede e cancelamento. Rode as análises no mesmo corpus no EXE e no MSIX, compare tabelas, figuras e resultados reabertos no projeto. Examine temporários, permissões e cache.
4. Use contas e dados de teste para verificar Ollama local, chamadas remotas autorizadas, retorno de autenticação, revogação e persistência das credenciais. No Claude Desktop verifique criação e leitura da configuração, inicialização MCP e acesso ao projeto. Verifique se o diagnóstico evita expor segredos.
5. Atualize para uma sequência maior com a mesma identidade. Repita a abertura, a conexão MCP e a leitura dos dados. Desinstale e confirme preservação dos projetos externos, funcionamento do EXE e remoção do registro MSIX. Registre qualquer perda de estado privado e revise a orientação ao usuário.

## Partner Center

1. Preserve o produto Win32 recusado. Guarde as descrições em português e inglês, capturas originais, ícones, categorias, política de privacidade, suporte, classificação e relatório. Não há garantia documentada de conversão direta para este cadastro rejeitado. Consulte o suporte do Partner Center sobre transferência ou liberação do nome se a reserva estiver ocupada. Não exclua o cadastro nem libere o nome por tentativa. O gerenciamento de nomes permite consultar a reserva e adicionar nomes alternativos.
2. Após autorização, escolha o fluxo de aplicativo MSIX no espaço Apps and games. Se a conta exigir um produto separado, reserve o nome disponível e obtenha os três campos de identidade do produto correto. Se houver bloqueio, resolva a reserva com o suporte antes de prosseguir. Não presuma reaproveitamento do Store ID.
3. Gere o pacote store e confira identidade, publicador, nome de exibição, arquitetura e versão no manifesto extraído. Crie a submissão e envie em Packages o .msix original, sem certificado de teste. A Microsoft aceita pacote individual e aplica a assinatura da Store. Isso não assina o instalador EXE externo. Não envie PFX, chave privada ou o ZIP dos artefatos.
4. Em Pricing and availability escolha Free e todos os mercados elegíveis desejados. Confira restrições locais e opções para novos mercados. Em Store listings configure português do Brasil e inglês. Reutilize os textos e as imagens que correspondam à versão atual, ajustando instruções do instalador. Declare logo no início as dependências necessárias, inclusive o R para análises específicas, WebView2 e serviços opcionais de IA com suas condições e custos. Informe o tratamento de dados e o envio a provedores externos.
5. Complete propriedades, classificação etária, privacidade e dados de suporte. Em notas para a certificação explique runFullTrust, leitura e gravação de projetos, processos Node e R, caminho para testar sem credenciais e como reproduzir os recursos opcionais. Revise alertas, selecione publicação controlada quando disponível e envie somente com autorização. Aguarde certificação. Assinatura não garante aprovação.
6. Para cada atualização gere um pacote de identidade idêntica e versão superior, confirme a preservação dos dados e repita a submissão no mesmo produto. A Store distribui as atualizações conforme as configurações do usuário e da organização. A automação de publicação com a CLI da Microsoft exigiria acesso ao Partner Center e uma decisão separada.

## Licenças e reaproveitamento

Conserve EUPL-1.2, créditos do Magnolia, avisos do Node e dependências, atribuição do método CC BY 4.0 e resources/lexical/README.md. As fontes do IRaMuTeQ e do labiia_lex incluem componentes GPL, o YAKE tem elementos LGPL e o Snowball usa BSD. Disponibilize o código-fonte correspondente da versão distribuída, alterações, instruções de construção e textos de licenças aplicáveis. O OpLexicon está sob a CC BY-NC-SA 2.5 BR, segundo https://github.com/brolesi/oplexicon, que cita a página original da PUCRS: a distribuição precisa continuar gratuita e com o crédito. Confira a cadeia de direitos dos dicionários antes de distribuir pela loja. A indicação de origem no README não basta para concluir a análise de direitos. R e pacotes CRAN ficam fora do MSIX. Incorporá-los futuramente exige nova revisão de GPL, licenças individuais, código-fonte correspondente e bibliotecas nativas. Esta revisão técnica não constitui liberação jurídica.

No labiia_lex reaproveite os controles de versão, montagem limpa, MakeAppx, hashes, isolamento e remoção de teste. Faça inventário próprio de executáveis, recursos, R, DLLs, licenças e diretórios graváveis. Use identidade própria e teste a paridade científica antes de habilitar o canal.

## Fontes técnicas

- Visão geral do MSIX — https://learn.microsoft.com/en-us/windows/msix/
- Windows SDK e MakeAppx — https://learn.microsoft.com/en-us/windows/msix/package/create-app-package-with-makeappx-tool
- Manifesto Win32 e capacidade restrita — https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-manual-conversion
- Arquivos, registro e isolamento — https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes
- Processos e contêiner — https://learn.microsoft.com/en-us/windows/msix/msix-containerization-overview
- Package Support Framework — https://learn.microsoft.com/en-us/windows/msix/psf/package-support-framework
- SignTool e assinatura da Store — https://learn.microsoft.com/en-us/windows/msix/package/sign-msix-package-guide
- Windows App Certification Kit — https://learn.microsoft.com/en-us/windows/uwp/debug-test-perf/windows-app-certification-kit
- Publicação — https://learn.microsoft.com/en-us/windows/apps/publish/
- Políticas — https://learn.microsoft.com/en-us/windows/apps/publish/store-policies
- Identidade — https://learn.microsoft.com/en-us/windows/apps/publish/view-app-identity-details
- Reservas EXE — https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/msi/manage-app-name-reservations
- Discussão sobre tipos de cadastro, sem garantia de transferência — https://learn.microsoft.com/en-us/answers/questions/5759723/how-to-change-app-type-from-exe-msi-to-msix
- Requisitos — https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements
- Versões — https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/package-version-numbering?pivots=store-installer-msix
- Submissão — https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/create-app-submission
- Listagem — https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info
- Preço e mercados — https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/price-and-availability?pivots=store-installer-msix
- Automação opcional — https://learn.microsoft.com/en-us/windows/apps/publish/msstore-dev-cli/github-actions?tabs=msix
- Execução manual — https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow
- Gratuidade — https://docs.github.com/en/actions/concepts/billing-and-usage
- Limites — https://docs.github.com/en/actions/reference/limits
- Instaladores do Tauri — https://v2.tauri.app/distribute/windows-installer/
- Exemplo oficial Tauri — https://github.com/microsoft/winappCli/blob/main/samples/tauri-app/README.md
- GeoLibre com auxiliar externo — https://github.com/opengeos/GeoLibre/blob/main/packaging/msix/README.md
- GIMP com geração independente de EXE e MSIX — https://gitlab.gnome.org/GNOME/gimp/-/blob/master/.gitlab-ci.yml
- Empacotamento do GIMP — https://gitlab.gnome.org/GNOME/gimp/-/tree/master/build/windows/store
- Licenças do R — https://www.r-project.org/Licenses/
