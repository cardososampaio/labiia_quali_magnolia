# Novidades do labiia_quali

As novidades do Magnolia, em que o labiia_quali se baseia, estão em
[CHANGELOG.md](CHANGELOG.md).

## 1.0.1 (ainda sem instalador)

### Novidades
- **Tela inicial nova, em tela cheia.** O programa abre ocupando a tela inteira,
  com os botões de minimizar, restaurar e fechar. Os projetos ficam numa coluna
  à esquerda, sem a segunda barra de rolagem: o nome aparece inteiro em até duas
  linhas, com a pasta embaixo, e as setas do teclado passam de um projeto a
  outro. **Novo** é o botão de destaque, e **Encerrar** ficou discreto e afastado,
  para não ser clicado por engano. À direita, a rede de palavras fica no alto e,
  embaixo dela, nove assuntos (importar, transcrever, codificar, conectar uma IA,
  analisar com IA, aplicativos de IA, análises léxicas, proteção dos dados e
  equipe) abrem a página do manual, no idioma do programa. No rodapé ficam o vídeo
  tutorial, o manual, as novidades, os problemas comuns, o glossário e o site.
  A rede se move devagar e destaca o grupo do assunto apontado; quem pede menos
  movimento no sistema a vê parada. O crédito ao Magnolia, que ficava nesta tela,
  continua em **Ajuda → Licença**.
- **Modelo pequeno de transcrição novo.** Um arquivo só, de 32 MB, lê português,
  espanhol e inglês, no lugar de três modelos maiores, um por idioma. Nas
  entrevistas medidas, errou 19 palavras em 100 em português (o anterior, 25),
  35 em espanhol (39) e 14 em inglês (16), e usa bem menos memória. Agora também
  escreve inglês com pontuação e pode ser usado em trabalho comercial. Os
  modelos médios e grandes, que erram menos em português e inglês, continuam
  iguais. Quem usava o pequeno baixa o novo uma vez, e o antigo é apagado para
  liberar espaço.
- **Leitor opcional para páginas difíceis.** Em **Reconhecer texto…**, a opção
  **Páginas difíceis** endireita páginas tortas ou viradas e lê fotos, papel
  manchado e letra apagada com dois leitores, o Tesseract e o PaddleOCR. O
  segundo leitor não vem no instalador: são 13 MB, baixados só por quem quiser,
  quando escolhe essa opção ou em **Ajuda → Leitor de OCR**, onde também dá para
  removê-lo. Se a leitura comum de uma página sair ruim, a janela oferece ler de
  novo com ele. Nas oito páginas inventadas que o reconhecimento comum lia mal, as
  palavras certas passaram de 21 para 96 em cada 100. Nenhuma página é enviada a
  ninguém. O corte das linhas e a junção das leituras vêm do Rato de Biblioteca,
  de Bernardo Diniz Accioli de Vasconcellos.
- **Desinstalar sem deixar os pacotes do R.** No Windows, o desinstalador diz
  quanto ocupam os pacotes do R que o labiia_quali instalou e pergunta se devem
  ser apagados, como já fazia com os modelos de transcrição. O R e os pacotes
  instalados no próprio R não são tocados, e uma atualização nunca apaga nada.

### Correções
- **Pacotes do R instalados no próprio R.** O programa só reconhecia os pacotes
  da pasta dele: quem instalava no R os pacotes da Similitude, por exemplo,
  continuava vendo o aviso de que faltavam. Agora o que não estiver na pasta do
  labiia_quali, ou não puder ser instalado ou aberto ali, é procurado nas pastas
  em que o R instala pacotes, no Windows, no Mac e no Linux. Nada é gravado
  nessas pastas.
- **Pacotes do R danificados.** Quando um pacote auxiliar estava estragado,
  **Instalar pacotes que faltam** falhava todas as vezes, porque o R não troca um
  pacote que já está na pasta. Agora, se a instalação comum não resolver, o
  programa baixa de novo os pacotes e tudo de que eles precisam, sem nenhum
  comando fora dele.
- **O motivo da falha aparece.** Quando um pacote não pode ser instalado, a
  mensagem traz **Detalhes do R**, com o que o R respondeu, e o relatório do
  Diagnóstico do programa leva o mesmo texto.
- O aviso de pacotes que faltam ganhou o botão **Procurar de novo**, para usar
  sem reabrir o programa o que acabou de ser instalado no R.
- **Fim de parágrafo no texto reconhecido.** Quando a última linha de um parágrafo
  tinha uma palavra só, ela às vezes virava outro parágrafo.

## 1.0.0

### Correções
- **Matriz de estrutura por casos.** Ao abrir como matriz de estrutura uma
  tabela de Códigos nos documentos agrupada por casos, os participantes viravam
  documentos inteiros: a linha de um grupo focal somava as falas de todos, e
  quem não tinha trechos com o código sumia. Agora cada caso é uma linha, só com
  a fala dele, e cada característica dos casos é um grupo com os casos dentro. A
  tabela, a matriz e os trechos de cada célula dizem o mesmo. **Matrizes abertas
  assim em versões anteriores continuam com linhas de documentos:** se o estudo
  é por participante, abra a matriz de novo a partir da tabela e confira as
  sínteses.
- A matriz também perdia o que a tabela deixava de fora dentro dos documentos,
  como a fala da moderação ou perguntas de um questionário, e contava trechos
  que a tabela não contava. Agora ela lê a mesma parte e avisa no alto.
- Um caderno mostrado como uma coluna só sumia ao abrir a matriz. Agora ele é
  uma linha, com as notas dentro.
- A mesma linha em dois grupos com documentos diferentes podia mostrar, nos
  dois, o número do primeiro.
- Ao mesclar projetos, a matriz da outra cópia mantém as linhas e as sínteses de
  um caso que foi juntado a um daqui.

### Novidades
- **Transcrição automática de áudio e vídeo**, na aba IA, no menu da gravação e
  acima dela, em português, espanhol e inglês. É feita no próprio computador:
  nenhuma gravação é enviada a ninguém. Há um modelo pequeno, um médio e um
  grande para cada idioma, com o tamanho do download, os erros medidos e o tempo
  previsto para a gravação, e o programa indica o melhor para o computador. As
  vozes são separadas, a pessoa ouve uma amostra de cada uma e escreve os nomes.
  Uma transcrição que já tem códigos, citações ou memos não é alterada.
  Durante a espera, a janela pode virar um aviso no canto; um clique nele abre
  de novo a janela, com o texto que vai saindo.
  Os modelos baixados podem ser apagados na própria janela ou, no Windows, ao
  desinstalar o programa, que diz quanto espaço eles ocupam e pergunta.
- **Texto que acompanha a fala e legendas.** Em áudio e vídeo com tempos, a linha
  que está sendo falada fica marcada no texto; no vídeo, ela aparece como
  legenda. As legendas podem ser exportadas em SRT e WebVTT.
- **Análise temática rápida.** Em Profundidade, a opção **Rápida** faz uma
  primeira leitura do material com um método próprio, mais curto: codifica todos
  os documentos, propõe temas candidatos, volta ao corpus para procurar o que os
  contradiz e entrega um relatório só, com cada tema final justificado. Não tem
  analista rival, avaliadores independentes nem dossiê de auditoria. Funciona em
  português, espanhol e inglês, e os temas podem ser trazidos para o projeto.
- **Teoria fundamentada**, na aba IA. Constrói, a partir das falas, uma
  explicação de como as pessoas lidam com um problema. A pessoa escolhe a
  vertente (construtivista, clássica ou straussiana), a profundidade e os
  conceitos que quer manter sob vigilância. A IA lê o corpus em ondas, escreve
  memos, volta aos documentos atrás do que contradiz a explicação e responde a
  um leitor independente que tenta derrubá-la. Cada proposição sai com os
  trechos a favor e contra, a explicação rival e a força, que o programa limita
  pelo que os trechos sustentam.
- **Análise do discurso**, na aba IA, na orientação crítica de Norman
  Fairclough. Mapeia o material inteiro, escolhe episódios por variação e
  contraste, faz uma ficha para cada formulação lida e defende teses que ligam
  escolhas de linguagem a práticas e poder. Com as teses escritas, relê o corpus
  inteiro atrás do que as contraria. Há a leitura panorâmica e a
  intensiva, e um campo para o critério normativo da pesquisa.
- Nas duas, o leitor independente compara cada afirmação final com o corpus.
  A que o corpus desmente sai, a que vale só em parte é corrigida, e cada trecho
  contrário aparece como algo que contraria ou só limita a afirmação. O texto do
  relatório também é lido contra o corpus, e o caderno mostra cada frase mudada.
- As duas entregam o relatório e um **caderno de análise** com o caminho até
  cada trecho e o que outra pessoa precisa para repetir a análise. Funcionam em
  português, espanhol e inglês, e as categorias e teses podem ser trazidas para
  o projeto como propostas.
- **Duas análises de IA ao mesmo tempo.** Dá para começar uma segunda análise
  enquanto a primeira roda, com o mesmo serviço ou com outro. O resultado de cada
  uma não muda, e cada uma tem o próprio Pausar e Cancelar. Se as duas usarem o
  mesmo serviço, a janela avisa que elas dividem o limite de uso da conta. O
  aplicativo de IA conectado continua fazendo uma por vez.
- Na Matriz de estrutura, o botão **Casos** acrescenta linhas de casos ou de uma
  característica deles, e dá para arrastar casos do painel.

## 0.5.3

### Novidades
- **Tutorial guiado**, na aba Ajuda: 14 paradas na própria janela, com a parte
  explicada em destaque e uma cena animada em cada uma. Continua de onde a
  pessoa parou, não muda o projeto e devolve a janela como estava. Na primeira
  vez que o programa abre, um aviso no canto oferece o tutorial.
- **Projeto de exemplo**, na tela inicial e no menu Iniciar: uma pesquisa
  sobre enchentes com material real e público, em português, espanhol e
  inglês, já codificada, cruzada e analisada. O programa abre uma cópia, na
  pasta Documentos, e o original não muda. A codificação foi feita por
  inteligência artificial, sem revisão humana, e o projeto avisa.
  Um mapa de recursos, em três níveis, diz onde ver cada função e propõe
  exercícios. Dois arquivos com outras leituras dos mesmos textos vêm junto,
  para praticar concordância e mesclagem.
- **Versão do exemplo com vídeos e áudios**, baixada só por quem quiser, com
  o tamanho à vista. O programa confere o arquivo antes de abrir e aproveita o
  que já chegou se a conexão cair.

### Correções
- Um documento importado enquanto o programa salvava podia impedir os
  salvamentos seguintes. O defeito vem do Magnolia.
- A análise temática com IA marcava como erro as anotações entre colchetes que já
  vinham na transcrição, como marcas de tempo, e rebaixava o relatório por isso.
- A análise temática com IA parava com erro em pesquisas grandes, a partir de
  cerca de 28 textos longos, quando um pedido passava do tamanho aceito. Agora o
  programa pergunta ao Claude Code quanto texto o modelo lê de cada vez. Se ainda
  assim não couber, encurta o pedido e diz no dossiê o que ficou de fora.
- Em pesquisas grandes, a análise temática com IA também parava ao terminar a
  codificação, porque a conferência do registro desistia de ler arquivos com
  mais de 1 MB. Agora ela lê até o fim.
- Também em pesquisas grandes, com 400 códigos ou mais, a análise temática com IA
  pedia o destino de todos os códigos numa única resposta, e o modelo deixava a
  maioria de fora. Agora ela constrói os temas e depois distribui os códigos em
  partes.
- Na familiarização, um documento longo lido em partes aparecia repetido, e isso
  baixava a nota da avaliação.
- Quando a avaliação de uma etapa pedia correções, a análise temática com IA ainda
  enviava os pedidos que tinha adiantado, cujas respostas já não serviam. Em
  pesquisas grandes, isso atrasava a análise em horas e gastava o plano à toa.
- Em PDFs com linhas espaçadas, a análise de conteúdo com IA classificava cada
  linha como se fosse um parágrafo. Agora as linhas de uma mesma frase são
  juntadas, e a análise faz menos consultas. Análises já feitas não mudam.
- O manual dizia que vídeos `.avi` são aceitos. Eles precisam ser convertidos
  para `.mp4`.

## 0.5.2

### Novidades
- **Versão para Linux**, para computadores com processador Intel ou AMD de 64
  bits: `.deb` (Ubuntu, Mint, Debian), `.rpm` (Fedora) e AppImage, que não
  precisa ser instalado. Os pacotes do R vêm prontos, sem compilar. Pode ficar
  no mesmo computador que o Magnolia.
- **Análise por dicionário**, em Análises léxicas: categorias com palavras e
  expressões, `*` no fim ou no meio, opção de ignorar acentos, e textos em
  português, espanhol e inglês. A tabela conta por documento, linha de
  planilha ou caso; cada trecho pode ser aceito ou excluído; e os aceitos
  viram codificações da expressão, da frase ou do parágrafo, desfeitas com um
  Ctrl+Z. Importa e exporta o dicionário em planilha.
- **Análise temática e análise de conteúdo com o Claude Code ou o
  Antigravity**, pela lista Serviço da tela da análise, com a assinatura da
  própria pessoa e sem chave de API (experimental). O programa abre as
  conversas em segundo plano: cada rodada da análise de conteúdo, o analista
  rival e cada avaliador trabalham em conversas separadas.
- **Análise feita no aplicativo de IA conectado** (Claude Desktop, Claude
  Code, Antigravity e outros), começada no labiia_quali ou pedida no próprio
  aplicativo (experimental). O labiia_quali entrega uma etapa por vez, confere
  as respostas, monta o relatório e retoma de onde parou.
- O relatório diz qual aplicativo fez a análise e se as rodadas e os
  avaliadores trabalharam em conversas separadas; quando não, avisa que a
  independência não é garantida.
- **Claude Code** conecta-se com um clique na Assistência de IA, como os
  outros aplicativos.
- Pedidos ao mesmo tempo de um aplicativo conectado são atendidos em paralelo.
- **Avisos e confirmações com letra maior**, tanto os que abrem em janela
  própria quanto os que aparecem dentro da tela.
- A pergunta ao fechar o programa ficou curta: só pergunta se quer salvar as
  mudanças no projeto, com Sim, Não e Cancelar.
- **Projeto salvo:** ao salvar com Ctrl+S, com o botão Salvar ou com Salvar
  como…, um aviso confirma e some sozinho.
- O manual lista mais atalhos de teclado.

### Correções
- Voltar para a 0.5.0 ou a 0.5.1 depois de usar a 0.5.2 não impede mais a
  leitura das configurações de IA.
- Avisos curtos aparecem no corpo da janela, e não só na barra de título.
- A gravação automática funciona desde a abertura do projeto. Com uma aba de
  Agrupamento por codificação ou de Códigos novos por documento aberta, ela só
  começava depois de um Ctrl+S, e o projeto abria como editado.
- As janelas e as mensagens mostram o nome labiia_quali desde a abertura, e os
  PDFs exportados levam esse nome no alto da página, no lugar de Magnolia. Os
  créditos ao Magnolia continuam.
- O Mapa temático de textos em espanhol e em inglês sai com título, eixos e
  quadrantes na língua dos textos, e não mais em português.

## 0.5.1

### Novidades
- **Antigravity**, do Google, conecta-se ao labiia_quali com um clique, na
  Assistência de IA, como o Claude Desktop, o ChatGPT e o Codex. As outras
  conexões da pessoa no Antigravity não mudam.
- **Casos e falantes:** o programa reconhece quem fala em entrevistas e grupos
  focais (ao importar, pelo menu do documento e depois de importar uma
  transcrição), e cada pessoa vira um caso, com papel e características. Há o
  painel Casos, os nomes ao lado do texto, o filtro **Caso** na seleção de
  documentos, o agrupamento por casos ou por característica deles e o caso como
  unidade nas análises léxicas e no agrupamento por codificação. Importar uma
  transcrição passa a criar casos, e não códigos. Um projeto com casos abre só
  para leitura nas versões 0.4.0 a 0.5.0 e no Magnolia 2.3. As análises com IA
  ainda leem o documento inteiro.
- **Memo do código:** cada código pode ter um memo, pelo botão direito. Ele
  aparece no painel Memos salvos, na janela Livro de códigos e no PDF do livro.
  Memos de código vindos de outros programas passam a ser reconhecidos.
- **Dividir em subcódigos:** uma janela com todos os trechos do código, para
  marcar o destino de cada um. Um Ctrl+Z desfaz a divisão, que fica no
  histórico dos códigos com o motivo.
- **Repetir codificação:** procura os mesmos textos dos trechos já codificados
  no resto do material. Nada é codificado sem ser marcado.
- **Relações** entre códigos, casos e atributos, com seis tipos prontos e os
  que a pessoa criar, tabela exportável e uso no mapa de relações. Um projeto
  com relações abre só para leitura nas versões 0.4.0 a 0.5.0 e no Magnolia
  2.3.
- **Fichas:** tipos de ficha com campos, fichas sustentadas por trechos dos
  documentos, painel e tabela (com preenchimento em série e exportação para
  Excel, Word e CSV), tabela no relatório, fichas no mapa e a cópia de um campo
  para as características. Um projeto com fichas abre só para leitura nas
  versões 0.4.0 a 0.5.0 e no Magnolia 2.3.
- **Agrupamento por codificação**, na aba Análises: aproxima documentos ou
  códigos que foram codificados de modo parecido, em dendrograma ou mapa de
  calor, com acesso às referências em comum e exportação em CSV e SVG.
- **Resultados de consulta em tabela**, com colunas à escolha, ordem, filtros
  e **concordância** (KWIC) nas buscas de texto. A tabela sai em Excel, Word
  e CSV.
- **Busca de texto** com curinga, todas as flexões de uma palavra, expressão
  regular e a opção de ignorar acentos, na Consulta e no Localizar.
- **Qualquer código**: nova linha em Frequências de códigos, com quanto de cada
  documento tem ao menos um código.
- **Importação de planilhas** por um assistente de quatro passos (CSV, TSV,
  XLSX, XLS, ODS e corpus do IRaMuTeQ): cada linha vira um registro de uma
  tabela ou um documento, e dá para acrescentar linhas a uma tabela que já
  existe. Uma pergunta fechada de questionário pode virar atributo.
- **Grade de atributos:** preencher os atributos numa tabela, colar de uma
  planilha, exportar e atualizar a partir de um arquivo, conferindo as
  diferenças antes. O nome fica à vista ao rolar para o lado, os valores de
  lista aparecem como etiquetas coloridas, e o título de cada coluna mostra o
  tipo do atributo e tem um menu para ordenar, filtrar, ocultar e abrir as
  propriedades.
- **Unidade de texto** nas análises léxicas: documento, respondente (linha) ou
  código, com a escolha para cada planilha. O corpus pode ser exportado no
  formato do IRaMuTeQ.
- **Leitura:** marcar documentos como lidos, ver quantos faltam e abrir um não
  lido ao acaso.
- **Resolver divergências:** na concordância entre codificadores, a pessoa
  decide caso a caso o que fica e grava o resultado no projeto. Há também uma
  aba de concordância sobre **atributos**.
- **A IA como codificador:** uma análise de conteúdo feita com o livro de
  códigos do projeto pode ser comparada com a codificação da equipe.
- **Histórico em linha do tempo:** o antigo Histórico dos códigos passa a
  reunir as mudanças do projeto, com busca, filtros, justificativas e
  exportação.
- **Pontos de restauração:** cópias do projeto inteiro, criadas pela pessoa ou
  pelo programa antes de mudanças grandes, para voltar atrás.
- **Códigos novos por documento:** quantos códigos aparecem pela primeira vez a
  cada documento. A figura descreve o andamento da codificação e não prova
  saturação.
- **Código sensível e mascaramento:** trechos sensíveis e termos de uma lista
  (nomes, lugares, organizações) são ocultados no que vai à IA e, à escolha,
  no que é exportado. O arquivo do projeto e os pontos de restauração guardam
  o texto inteiro. Um projeto com código sensível abre só para leitura nas
  versões 0.4.0 a 0.5.0.
- **Relatório de transparência:** uma página com os trechos ligados aos
  códigos, e anotações em JSON-LD, para outra pessoa conferir a análise.
- **Ver o que será enviado** nas análises com IA, com a estimativa de chamadas,
  tokens e, com o preço informado, custo.
- **Preencher com IA** atributos e fichas. Tudo chega como proposta, com a
  citação, para aprovar.
- **Aplicativos de IA conectados** passam a ler casos, atributos e fichas e a
  propor valores e fichas.
- **Editar texto** importado em documentos de texto e Markdown, com a
  codificação acompanhando e um aviso do que a mudança apaga.
- **Reconhecer texto** em PDFs digitalizados e imagens, neste computador, com
  conferência página a página. Os dados de cada idioma são baixados na primeira
  vez.
- **Termos parecidos:** sugestões de sinônimos e termos relacionados para a
  busca, de dicionários que acompanham o programa. Nada entra sem ser marcado.

### Correções
- **Análise de conteúdo com IA:** documentos do Word, RTF e ODT são separados
  nos seus parágrafos. Antes, cada documento era analisado inteiro, como uma
  unidade só. O nome de quem fala, sozinho numa linha, não é classificado.
- **Análise de conteúdo com IA:** um texto que não cabe em nenhuma categoria
  fica sem categoria, em vez de ser forçado a uma ou de repetir o pedido muitas
  vezes. Os resultados contam esses textos. Quando faltam respostas de um lote,
  só os textos que faltaram são pedidos de novo.
- **Histórico dos códigos e Preparar corpus:** em projetos cujo arquivo não diz
  quem o criou nem quando, como alguns vindos de outros programas, salvar
  apagava os dois. Agora são mantidos.
- **Codificar tudo** passa a ser desfeito com um único Ctrl+Z.
- **Anonimização na análise de conteúdo com IA:** os exemplos do livro de
  códigos passam pela mesma troca de nomes dos documentos antes do envio.
  Antes, iam com o texto original.
- Nas análises léxicas por códigos, um emoji no documento não desloca mais os
  trechos seguintes.
- O filtro que exige duas características ao mesmo tempo (uma **e** outra)
  passa a funcionar nas análises léxicas e nas análises com IA.
- **Vírgula decimal** em perguntas numéricas de questionário: 3,14 chegava a
  outros programas como 314. Projetos antigos são corrigidos ao salvar.
- **Tópicos LDA** deixam de falhar quando um texto não tem nenhuma palavra
  contada. Ele fica de fora, e o resultado diz quantos ficaram.
- **Planilhas grandes** (dezenas de milhares de linhas) abrem, rolam e são
  salvas mais depressa.
- **Mesclar projetos:** um código movido para dentro de outro não some mais da
  lista, código-pai e subcódigo novos não entram duplicados e o trecho de
  vídeo mantém o seu tempo.
- **Textos pequenos mais legíveis:** o "Salvo" da barra de status, os textos
  em cinza dos temas Windows, os avisos do construtor de consultas, os da aba
  Assistência de IA, os avisos em laranja das análises léxicas e da barra de
  status e os textos em verde das análises léxicas têm contraste suficiente em
  todos os temas.

## 0.5.0

### Novidades
- **Espanhol completo.** Interface, análises léxicas, análises com IA, manual
  e instalador em espanhol, com atenção ao da América Latina. O programa abre
  no idioma do computador (português, espanhol ou, nos outros casos, inglês).
  Quem já usava o programa sem ter escolhido idioma continua em português.
- **Sentimento em espanhol**, com o léxico ElhPolar (Fundação Elhuyar). O
  léxico só tem palavras positivas e negativas.
- **Análises com IA em três idiomas.** O idioma da interface no momento da
  criação fica gravado na análise e vale para o método, as instruções, os
  relatórios e a auditoria. As citações ficam na língua do documento. As
  análises já criadas continuam em português.
- **ChatGPT e Codex** se conectam ao labiia_quali com um clique, como o Claude
  Desktop.
- **Desfazer a última codificação** de um código, no botão direito.
- **Manual em português, espanhol e inglês.**

### Correções
- **A barra de codificação rápida voltou**, com a busca de códigos e o botão
  Novo in vivo. O botão flutuante que a abria foi retirado na 0.4.2 porque
  cobria o menu da seta, e a barra ficou sem acesso. Agora ela aparece na
  parte de baixo da janela assim que um trecho é selecionado.

### Mudanças
- **Assistência de IA numa tela só**, na aba IA. A opção saiu das
  Preferências.
- **Ao fechar com mudanças, o programa pergunta se deve salvar.** Com Não, o
  projeto volta ao último salvamento feito pela pessoa, ou a como estava
  quando foi aberto.
- Títulos, eixos e legendas das análises léxicas seguem o idioma do corpus.
  Em português, os resultados são os mesmos.
- Uma análise léxica nova começa com o corpus no idioma da interface.
- "Apoie o labiia_quali", com chave Pix, no lugar do apoio ao Magnolia. Os
  créditos do Magnolia continuam na tela de licença.

## 0.4.3

### Mudanças
- **Análise temática com IA conduzida pelo programa.** O programa executa as
  fases F0 a F6 em passos fixos e pede ao modelo só a interpretação de cada
  um. Os blocos do corpus são trabalhados ao mesmo tempo, e o analista rival
  trabalha junto com o principal. Enquanto um portão avalia, o passo seguinte
  já começa, e é refeito se o portão mudar algo de que ele dependia. Todo
  bloco é lido, codificado e relido, e toda citação é conferida no documento
  antes de sustentar um tema. O relatório só diz que a análise está completa
  quando todos os portões foram aprovados. As análises já criadas continuam
  com as regras anteriores.

## 0.4.0

Esta versão traz as análises com IA e passa a se basear no Magnolia atual
(2.3.1 e as correções publicadas depois dela), em vez do Magnolia 2.2. Tudo
o que já era do labiia_quali continua igual, e as análises léxicas dão os
mesmos resultados.

### Novidades
- **Análises com IA** (aba IA). O labiia_quali conversa sozinho com um
  serviço de IA e faz duas análises do material escolhido (documentos ou
  trechos de códigos). Os resultados ficam guardados no projeto e viram
  propostas no Visualizador da Assistência de IA, para aprovar ou recusar.
  - **Conexões de IA:** login com o plano do ChatGPT, sem chave, ou chaves de
    API de OpenAI, Anthropic, Google Gemini, OpenRouter e OpenCode Go
    (experimental), guardadas no cofre de credenciais do sistema e nunca no
    projeto; ou o Ollama, no próprio computador ou na rede.
  - **Análise temática:** Análise Temática Reflexiva com a skill ATR 2.0.0 do
    labiia-lab, fases F0 a F6, do começo ao fim sem parar para perguntar.
    Gera o relatório final, o dossiê de auditoria e a verificação de cada
    citação contra os documentos. O botão "Trazer temas para o projeto"
    propõe os temas finais como códigos e os excertos conferidos como
    codificações, no lugar exato do documento. O contexto e o instrumento de
    coleta podem ir como anexo em Word, PDF, ODT, RTF, TXT ou Markdown.
  - **Esforço de raciocínio** de Baixo a Máximo; um modelo que não aceita o
    Máximo recebe o Extra alto.
  - **Acompanhar a análise:** Resultados de IA mostra as etapas do método
    (concluídas e atual), o que a análise está fazendo agora e há quanto
    tempo, contagens com total conhecido (documentos abertos, citações
    localizadas, unidades classificadas, trechos anonimizados) e o tempo em
    execução, sem contar pausas. Ao terminar, parar ou ser interrompida com o
    programa em segundo plano, o sistema mostra um aviso.
  - **Análise temática mais rápida e mais segura contra interrupções:** a IA
    acrescenta partes a um arquivo e corrige trechos sem regravá-lo inteiro; a
    conferência de citações aponta quais falharam; os avaliadores
    independentes que produzem muito texto gravam o trabalho por partes; e um
    avaliador interrompido continua de onde parou ao retomar a análise.
  - **Modelo dos avaliadores independentes:** a opção (antes "Usar outro
    modelo para contestação e avaliação") já vem marcada, com o modelo
    principal em esforço Alto, e vale para todos os avaliadores
    independentes. O dossiê registra o modelo e o esforço de cada avaliador.
    A decisão final sobre os temas fica com o analista principal.
  - **Análise temática sem repetições:** um avaliador de portão por fase
    (mais uma reavaliação só do que deu insuficiente), um analista rival por
    análise, que só termina depois de ler o corpus inteiro, e no máximo duas
    rodadas de correção de citações; o que não se confirmar sai como citação
    literal.
  - **Análise temática conduzida passo a passo:** o programa confere os
    passos do método que podem ser conferidos. O corpus é lido em blocos, com
    uma decisão registrada sobre cada bloco na familiarização, na codificação
    e na revisão dos temas; cada fase começa só depois do portão da anterior,
    e uma fase reprovada exige ler o parecer e registrar a correção; o
    analista principal só vê o mapa do rival depois de gravar os próprios
    temas, e o dossiê tira o estatuto do rival desse registro; o rival confere
    as próprias citações; o rival, o contestador e o guardião trabalham ao
    mesmo tempo que o analista principal; e a tela "Antes de rodar" mostra
    uma faixa de chamadas e de tempo. Para não alongar a análise, cada bloco
    é gravado, conferido e fechado num pedido só à IA; o programa confere as
    citações sozinho a cada mudança no registro de evidências e não repete
    uma auditoria quando nada mudou; o texto de um bloco já fechado sai da
    conversa com a IA; e o programa abre o analista rival assim que a
    familiarização é gravada. Uma citação achada em outra linha do mesmo
    documento é corrigida pelo próprio programa, e o rival não termina com
    citações quebradas sem antes corrigi-las ou retirá-las como literais. O
    esforço do analista principal começa em Alto, e a tela "Antes de rodar"
    o recomenda na primeira análise temática: o Extra alto aprofunda a
    codificação, mas pode levar várias vezes mais tempo. Análises criadas antes seguem com as regras com
    que começaram.
  - **Medição do tempo:** cada análise temática grava, para cada pedido à IA,
    quanto tempo levou e quanto texto foi enviado e recebido (só números, sem
    o texto da análise).
  - **Análise de conteúdo:** classifica parágrafo por parágrafo, três vezes,
    e fica a categoria da maioria. As categorias vêm do livro de códigos do
    projeto (a descrição de cada código é a definição) ou são construídas
    pela IA. Um PDF sem linhas em branco é analisado inteiro, como uma
    unidade só.
  - **Resultados de IA:** o andamento de cada análise, os arquivos para ler,
    pausar, retomar e cancelar. Fechar o programa pausa a análise; ao
    atingir um limite de uso, ela é retomada sozinha quando o serviço diz o
    horário de volta (o ChatGPT não diz: retome à mão).
  - **Exportação** (em Resultados de IA): ao lado de "Exportar", os botões
    Word (.docx), Texto (.txt) e Original salvam o arquivo aberto; ao lado de
    "Exportar tudo", Em uma pasta e Em um .zip salvam todos os arquivos da
    análise, nas três versões. A tabela de anonimização, as cópias do
    corpus e o estado da análise nunca são exportados. Quando o antivírus ou a privacidade do
    sistema impedem salvar, a tela explica e pede outra pasta.
  - **Anonimizar a saída:** troca nomes e contatos do corpus por marcações
    no que a IA lê e escreve e nos documentos gerados. O texto original do
    corpus ainda vai para o serviço, para a IA achar os nomes; o contexto da
    análise, o anexo, os rascunhos de definição e os exemplos do livro de
    códigos do projeto vão como estão.
- **Diagnóstico do programa:** o relatório diz se o cofre de credenciais
  funciona e quais serviços têm credencial salva (nunca a chave).
- **Manual:** nova página "Análises com IA".

### Mudanças
- O botão **Assistência de IA** passou da aba Análises para a aba IA, grupo
  Resultados.

### Correções
- A auditoria do relatório da análise temática deixou de apontar "resto de
  modelo" na palavra "todo" ("concentram todo o argumento"); só o marcador
  TODO, em maiúsculas, conta como rascunho.


### Novidades vindas do Magnolia
- **Assistência de IA** (aba Análises → Assistência de IA, e Preferências → Assistência de IA).
  O Claude Desktop, ou outro aplicativo de IA no computador, lê o projeto
  aberto e propõe códigos e codificações. Nada muda sem você: cada proposta
  aparece no Visualizador da Assistência de IA, para aprovar ou recusar. O
  labiia_quali entra no Claude Desktop com o nome próprio, sem mexer numa
  conexão do Magnolia que já exista.
- **Desfazer e Refazer valem para o projeto inteiro** (Editar → Desfazer),
  não só para o texto que se está digitando.
- **Relatórios com pré-visualização** ao lado das escolhas.
- **Localização dos documentos e mapa dos resultados** de uma consulta.
- **Diagnóstico mais completo:** os avisos e erros internos do programa
  passam a ser registrados.

### Correções vindas do Magnolia
- Um projeto danificado ou adulterado não derruba o programa nem consegue
  ler arquivos do computador.
- O que se edita enquanto o projeto está sendo salvo também é salvo; fechar
  espera o salvamento e as janelas de memorando; um projeto não pode ser
  gravado por cima de outro.
- Salvar espera um arquivo preso por outro programa e mantém as permissões
  do arquivo.
- Os atalhos do menu e o F11 passam a funcionar no Windows, e Ctrl + clique
  acrescenta à seleção.
- Memorandos não perdem o que ainda não foi salvo; PDFs liberam memória e
  mantêm a posição na tela; a busca encontra frases.
- Bibliotecas com falhas de segurança conhecidas foram atualizadas.

### Mudanças
- **Somar todos os níveis vem ligado.** O número de um código com subcódigos
  passa a contar os trechos de todos os níveis abaixo dele, também nos
  projetos que já existem. As escolhas feitas código a código pelo botão
  direito continuam valendo, e Somar subcódigos pode ser desligado no botão
  de visualização do painel Códigos.
- **A caixa de mesclar diz qual código fica:** "Mesclar X em Y? Fica Y, e X
  sai da lista." Fica sempre o código em que se solta o arrastado.
- **Características dentro de um Atributo são gravadas no formato padrão
  REFI-QDA**, como variáveis, o que ajuda a abrir o projeto em outros
  programas. Um projeto salvo na 0.4.0 e aberto na 0.3.2 não mostra essas
  Características; projetos da 0.3.2 abrem normalmente na 0.4.0.
- Vídeos `.avi` deixam de ser importados (só tocavam no Linux).

### Correções
- **O menu do botão direito no código não fica mais cortado.** Ele é
  desenhado sobre a janela inteira e, numa janela mais baixa que ele, passa
  a rolar, para que os últimos itens (como Excluir) continuem ao alcance.

### Mudanças
- **Somar todos os níveis vem ligado.** O número de um código com subcódigos
  passa a contar os trechos de todos os níveis abaixo dele, também nos
  projetos que já existem. As escolhas feitas código a código pelo botão
  direito continuam valendo, e Somar subcódigos pode ser desligado no botão
  de visualização do painel Códigos.
- **A caixa de mesclar diz qual código fica:** "Mesclar X em Y? Fica Y, e X
  sai da lista." Fica sempre o código em que se solta o arrastado.

### Correções
- **O menu do botão direito no código não fica mais cortado.** Ele é
  desenhado sobre a janela inteira e, numa janela mais baixa que ele, passa
  a rolar, para que os últimos itens (como Excluir) continuem ao alcance.

## 0.3.2

### Correções
- **O programa volta a abrir em computadores com o Warsaw** (Topaz OFD, o
  módulo de segurança de bancos brasileiros). As janelas eram criadas
  escondidas e mostradas quando a interface carregava; o Warsaw trata um
  navegador embutido numa janela escondida como vírus bancário e, depois da
  primeira abertura, impedia o programa de iniciar a interface. O
  labiia_quali ficava aberto em segundo plano, sem janela. Agora as janelas
  nascem visíveis, já na cor do tema, e, se um programa de segurança ainda
  impedir a janela, aparece um aviso explicando o que fazer, em vez de o
  programa ficar aberto sem janela.

## 0.3.1

### Novidades
- **Histórico dos códigos.** O projeto guarda quando cada código foi criado,
  renomeado, mesclado, movido, excluído ou importado, e quando a definição
  dele mudou, com quem fez e quando. Cada mudança pode receber uma
  justificativa, e desfazer não apaga nada: entra uma linha "Desfeito". O
  histórico vai dentro do arquivo do projeto e vem ligado em todos os
  projetos, com a opção de pausar. Abre em Análises > Histórico dos
  códigos, no menu de visualização do painel Códigos ou pelo botão direito
  num código ("Histórico deste código", escrito do ponto de vista dele).
  Sai como planilha (CSV) ou como relatório em Markdown, uma trilha de
  auditoria legível como texto puro e convertida: ficha, funil, de onde
  veio cada código final, etapas numeradas com justificativa, árvore dos
  códigos com os trechos e códigos que saíram.
- **Grifos e comentários do Zotero.** Na importação do Zotero, a opção
  "Importar grifos e comentários" (marcada por padrão) traz os grifos dos
  PDFs como citações; o comentário de cada grifo vira um código aplicado ao
  trecho, dentro de "Comentários do Zotero". Notas soltas viram memos.
- **Contagem dos subcódigos, código a código.** Pelo botão direito, cada
  código escolhe se o seu número não soma os subcódigos, soma só o nível
  logo abaixo (o Pai conta o Filho, não o Neto) ou soma todos os níveis.
  Só a contagem muda; os códigos continuam separados.
- **Painel Características:** ganhou um botão de fechar, e a aba Exibir
  ganhou o botão Características para reabri-lo.
- **Tela inicial:** diz só "Baseado no Magnolia, de Cale Davis", com o link
  para a página do Magnolia no GitHub, e mostra os projetos recentes pelo
  nome, com a pasta embaixo (antes, no Windows, aparecia o caminho inteiro).

### Correções
- **Projetos com um código listado duas vezes** (alguns arquivos antigos):
  a soma dos subcódigos e o histórico consideram o código sob o seu pai.
- **Textos com acentos salvos no padrão antigo do Windows** (.txt, .md,
  legendas .srt e .vtt, .html) entram com os acentos certos. Antes, um texto
  gravado pelo Bloco de Notas antigo ou exportado de sistemas mais velhos
  aparecia com "�" no lugar de cada letra acentuada.

## 0.3.0

O labiia_quali passa para a base do Magnolia 2.2.0. As análises léxicas não
mudam: o motor, os dicionários e os resultados são os mesmos da 0.2.2.

### Mudanças nos resultados das análises de códigos
O Magnolia corrigiu como alguns resultados são calculados. **Análises salvas
em versões anteriores podem mostrar números diferentes ao serem abertas.**
Vale conferir os números já usados em textos, principalmente com áudio,
vídeo, imagens, caixas em PDF, colunas agrupadas e respondentes de
questionário com características.
- **Frequências de códigos:** áudio e vídeo passam a ser medidos pelo tempo
  que a codificação cobre (antes, o áudio dava sempre 0%); caixas em imagens
  e páginas de PDF, pela área. Uma codificação não conta mais do que o
  documento tem, e colunas que reúnem vários documentos mostram a média.
- **Coocorrências de códigos e Consulta:** caixas só coocorrem quando se
  sobrepõem na mesma página; codificações de áudio e vídeo, quando se
  sobrepõem no tempo.
- **Códigos nos documentos e Resultados nos documentos:** o total conta cada
  documento uma vez, e a coluna de uma característica inclui só as respostas
  de questionário que ela marca.
- **Codificações protegidas:** as da linha do tempo de vídeo guardam o tempo
  exato ao salvar, e as de PDF, imagem e gravação não somem quando o arquivo
  falta no projeto.

### Novidades
- **Concordância entre codificadores** (Análises → Equipe): compara como duas
  ou mais pessoas codificaram os mesmos documentos, cada uma na sua cópia do
  projeto. Dá a % de concordância e o kappa de Cohen por par, o alfa de
  Krippendorff com três ou mais pessoas, a comparação por segmentos e a
  visão por codificador. Clicar num resultado mostra os trechos lado a lado.
  Os resultados podem ir para uma janela própria, para um segundo monitor.
- **Importar do Zotero** (Início): lista as coleções da biblioteca do Zotero
  (7 ou mais novo) aberto no computador e importa os arquivos numa pasta
  Zotero. Autores, ano, publicação e outras informações viram
  características do documento; resumo e notas viram memos.
- **Frases com a palavra**, na Consulta: a caixa de texto ganha "Encontrar
  frases que contenham", e cada resultado é a frase inteira.
- **Datas digitadas** no seletor de documentos: "Entre" e "Fora de" aceitam
  dia, mês e ano digitados (basta o ano).
- **Mesclar projetos compara cadernos e pastas:** um documento movido de
  pasta pode ser aceito como uma mudança de nome, o que vem do outro projeto
  entra na pasta em que estava lá, e cadernos e notas têm seção própria.
  "Selecionar tudo" age só na seção aberta.
- **Progresso da importação:** uma janela mostra cada documento sendo
  importado e, se algum não entrar, diz o motivo e o que tentar.
- **Word, RTF e ODT** passam a ser montados em PDF pelo próprio programa,
  igual no Windows e no Mac, com o texto extraído mais exato. Vale para o que
  for importado daqui em diante; os documentos já importados não mudam.
- **As janelas lembram onde estavam:** a principal, a Consulta destacada e
  as janelas de Códigos, Memos e Diário de bordo reabrem no mesmo lugar e
  tamanho, inclusive num segundo monitor.
- **A Consulta calcula em segundo plano**, sem travar a janela em projetos
  grandes.

### Correções
- **Mesclar projetos não congela mais.** Quando o outro projeto tinha PDFs
  ou documentos do Word, o aviso "Lendo o texto dos PDFs" ficava por cima da
  tela e a escolha do que mesclar não aparecia.
- O Manual e outros links da Ajuda abrem no navegador.

## 0.2.2

### Novidades
- **Versão para Mac** com chip Apple (M1 em diante, macOS 13 ou mais novo),
  como versão de teste. Sem a assinatura paga da Apple: na primeira abertura,
  o programa é liberado uma vez em Ajustes do Sistema → Privacidade e
  Segurança. O R não vem com o instalador: o painel do R leva ao instalador
  oficial e depois instala os pacotes. A versão é compilada e testada em Macs
  do GitHub, que rodam as 13 análises e conferem que dão os mesmos
  resultados do Windows.
- **Diagnóstico do programa** (Iniciar; no Mac também no menu Ajuda): confere
  cada parte do programa (pasta de dados, componente das análises léxicas,
  dicionários, R e os lugares onde foi procurado, pacotes do R, LibreOffice)
  e diz o que fazer. O relatório pode ser copiado ou salvo para enviar a
  quem dá suporte, sem nenhum texto dos projetos.
- Ao abrir um projeto, um aviso mostra quando uma parte do programa não
  iniciou, ou quando o programa fechou de repente na vez anterior. Os erros
  do programa passam a ficar registrados em `logs/labiia_quali.log`.

### Correções
- Uma análise que falha mostra a mensagem de erro inteira, com o botão
  "Ver diagnóstico", e o painel do R distingue "o R não foi encontrado" de
  "o componente das análises não iniciou".

## 0.2.1

### Novidades
- Nova análise léxica: **Rede textual**, a rede de palavras no estilo do Gephi
  do labiia_lex (mesmas palavras, ligações e comunidades), sem Java nem R e
  interativa: aproximar, arrastar, buscar, ver os segmentos de cada palavra,
  esconder comunidades e exportar PNG, SVG, GEXF e CSV. O painel *Estilo e
  rede* (inspirado no Gephi Lite) muda cores, tamanhos, rótulos, fundo,
  filtros, ajustes do ForceAtlas2 e comunidades (recalcular, nomear, juntar).
- **Preparar corpus**, nas análises léxicas: junta o que o dicionário deixa
  separado, em português, inglês e espanhol. São quatro recursos: plurais
  fora do dicionário, variantes de grafia (os métodos do OpenRefine, como no
  labiia_lex), equivalências suas e expressões compostas sugeridas. Cada
  recurso tem revisão. As escolhas ficam no projeto e valem para as 13
  análises, e cada análise pode ser rodada sem elas para comparar. Tudo vem
  desligado: sem a preparação, os resultados não mudam.
- Um botão no fim do trecho selecionado abre o menu de codificação, com
  todos os códigos do livro. Ele substitui o arrastar do trecho até um
  código (mudança do Magnolia 2.1.0-beta.1).
- Com a barra de ferramentas compacta (Preferências), o menu Analisar também
  traz as análises léxicas. Quem vem da 0.1.1 abre com a faixa de opções.

### Correções
- O programa instalado não abre mais uma janela de terminal ao lado da sua.
- A CHD e as outras análises com R voltam a rodar no programa instalado: o
  R não conseguia abrir os scripts por causa da forma do caminho.
- Abrir um projeto depois de outro não perde mais o texto dos PDFs (e dos
  .docx, convertidos em PDF).
- Abrir um projeto com uma Rede textual aberta numa aba ainda não visível
  não deixa mais a janela em branco.

## 0.2.0

O labiia_quali passa para a base nova do Magnolia (2.1.0), que roda sobre o
Tauri, com o núcleo em Rust, no lugar do Electron.

### O que continua igual
- As 12 análises léxicas, com os mesmos resultados da 0.1.1: no corpus de
  entrevistas de referência, as tabelas das 12 análises são idênticas.
- Os projetos: um projeto da 0.1.1 abre na 0.2.0 com as análises léxicas
  salvas, e um projeto salvo na 0.2.0 guarda os resultados no mesmo formato
  (`labiia-lexical/` dentro do `.qdpx`).
- O livro de códigos a partir de Word (.docx e .doc), OpenDocument, RTF e
  Markdown, com a pré-visualização; os exemplos de teste dão os mesmos
  parágrafos e a mesma árvore de códigos.
- O visual: faixa de opções com cores por família, botão Iniciar, barra de
  status, tema Windows claro e escuro, tela inicial com a rede de palavras.
- Características e Atributos no lugar de Etiquetas e Categorias.
- A pasta de dados (`%APPDATA%\labiia_quali`): preferências, projetos
  recentes e o R escolhido continuam valendo.
- Atualização automática desligada.

### O que muda
- O programa é menor e abre mais depressa. O motor léxico roda num
  programa auxiliar Node embutido, que chama o R.
- Novidades do Magnolia 2.x: cadernos de notas de campo, janela de memos,
  exportação de documentos em PDF com os códigos, frequência de palavras
  nos trechos codificados, interface em
  pt-BR e em inglês com troca imediata de idioma.
- Fechar a janela do projeto pergunta antes ("Não" é a resposta padrão),
  salva e encerra o programa.
- O instalador pergunta sobre o R depois de copiar os arquivos, em vez de
  ter uma página própria no assistente. Os parâmetros `/R=` e `/SIMULARSEMR`
  continuam valendo. Não há mais versão portátil.
