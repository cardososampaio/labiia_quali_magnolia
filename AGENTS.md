# AGENTS.md: instruções para agentes de código

O labiia_quali é um programa de análise qualitativa de dados para Windows, Mac (chip Apple e Intel) e Linux, em português do Brasil, espanhol e inglês. Ele deriva do [Magnolia](https://github.com/caledavis/Magnolia), de Cale Davis, e incorpora as análises léxicas do labiia_lex. Roda sobre a base do Magnolia 2.2:

- **Tauri e Rust:** janelas, leitura e gravação de projetos e livros de códigos;
- **React e TypeScript:** a interface;
- **Ajudante Node embutido:** executa o motor das análises léxicas, que chama o R.

## Quem pede as mudanças

O responsável pelo produto não programa.

- Responda em português do Brasil simples, começando pelo resultado que a pessoa vai ver no programa.
- Diga o que foi verificado e o que não foi.
- Antes de mudanças grandes ou com mais de uma interpretação possível, confirme o entendimento.

## Comandos

```bash
npm ci                      # dependências
npm run prepare:helper      # baixa o Node do ajudante (versão fixa, SHA-256 conferido) e empacota o ajudante
npm run dev                 # abre o programa em modo de desenvolvimento
npm run typecheck           # tipos da interface e do ajudante
npx vitest run              # testes da interface e do motor léxico
cargo test --workspace      # testes do Rust (projetos, livro de códigos, resultados léxicos)
node scripts/manual-shots/run.mjs   # refaz as telas do manual nos três idiomas, com projetos inventados
node scripts/manual-site/build.mjs  # monta o manual publicado (out/manual), nos três idiomas, e confere links e imagens
node scripts/mcp-check/run.mjs      # testa a conexão MCP com processos reais (conector, janela, projeto inventado)
npm run build               # instalador em <pasta de compilação>/release/bundle/nsis/labiia_quali_<versão>_x64-setup.exe (o executável é labiia_quali.exe)
```

`test/helper/parity.local.test.ts` só roda com `PARITY_DIR` definido. Ele compara as 12 análises da 0.1 com outra versão; veja o cabeçalho do arquivo. `test/helper/network-text.parity.local.test.ts` compara a Rede textual com o labiia_lex (`NET_PARITY_*`, ver o cabeçalho).

**Pasta de compilação.** Nesta máquina, o Rust compila em `C:\Users\cardo\AppData\Local\labiia-quali-build\target`. A configuração está em `.cargo/config.toml`, que não vai para o git. O motivo: a proteção contra ransomware do antivírus impede que o script de compilação do Tauri sobrescreva arquivos dentro da Área de Trabalho.

**Agente rodando dentro do aplicativo Claude.** Tudo o que o agente grava em `AppData` vai para `AppData\Local\Packages\Claude_...\LocalCache`. Por isso o instalador gerado fica lá, e uma instalação feita pelo agente não é real. Copie o instalador para `instalador/` na pasta do projeto, que fica fora do git, e peça à pessoa que instale.

## Onde fica cada coisa

| Parte | Pasta |
|---|---|
| O que é só do labiia_quali no Rust (pasta de dados, ajudante, análises léxicas, livro de códigos de documentos, confirmação ao fechar, termos) | `src-tauri/src/labiia/` |
| Resultados léxicos dentro do `.qdpx` (`labiia-lexical/<análise>/<arquivo>`) | `crates/magnolia-core/src/qdpx/labiia_lexical.rs` |
| Leitura de livro de códigos em Word, ODT, RTF e Markdown | `crates/magnolia-core/src/qdpx/codebook_outline/` |
| Ajudante Node: protocolo, métodos, pastas | `src/helper/` |
| Motor das análises léxicas (sem mudança de lógica em relação à 0.1) | `src/helper/lexical/` |
| Preparar corpus (plurais, variantes, equivalências, expressões), em Rust | `crates/labiia-prep/`, `src-tauri/src/labiia/corpus_prep.rs`, `components/Lexical/CorpusPreparationDialog.tsx` |
| Ponte da interface com as análises (`window.api.lexical`) | `src/renderer/labiia/lexical-bridge.ts` |
| Faixa, botão com menu, tema Windows, termos, configurações | `src/renderer/labiia/` |
| Telas das análises léxicas | `src/renderer/components/Lexical/` |
| Histórico dos códigos (registro, janela, exportação; no `.qdpx` em `labiia-codigos/historico.json`) | `src/renderer/labiia/code-history-*.ts`, `CodeHistoryDialog.tsx`, `crates/magnolia-core/src/qdpx/labiia_code_history.rs` |
| Pré-visualização do livro de códigos | `src/renderer/components/Codebook/CodebookOutlineDialog.tsx`, `src/renderer/utils/codebook-outline.ts` |
| Iniciar, barra de status, codificação rápida, seleção manual | `components/Toolbar/StartMenu.tsx`, `components/StatusBar.tsx`, `components/QuickCoding/`, `components/ItemPicker/` |
| Tela inicial: projetos, rede de palavras (posições calculadas pelo tamanho da tela; animação só com transform e opacity) | `components/Welcome/`, `src/renderer/labiia/welcome.css` |
| Traduções | `src/renderer/locales/en.json`, `pt-BR.json` e `es.json` (chaves `labiia.*` são nossas); sobreposição de termos em `src/renderer/locales/labiia/` |
| Dicionários, léxicos e scripts R | `resources/lexical/` |
| Instalador: etapa do R | `src-tauri/windows/hooks.nsh`, `build/installer/` |
| Manual do usuário: português (base), espanhol e inglês; montagem do site | `manuais/`, `manuais/es/`, `manuais/en/`, `scripts/manual-site/` |
| Conexão MCP com aplicativos de IA: cadastro no Claude Desktop, no Claude Code, no ChatGPT/Codex e no Antigravity, tela única da Assistência de IA, registro do conector | `src-tauri/src/mcp.rs` (Magnolia), `src-tauri/src/labiia/mcp_setup.rs`, `mcp_claude_code.rs`, `mcp_codex.rs`, `mcp_antigravity.rs`, `src/renderer/labiia/AiConnectionPanel.tsx`, `scripts/mcp-check/` |
| Análises feitas por aplicativos de IA: fila de etapas, ferramentas, conversas em segundo plano (Claude Code e Antigravity), ponte MCP delas | `src/helper/ai/hosted/`, `src/helper/agent-steps.ts`, `src/helper/ai/providers/hosted.ts`; onde estão os aplicativos em `src-tauri/src/labiia/ai/agents.rs` |
| Análise pedida no aplicativo conectado: início, etapas, pedidos prontos | `src/renderer/labiia/ai/app-analysis.ts`, `src-tauri/src/labiia/ai/steps.rs`, `src-tauri/src/labiia/mcp_prompts.rs`, `mcp_converse.rs`, `src/renderer/utils/ai/tool-specs.json` |
| Análise temática rápida (Profundidade: Rápida): passos, relatório e método próprio | `src/helper/ai/atr-conduzida/rapida.ts`, `resources/ai/analise-tematica-rapida`, `-es` e `-en` |
| Teoria fundamentada (`tf`) e Análise do discurso (`ad`): opções, passos, relatório, caderno e método próprio | `src/helper/ai/metodos/` (`comum.ts` traz a força das afirmações, a contestação e o que é preciso para repetir), `resources/ai/teoria-fundamentada` e `resources/ai/analise-discurso`, `-es` e `-en` |
| Idioma das análises com IA: textos por idioma, método traduzido, auditoria | `src/helper/ai/idioma.ts`, `idioma-motor.ts`, `src/helper/ai/textos/`, `resources/ai/analise-tematica-reflexiva-es` e `-en`, `crates/labiia-atr/src/auditar/idioma.rs`, `src/renderer/labiia/ai/analysis-language.ts` |
| Fechar sem salvar: cópia do último salvamento feito pela pessoa | `src-tauri/src/labiia/last_saved.rs`, `close.rs`, `src/renderer/labiia/last-saved.ts` |
| Desfazer a última codificação de um código | `src/renderer/labiia/undo-last-coding.ts`, `UndoLastCodingItem.tsx` |
| Títulos e rótulos das análises léxicas por idioma do corpus | `src/helper/lexical/labels.ts` |
| Requisições aos serviços de IA nunca seguem redirecionamentos | `src/helper/ai/providers/no-redirect.ts` |
| Dados do projeto que só o labiia_quali tem (casos, fichas, relações, linha do tempo), gravados em `labiia-*` no `.qdpx`, e a proteção contra abertura para edição em versão antiga | `crates/magnolia-core/src/qdpx/labiia_state.rs`, `src/renderer/labiia/state/` |
| Códigos de sistema (casos e fichas guardados como códigos): o que cada tela e análise deixa de ver | `src/renderer/labiia/system-codes/` |
| Características e atributos de documentos, respondentes e casos; limpeza ao apagar ou fundir código | `src/renderer/labiia/attributes/` |
| Mesclar projetos: árvore de códigos, codificações e dados do labiia_quali | `src/renderer/labiia/merge/` |
| Unidades de texto para as análises (documento, respondente, caso, código) e de contexto (parágrafo, frase) | `src/renderer/labiia/units/` |
| Tabelas (resultados de consulta, concordância, grade de atributos): colunas e estado, desenho só das linhas à vista, exportação | `src/renderer/labiia/tables/`, `crates/labiia-tables/` (Excel e CSV), `crates/labiia-docx/` (Word), `src-tauri/src/labiia/tables.rs` |
| Busca de texto: curinga, expressão regular (re2js), sem acentos, todas as flexões | `src/renderer/labiia/text-match/`, `src/helper/word-forms.ts`, `irregular-forms.ts` |
| Importar planilhas e corpus do IRaMuTeQ; exportar corpus | `src/renderer/labiia/tabular-import/`, `crates/labiia-sheets/`, `src-tauri/src/labiia/sheets.rs`, `corpus_export.rs` |
| Grade de atributos e atualização por planilha; marcar como lido | `src/renderer/labiia/attributes/attribute-*`, `AttributeGrid.tsx`, `src/renderer/labiia/reading/` |
| Agrupamento por codificação | `crates/labiia-analysis/`, `src-tauri/src/labiia/clustering.rs`, `src/renderer/labiia/clustering/`, `src/renderer/labiia/coding-units/` |
| Casos e falantes: reconhecer quem fala, diálogo, painel, nomes no leitor, a regra de quem fala onde, filtro e colunas de casos, linhas de casos na Matriz de estrutura (`matrix-*.ts`) | `src/renderer/labiia/cases/` |
| Memo do código, dividir em subcódigos e repetir codificação | `src/renderer/labiia/code-tools/`, `split-code/`, `repeat-coding/`; o `<NoteRef>` dos memos no `.qdpx` em `crates/magnolia-core/src/qdpx/labiia_code_memos.rs` |
| Relações entre códigos, casos e atributos, e o mapa que as mostra | `src/renderer/labiia/links/`; `<Link>` no `.qdpx` em `crates/magnolia-core/src/qdpx/labiia_links.rs` |
| Fichas: tipos, formulário, evidências, painel, tabela, cópia para característica e item do relatório | `src/renderer/labiia/records/`, `components/Analysis/report-records.ts`, `AddRecordTable.tsx` |
| Resolver divergências, concordância sobre atributos e codificadores montados em memória (IA como codificador) | `src/renderer/labiia/agreement/`, `ai/virtual-coder.ts` |
| Histórico em linha do tempo e pontos de restauração | `src/renderer/labiia/history/`, `snapshots/`, `src-tauri/src/labiia/snapshots.rs` |
| Códigos novos por documento | `src/renderer/labiia/new-codes/` |
| Análise por dicionário: busca das palavras (`words.ts`), o que é lido (`reading.ts`), contagens e revisão (`run.ts`), importação e codificação em lote. O projeto guarda só o dicionário, as opções e a revisão; as contagens são refeitas ao abrir | `src/renderer/labiia/dictionary/` |
| Código sensível, mascaramento do que sai e relatório de transparência | `src/renderer/labiia/redaction/`, `transparency/` |
| IA: o que vai no envio, "Ver o que será enviado" e Preencher com IA | `src/renderer/labiia/ai/outgoing.ts`, `send-preview.ts`, `fill-run.ts`, `fill-prompts.ts` |
| Editar texto importado | `src/renderer/labiia/text-edit/` |
| Reconhecer texto (OCR) | `src/renderer/labiia/ocr/`, `src-tauri/src/labiia/ocr.rs`; leitor opcional para páginas difíceis (PaddleOCR, baixado e removido em Ajuda → Leitor de OCR): `src-tauri/src/labiia/ocr_extra.rs` (endereços e conferência dos modelos), `crates/labiia-ocr/` (endireitar, ler e juntar com o Tesseract; `examples/read.rs` lê uma imagem pela linha de comando) |
| Transcrição automática (modelos de fala, vozes, legendas) | `src/renderer/labiia/transcription/`, `src/helper/transcription/`, `crates/labiia-fala/` (leitor do modelo pequeno, compilado por `scripts/build-speech-addon.mjs`), `crates/tinyasr/` (cópia do tinyasr com mudanças nossas; o `README.md` da pasta diz quais e como trazer outra versão), `src-tauri/src/labiia/speech.rs`, `awake.rs` (não deixa o computador entrar em espera enquanto transcreve nem deixa o Windows pôr a leitura em modo de eficiência, que a torna várias vezes mais lenta); catálogo dos modelos em `speech_models.rs` (os médios e grandes gerados por `benchmark-asr/scripts/catalogo.py`, o pequeno escrito à mão); biblioteca nativa em `scripts/asr-runtime.json` |
| Termos parecidos (dicionários de sinônimos) | `src/renderer/labiia/similar-terms/`, `src/helper/similar-terms.ts`, `resources/lexical/synonyms/`, `scripts/build-synonyms.mjs` |
| Tutorial guiado (Ajuda): paradas, cenas animadas, abertura e encerramento, convite da primeira vez. Parada nova pede texto nos três idiomas e uma cena; botão da faixa que mudar de `id` precisa mudar em `stops.ts` | `src/renderer/labiia/tour/` |
| Projeto de exemplo: tela, cópia para Documentos e baixa da versão com mídia; montagem do projeto pelo próprio programa | `src/renderer/labiia/example-project/`, `src-tauri/src/labiia/example_project.rs`, `resources/example/manifest.json`, `scripts/fetch-example.mjs`, `scripts/example-project/` |
| Diagnóstico do programa (registro de erros, causa de fechamento, verificações, relatório) | `src-tauri/src/labiia/diagnostics.rs`, `src/helper/diagnostics.ts`, `src/renderer/labiia/Diagnostics.tsx`, `diagnostics-report.ts` |
| Versão para Mac: configuração, ícones, Node do ajudante | `src-tauri/tauri.macos.conf.json`, `src-tauri/icons/*.icns`, `scripts/helper-node.json` |
| Versão para Linux: configuração, tipos de arquivo, bibliotecas do sistema para o que o programa abre | `src-tauri/tauri.linux.conf.json`, `src-tauri/linux/`, `src-tauri/src/labiia/system_env.rs` |
| Compilação e testes do Linux no GitHub | `.github/workflows/linux.yml` |
| Testes nos Macs do GitHub: corpus de teste, teste na tela, comparação Mac × Windows | `.github/workflows/mac.yml`, `scripts/mac-check/` |
| Problemas confirmados que ficaram para uma versão futura | `docs/backlog.md` |
| Instalador do Windows testado num computador limpo do GitHub (instalar, abrir, atualizar, desinstalar) | `.github/workflows/windows-installer.yml`, `scripts/windows-check/` |
| Testes | `test/renderer/`, `test/helper/`, `crates/magnolia-core/tests/` |

## Regras do projeto

### Arquivos do Magnolia
- O que é nosso fica em arquivos próprios (`labiia/`, `helper/`, `Lexical/`, `ItemPicker/` e outros).
- Nos arquivos do Magnolia entram só chamadas curtas, marcadas com um comentário `labiia_quali:`. Assim, as próximas versões do Magnolia entram com pouco conflito.

### Textos da tela
- Todo texto visível passa por `t('chave.pontuada')`. As chaves novas ficam sob `labiia.*` em `en.json`, `pt-BR.json` e `es.json`; a do Rust fica sob `native.labiia.*`.
- Depois de mudar `en.json`, rode `npm run i18n:sync`. Os testes `i18n-hardcoded` e `i18n-catalogues` falham com texto fora de `t()` ou com chave faltando.
- Texto calculado ao carregar um módulo sai em inglês, porque o idioma só fica pronto depois. Nesses casos, use um *getter*, como em `lexical-catalog.ts` e `credits.ts`.

### Idiomas
- **Idioma inicial:** computador em português abre em português; em espanhol, em espanhol; em qualquer outro, em inglês. Quem já tinha preferências salvas sem idioma continua em português.
- **Espanhol:** latino-americano, com "tú". Os termos estão em `src/renderer/locales/GLOSSARY.md`.
- **Figuras e tabelas léxicas** seguem o idioma do corpus, não o da interface.
- **Análises com IA:** o idioma da interface na criação fica gravado na análise (`RunSpec.language`); sem idioma gravado, é português.
  - O texto em português, dentro de `tx()`, é a chave da tradução. Ao mudar um texto, mude a chave em `textos/es.ts` e `textos/en.ts`; o teste `ai-languages.test.ts` diz o que falta.
  - Valores de listas fechadas ficam gravados em português e aparecem traduzidos com `tv()`. Nomes de campos e de arquivos não mudam.
  - Citações nunca são traduzidas.
  - O método em português (`resources/ai/analise-tematica-reflexiva`) não é editado aqui. Ao trazer uma versão nova dele, atualize as duas traduções e `textos/secoes.ts`.
- **Manual:** mudou uma página em português, mude as mesmas em `manuais/es` e `manuais/en`, com os nomes exatos da tela em cada idioma.

### Nomes que mudaram
- O que o Magnolia chama de *Tags* aparece como **Características**, e *Categories* aparece como **Atributos**. No código, os nomes internos continuam `tag` e `category`.
- Essa troca não edita os catálogos do Magnolia. Ela fica em `src/renderer/locales/labiia/*.json`, aplicada por cima na interface (`labiia/terms.ts`) e nos menus (`src-tauri/src/labiia/terms.rs`).
- O teste `labiia-terms.test.ts` avisa quando uma versão nova do Magnolia muda uma frase sobreposta.
- "Magnolia" vira "labiia_quali" quando é o nome do programa e continua "Magnolia" nos créditos.

### Códigos de sistema
- Quem lê os códigos ou as codificações do projeto usa `analyticCodes` e `analyticSelections`, para que casos e fichas não apareçam como códigos da pesquisa.
- O teste `system-codes-leak.test.ts` acusa um arquivo novo que leia os códigos sem esse filtro. Quem precisa ver todos (gravar, mesclar, desfazer) entra na lista de exceções do teste, com o motivo.
- Toda análise recebe os dados por `applySurveyCellScope` (o filtro de documentos) e `columnData` (cada coluna), que já cortam o texto pelos casos. Uma análise que leia os documentos por outro caminho ignora o filtro Caso e as colunas de casos.

### Análises léxicas
- **Motor:** não mude a lógica de `src/helper/lexical/`. A regra de aceite é ter os mesmos resultados da 0.1.1 e do labiia_lex.
- **Unidade de análise:** as análises leem "unidades de texto" (`components/Lexical/lexical-units.ts`).
  - A montagem fica em `src/renderer/labiia/units/`; o teste `units.test.ts` a compara, caractere a caractere, com a que gerou os resultados já publicados.
  - Em **Documentos**, cada documento é uma unidade. As notas dos cadernos são fontes de texto e entram como documentos.
  - Em **Códigos**, cada código escolhido é uma unidade, com todos os seus trechos. Os subcódigos somam no código-pai.
- **Preparar corpus:** plurais fora do dicionário, variantes, equivalências e expressões compostas.
  - Os mecanismos ficam em Rust, em `crates/labiia-prep`, e os comandos em `src-tauri/src/labiia/corpus_prep.rs`.
  - O motor só aplica a tabela de trocas que recebe (`preparation` em `lexical.run`, ver `corpus/prepare.ts`).
  - As escolhas ficam no projeto (`labiia-lexical/preparacao.json`).
  - Tudo vem desligado. Sem tabela, o corpus e a chave do cache são os de antes, e a paridade continua valendo.
- **Mudança no preparo do corpus:** quando o mesmo texto passar a dar um resultado diferente, aumente `PREPARATION_VERSION`.
- **Pacotes R:** a lista fica em `LEXICAL_R_PACKAGES` (`src/renderer/models/lexical-api.ts`). O build gera `build/installer/r_packages.txt` a partir dela (`scripts/write-r-packages.mjs`). Ao mudar a lista, atualize também `components/Licence/credits.ts`.
- **Cache dos corpora:** fica em `<dados>\lexical-cache-v2`, separado do cache da 0.1, porque é gravado pelo V8 do Node que o criou.

### Tabelas, busca e planilhas
- **Datas e números** de atributos ficam gravados como `AAAA-MM-DD` e com ponto decimal; a tela mostra e lê no formato do idioma e da região. Nas respostas de um questionário, a vírgula decimal vira ponto ao gravar no formato REFI, para outros programas não lerem 3,14 como 314.
- **Expressão regular** usa sempre `re2js`, que não trava com expressões ruins, e nunca `RegExp` sobre o texto do projeto com o que a pessoa digitou.
- **Muitas linhas:** quem grava em lote usa `assignMany` ou `setManyValues` (uma mudança, um Ctrl+Z). Lista ou tabela que pode ter milhares de linhas desenha só as que estão à vista.
- **Unidade de texto nas análises léxicas:** a escolha feita na importação fica em `tables` do estado do projeto. Planilha sem escolha continua como um texto só, para não mudar resultados já publicados.

### O que sai do programa e o histórico
- Toda saída nova (exportação, envio à IA ou a aplicativo conectado, área de transferência) passa pelo mascaramento de `labiia/redaction`; nunca lê o texto do projeto por fora dele.
- O histórico guarda nomes e contagens, nunca o texto dos documentos nem os termos mascarados: ele pode ser mostrado a quem não deve conhecê-los.
- O que a IA propõe entra só como proposta, aprovada no Visualizador.

### Análises feitas por aplicativos de IA
- **Um motor só:** o método, as conferências e a gravação ficam no ajudante. O aplicativo só responde a etapas (`next_step`, `read_step`, `submit_step`); nada é decidido nem gravado por ele.
- **Independência:** cada etapa tem um papel (`rodada-1` a `rodada-3`, `preparo`, `principal`, `rival`, `avaliador:…`). Uma conversa aberta pelo programa faz um papel só. Quando uma conversa faz mais de um, o relatório diz que a independência não é garantida.
- **Conta da pessoa:** o programa usa o Claude Code e o Antigravity instalados, sem alterá-los. Nunca pede, lê ou guarda o login deles, e não oferece esses serviços para respostas avulsas.
- **Conversas em segundo plano** só têm as três ferramentas de etapas, uma senha própria e uma pasta temporária apagada no fim.

### Licença e créditos
- Licença do programa: EUPL-1.2.
- Os recursos léxicos têm licenças próprias (`resources/lexical/README.md` e `credits.ts`).
- Não remova créditos do Magnolia.

### Comentários e testes
- Comentários e nomes de teste dizem a regra que o programa segue e por quê.
- Não registre ali nomes de pessoas, datas de decisão nem etapas do fluxo de trabalho.

## Mac

- **Ninguém da equipe tem Mac.** A versão para Mac só é compilada e testada no GitHub, em `.github/workflows/mac.yml`, que roda nos envios ao ramo `mac` e quando é acionado à mão. Ele guarda o `.dmg` e um relatório com fotos da tela, registros e resultados (artefatos da execução).
  - O teste na tela (`scripts/mac-check/ui-check.mjs`) também roda no Windows, sem as fotos, para conferir os cliques antes de enviar.
  - A comparação (`scripts/mac-check/compare-runs.mjs`) segue a regra: o mesmo corpus dá os mesmos resultados no Mac e no Windows; só as figuras podem diferir.
- **Diferenças entre os sistemas** ficam no código com `cfg(target_os = "macos")`/`cfg(unix)` no Rust e `process.platform === 'darwin'` ou `isMac` na interface. Textos que citam o Windows têm uma versão para Mac (chaves terminadas em `Mac`).
- **Sem assinatura da Apple:** `signingIdentity: "-"` (assinatura local, que o chip Apple exige) e `hardenedRuntime: false`, para o Node do ajudante rodar sem permissões especiais.
- **Quando alguém relatar um erro**, peça primeiro o relatório do Diagnóstico do programa (Iniciar → Diagnóstico do programa → Copiar relatório). Ele traz o sistema, o que foi encontrado, onde o R foi procurado e o fim dos registros.

## Linux

- **Compilada e testada só no GitHub**, em `.github/workflows/linux.yml`, que roda nos envios ao ramo `linux` e quando é acionado à mão. Ele não publica nada: guarda os pacotes, o código-fonte das bibliotecas do AppImage e um relatório com fotos.
- **Compile sempre no Ubuntu 22.04.** O AppImage usa a biblioteca C do sistema da pessoa; feito num sistema mais novo, não abre nos mais antigos.
- **Ao lançar**, publique junto do AppImage o arquivo `labiia_quali-linux-AppImage-sources.tar`: a GPL e a LGPL das bibliotecas que ele leva pedem isso.
- **Tipos de arquivo** ficam em `labiia_quali-mime.xml`, e não no `magnolia.xml` do Magnolia: dois pacotes não podem instalar o mesmo arquivo, e a pessoa pode ter os dois programas.
- **Programas que o labiia_quali abre** (R, LibreOffice, Claude Code) passam por `hide_window` ou `hidden`, que no AppImage devolvem as bibliotecas do sistema da pessoa. Um programa novo precisa passar por ali também.
- **Pacotes do R** vêm compilados do espelho público da Posit, porque o CRAN só tem o código-fonte para Linux.

## Cuidados ao testar

- **Dados isolados:** rode sempre com `LABIIA_DATA_DIR` apontando para uma pasta temporária.
  - Sem isso, o programa usa `%APPDATA%\labiia_quali`, a mesma pasta da 0.1.1 instalada.
  - O Magnolia regrava o arquivo de preferências inteiro.
- **Inspecionar a janela:** com `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`, a janela pode ser inspecionada e comandada pela porta 9333.
- **Programa da pessoa:** não feche o labiia_quali nem o Magnolia que a pessoa está usando.
  - Ao terminar, encerre só os processos cujo executável está em `labiia-quali-build`.
- **Projetos de teste:** use sempre cópias, nunca os projetos originais da pessoa.
- **Testar o pacote sem instalar:** extraia o instalador com o 7-Zip numa pasta temporária, de preferência com acento e espaço no nome, e rode `labiia_quali.exe` de lá, com `LABIIA_DATA_DIR`. A pasta extraída tem a mesma disposição da instalada: executável, `labiia-node.exe`, `helper/`, `lexical/` e `installer/`.
- **R:** não rode a instalação real do R só para testar.
  - Para testar os pacotes, aponte `LOCALAPPDATA` para uma pasta vazia e rode `installer\r-setup.ps1 -Action packages`.
  - Para testar o instalador sem R, use `/SIMULARSEMR`.
- **Antivírus:** Avast e Kaspersky podem bloquear a leitura de arquivos da Área de Trabalho ou de Documentos. O Rust devolve `os error 5`, e a interface explica o caso (`utils/import-errors.ts`).

## Trazer uma versão nova do Magnolia

1. Num ramo próprio, faça `git fetch upstream` e `git merge <tag do Magnolia>`.
2. Os pontos de contato com o Magnolia estão nos arquivos abaixo; procure `labiia_quali:` em cada um.
   - Rust: `src-tauri/src/lib.rs`, `windows.rs`, `storage.rs`, `updater.rs`, `menu.rs`, `commands.rs` (ação `author`), `i18n.rs`, `crates/magnolia-core/src/qdpx/{reader,writer,mod}.rs`.
   - Interface: `src/renderer/platform/tauri-api.ts`, `models/types.ts`, `App.tsx`, `main.tsx`, `components/Toolbar/Ribbon.tsx`, `components/Toolbar/AnalysisPopover.tsx`, `components/DocumentBrowser/DocumentBrowser.tsx`, `components/CodeBrowser/CodeBrowser.tsx`, `stores/code-store.ts` e `stores/undo-store.ts` (histórico dos códigos), `utils/project-diff-apply.ts`, `i18n/index.ts`.
   - Configuração: `tauri.conf.json`.
3. Rode `npm run i18n:sync`, os testes e a paridade léxica.

## Instalador

- `npm run build` gera o assistente NSIS em português. Os ganchos de `src-tauri/windows/hooks.nsh` cuidam do R depois da cópia dos arquivos:
  - procuram um R 4.5 ou mais novo;
  - se não acharem, oferecem baixar o R 4.6.1 do CRAN, conferindo o SHA-256 (`build/installer/r_runtime.json`);
  - instalam os pacotes numa pasta própria do labiia_quali.
- Parâmetros: `/S`, `/R=install-r|packages|skip` e `/SIMULARSEMR`.
- O desinstalador pergunta se apaga os modelos de transcrição baixados (gancho `NSIS_HOOK_POSTUNINSTALL`). Sem tela (`/S` ou `/P`), eles ficam, a não ser com `/MODELOS=apagar`; numa atualização, nunca são apagados.
- Ele também pergunta se apaga os pacotes do R da pasta do labiia_quali (`%LOCALAPPDATA%\labiia_quali\R\library`), com as mesmas regras e `/R=apagar`. O R e as pastas de pacotes dele servem a outros programas e nunca são tocados. Não use em parâmetros do desinstalador nomes que comecem com `/P`: o Tauri os lê como modo passivo.
- Os scripts PowerShell do instalador precisam de UTF-8 com BOM, e o `.gitattributes` os guarda byte a byte.

## Git, GitHub e publicação

- **Ramo de trabalho e remotos:** o ramo é `labiia-quali-2`. `upstream` é o Magnolia e `fork` é o clone local da versão 0.1.1. Os dois estão sem envio.
- **Commits e envios:** só quando a pessoa pedir.
- **Manual:** o endereço é https://cardososampaio.github.io/labiia_quali/manual/, que fica em outro repositório (`cardososampaio/labiia_quali`, pasta `manual/`). `scripts/manual-site/build.mjs` monta as páginas em `out/manual/manual`; copie-as para lá só quando a pessoa pedir. O endereço antigo, deste repositório, só encaminha para o novo (`.github/workflows/manual.yml`): publique o novo antes de enviar mudanças de `manuais/` para `main`.
- **Lançamentos:** ficam em Releases (`vX.Y.Z`), com o instalador e notas em português. Cada nova versão exige mudar `version` em `package.json` e em `src-tauri/Cargo.toml`.
- **Atualização automática:** está desligada (`UPDATES_ENABLED` em `src-tauri/src/labiia/mod.rs` e `src/renderer/labiia/config.ts`) até haver manifestos assinados do próprio labiia_quali.
