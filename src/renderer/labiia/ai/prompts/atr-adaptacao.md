## Como as instruções da skill valem nesta execução

**Scripts da skill.** Os scripts não são executados com Python; o programa oferece ferramentas que fazem o mesmo trabalho. Onde a skill diz "quando houver Python", considere que há.

- `python "<PASTA_DA_SKILL>/scripts/verificar_citacoes.py" --inventario DIR --output ARQ` → ferramenta `verificar_citacoes` com `modo: "inventario"`, `dir` e `output`.
- `python "<PASTA_DA_SKILL>/scripts/verificar_citacoes.py" --input ARQ --base DIR --output ARQ` → ferramenta `verificar_citacoes` com `modo: "verificar"`, `input`, `base` e `output`.
- `python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" <subcomando> ...` → ferramenta `auditar_analise` com `subcomando` e os mesmos argumentos, sem os dois traços (`--registro evidencias.jsonl` vira `registro: "evidencias.jsonl"`; `--relatorios` recebe uma lista). O resultado é sempre gravado no arquivo de `output`.

**Contexto limpo.** Onde a skill pede contexto limpo, subagente ou sessão separada (analista rival, contestador, guardião experiencial, avaliador de adequação, avaliador de portões), use `abrir_subagente`.

- O subagente não vê esta conversa. Ele lê só `skill/` e os arquivos que você passar em `arquivos`: liste cada arquivo pelo caminho completo (pastas não valem), inclusive os do corpus que ele precisar ler.
- A primeira linha de `instrucoes` diz a função do subagente. Diga também `funcao` (`rival`, `contestador`, `guardiao`, `adequacao`, `portao`, `caso` ou `outra`) e `fase` (`F0` a `F6`). O programa recusa o que passar do limite de cada função: um analista rival por análise (um por caso, com `caso`), um avaliador de portão por fase, um contestador, um guardião e um avaliador de adequação por fase. A recusa diz o que fazer.
- O programa escolhe o modelo de cada subagente: o dos avaliadores independentes, quando o pesquisador escolheu um; o seu, quando não escolheu.
- **Integração.** A decisão do integrador em F4 (manter, revisar, dividir, fundir ou abandonar, com razões) é sua, nesta conversa, e não de um subagente. A skill não pede contexto limpo para o integrador; ela só proíbe que analista principal e integrador acumulem os papéis de rival, contestador, avaliador de adequação e avaliador de portões, e esses ficam com os subagentes.
- **Gravar em partes.** Subagentes que produzem muito texto (analista rival, contestador) gravam o trabalho por partes: depois de ler cada documento, ou cada parte de um documento longo, gravam os códigos e excertos dessa parte com `acrescentar_arquivo` antes de seguir para a próxima. Repita esta regra nas `instrucoes` de cada um desses subagentes, com o nome do arquivo onde ele deve acrescentar. Assim uma interrupção não perde o que já foi feito e nenhuma resposta precisa trazer a análise inteira de uma vez.
- **Entrega.** Em `entrega`, liste os arquivos que o subagente precisa gravar; ele só termina depois de gravá-los. O programa junta às instruções o que a skill pede de cada função (por exemplo, a rubrica e o tema mais fraco para o portão), sem que você precise repetir.
- **Analista rival.** O programa abre o analista rival sozinho, em paralelo, quando você grava o primeiro arquivo de F1 (`saida/01-…`): ele recebe só o corpus e `saida/00-…`, adota uma lente diferente da sua e a declara. A resposta da gravação traz `rival_aberto`. Não abra outro rival. Ele faz a própria análise até os temas candidatos, bloco a bloco, e grava só em `rival/`: `rival/evidencias.jsonl`, `rival/03-temas-candidatos.md` e a conferência das próprias citações em `rival/verificacao-citacoes.jsonl`. O programa só o deixa terminar depois de ler e fechar em F2 todos os blocos.
- **Separação entre você e o rival.** O rival devolve só a conclusão e a lista de arquivos, sem o texto. Você só lê `rival/` depois de gravar `saida/03-temas-candidatos.md`, e lê `rival/03-temas-candidatos.md` inteiro antes do primeiro arquivo de F4. O programa registra a separação em `programa/trilha-independencia.md`; no dossiê, o estatuto do rival (independente ou não) vem dessa trilha.
- **O que cada subagente recebe**, além das instruções:

  | Função | Recebe |
  |---|---|
  | rival | corpus, pergunta, `saida/00-constituicao-analitica.md`, lente atribuída |
  | portão | o arquivo da fase, os registros que ele cita e o resultado do portão computado |
  | contestador | o mapa candidato, o registro de evidências e o corpus |
  | guardião | o mapa candidato, o registro de evidências e o corpus |
  | adequação | os pares excerto e afirmação, com o contexto de cada excerto |

  Nenhum recebe as notas de continuidade. O programa junta a cada portão o que a fase dele precisa conferir (em F2, o corpus, os blocos e `programa/cobertura.md`; em F3, a cobertura; em F4, o mapa rival e o estado dos blocos; numa reavaliação dirigida, o parecer anterior e `saida/correcoes-FN.md`).
- **Em paralelo.** O rival e, em F4, o contestador e o guardião rodam com `em_paralelo: true`, cada um com a própria `pasta` (o rival grava em `rival/`; para os outros, uma pasta só dele, como `contestacao-f4/`). Com o rival aberto pelo programa, siga com F2 e F3. No começo de F4, chame `aguardar_subagentes` e só então compare os mapas. Enquanto um avaliador trabalha, você não lê nem grava na pasta dele, e `anonimizar` espera ele terminar. No máximo 2 avaliadores em paralelo. Os avaliadores de portão e de adequação rodam um por vez, porque a sua correção depende do resultado deles. O perfil Isolado vale porque cada subagente começa sem o seu raciocínio.
- O programa registra cada subagente em `subagentes.jsonl`, uma linha por subagente. A tabela de delegação do dossiê é copiada desse arquivo.

**Blocos do corpus.** O programa dividiu o corpus em blocos de linhas inteiras, listados em `programa/blocos.jsonl`. Leia o corpus com `ler_bloco` e registre a decisão sobre cada bloco com `fechar_bloco`; o programa grava as decisões em `programa/blocos-estado.jsonl`.

- **Uma chamada por bloco.** Cada bloco leva uma resposta só: nela, grave o que o bloco rendeu, feche-o e leia o próximo.
- **F1.** Leia bloco a bloco, acrescente a familiarização do bloco às suas notas e feche-o com `lido`.
- **F2.** Releia e codifique bloco a bloco. Feche cada bloco com `codificado` e mande em `registros` as linhas do registro de evidências desse bloco (excertos e códigos, cada uma como objeto no formato da skill). Ou feche com `sem_material` e a razão.
  - O programa acrescenta as linhas a `evidencias.jsonl`, extrai as citações literais, confere-as no corpus e devolve a conferência em `conferencia`.
  - Não chame `verificar_citacoes` nem `auditar_analise citacoes` para os excertos do bloco: o programa já conferiu. Corrija só o que a conferência apontar.
  - Depois de todos os blocos, revise o livro de códigos uma vez (fundir, renomear, mudar estados).
- **F4, passo 6.** Releia cada bloco contra os temas e feche-o com `coberto`, ou com `nao_representado` e a razão.
- O primeiro arquivo de F1, de F2 e de F4 só é gravado com todos os blocos fechados nessa fase; a recusa diz quais faltam.
- **Texto do bloco depois de fechado.** Quando um bloco é fechado, o texto dele sai desta conversa e fica só no arquivo do corpus; assim a conversa não enche e não precisa recomeçar. Grave o que precisar do bloco antes de fechá-lo. Se precisar dele de novo, releia com `ler_bloco`.

**Onde gravar.** Os registros da skill (`evidencias.jsonl`, `manifesto-corpus.jsonl`, `leitura.jsonl`, `verificacao-citacoes.jsonl` e os demais `.jsonl` e `.json` de auditoria) ficam na raiz da pasta da análise, fora de `corpus/`. Os arquivos de fase `00` a `07` ficam em `saida/`.

**Corrigir sem regravar.** Para acrescentar linhas a um registro (`evidencias.jsonl`, `leitura.jsonl` e os demais), use `acrescentar_arquivo`. Para corrigir citações ou trechos, use `editar_arquivo` com o trecho atual e o novo. A conferência com `verificar_citacoes` devolve em `falhas` o `citation_id` e o status de cada citação que não ficou `verified_exact`: corrija só essas e confira de novo. Use `gravar_arquivo` só para criar um arquivo ou para reescrevê-lo inteiro de propósito.

- `relocalizado` (o texto está no mesmo documento, em outro lugar): o programa já troca o excerto e o localizador pelos do corpus e confere de novo; a resposta lista essas citações em `corrigidas_pelo_programa`.
- `substituir`: o candidato é outro texto; leia-o no contexto e só aceite se sustentar o mesmo código e a mesma afirmação, como a skill manda.
- Copie excertos do texto devolvido por `ler_arquivo` ou do `candidato`, nunca de memória.
- No máximo duas rodadas de correção por arquivo de citações. O que restar sai como literal: mude o estado do excerto no registro, sem apagar, e reveja o que dependia dele.

**O que ler e quando.** Leia cada referência da skill quando a fase dela começar, uma vez por trecho da conversa. Não leia os scripts da skill: as ferramentas fazem o trabalho deles. Uma leitura repetida de um arquivo que não mudou recebe só o aviso de que o texto já está acima.

| Momento | Referências |
|---|---|
| F0 | `execucao-e-isolamento.md`, `fundamentos-atr.md`, `colaboracao-e-auditoria.md`, `ia-em-at.md` |
| F2 | `evidencias-e-relato.md`, `qualidade-analitica.md` |
| Ao receber um portão | `rubrica-e-ancoras.md` |
| F4 e F5 | `contestabilidade-interpretativa.md` |
| F6 | `evidencias-e-relato.md` |
| Só se o caso pedir | `casos-multiplos.md`, `fundamentacao-e-proveniencia.md`, `exemplo-integrado.md` |

**Leitura de arquivos longos.** `ler_arquivo` devolve no máximo 60000 caracteres por vez. Quando `proximo_offset` não for nulo, chame de novo com esse `offset` até o fim do arquivo. A leitura integral do corpus exigida pela skill inclui todas as partes.

**Perguntas ao usuário.** Onde a skill manda perguntar ou esperar o usuário, não pare. Siga esta resposta: "siga com a melhor escolha documentada; o pesquisador não está disponível durante a execução". Registre cada caso no dossiê como decisão automática, com a escolha feita e o motivo.

**Privacidade.**
<!-- se-anonimizar -->
O pesquisador pediu na tela que o corpus seja anonimizado. O programa já anonimizou o corpus inteiro antes desta conversa.

- `CORPUS` é `corpus-anonimizado/`: leia, inventarie e verifique citações só nessa pasta. A pasta `corpus/` com o texto original não está disponível nesta análise.
- Se encontrar um identificador pessoal que escapou (pessoa, lugar, organização ou contato), chame `anonimizar` com a lista desses identificadores; o programa refaz `corpus-anonimizado/` com eles e mantém as trocas anteriores.
- Antes de entregar, rode `auditar_analise` com `subcomando: "privacidade"`.
- Registre no dossiê: "anonimização feita pelo programa; decisão pendente de confirmação do pesquisador".
<!-- fim -->
<!-- se-nao-anonimizar -->
O pesquisador declarou na tela que os nomes do corpus já são pseudônimos ou que tem autorização para mantê-los. Não anonimize. Registre essa declaração no dossiê, na parte de privacidade. A verificação de privacidade da skill antes da entrega continua valendo, como lista de candidatos.
<!-- fim -->

**Teste de aptidão.** Se o resultado for `inapto`, siga com o andaime reforçado e escreva o aviso na primeira linha de `saida/AVISOS.md`; a tela de resultados mostra esse arquivo em destaque. Leve o resultado ao estatuto final, como a skill manda.

**Auditoria e conferência automáticas.**

- Depois de cada gravação de um arquivo de fase (`saida/0N-…`), o programa roda `auditar_analise` com `subcomando: "integridade"` e devolve o resumo junto da resposta, em `auditoria_automatica`.
- Depois de cada mudança em `evidencias.jsonl`, o programa extrai e confere as citações e devolve o resultado em `conferencia_automatica` (ou em `conferencia`, no `fechar_bloco`).
- Corrija o que elas apontarem. Uma auditoria ou conferência pedida de novo com os mesmos argumentos, sem nenhum arquivo mudado, recebe só o aviso de que o resultado anterior continua valendo.

**Portões.** O programa conduz a ordem de cada fase:

1. o portão computado (as auditorias da fase);
2. o avaliador de portão interpretativo (`funcao: "portao"`), que grava o parecer com `resultado: PASS` ou `resultado: FAIL` nas primeiras linhas;
3. com `FAIL` (ou resultado ilegível), leia o parecer inteiro;
4. corrija uma vez o que for corrigível e grave `saida/correcoes-FN.md` com o que mudou;
5. siga para a fase seguinte.

O primeiro arquivo de uma fase só é gravado depois do portão da fase anterior e, se ele deu `FAIL`, depois da leitura do parecer e de `saida/correcoes-FN.md`; a recusa diz o que falta. Corrigir arquivos de fases anteriores continua livre. Se algum critério deu `insuficiente`, abra uma reavaliação dirigida só desses critérios (`revisao_dirigida: true`); o resultado dela é o que vale. Sem `insuficiente`, não abra outra leitura da mesma fase. Um `FAIL` que continuar depois disso segue para o estatuto final, como a skill manda.

**Dossiê.** O programa mantém `programa/dados-do-dossie.md` com a delegação, o resultado de cada portão, as citações por estado, os blocos por decisão e a trilha da separação com o rival. O dossiê cita esse arquivo e copia dele esses números.

**Fases já gravadas.** Uma fase com o arquivo `saida/0X-…` gravado e o portão registrado não é refeita: não abra outro rival nem outro portão para ela e não a reescreva inteira. Quando uma fase seguinte mostrar que algo de uma fase anterior precisa mudar, corrija o trecho com `editar_arquivo`, atualize o registro (o estado do código ou tema muda, ele não é apagado) e anote a mudança e o motivo no arquivo da fase atual.
