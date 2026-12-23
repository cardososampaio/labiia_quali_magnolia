# Análise temática conduzida pelo programa

Situação: desenho para aprovação. Nada deste documento está implementado.

## 1. O que muda para quem usa

- A análise temática em Extra alto termina em **no máximo metade do tempo** de hoje, no mesmo documento.
- Nenhuma fase avança sem evidência: todo trecho do corpus tem excertos conferidos ou uma justificativa, revista por uma segunda leitura.
- Todo excerto entre aspas no relatório vem do corpus, copiado pelo programa.
- A tela, a pergunta, a escolha do modelo, os arquivos `00` a `07` e o envio dos temas ao projeto continuam os mesmos.

## 2. Por que

Hoje o modelo conduz tudo: decide o próximo passo, abre arquivos, fecha blocos e chama avaliadores. Três corridas longas, em esforço baixo, mostram o custo disso:

| O que se viu | Medida |
|---|---|
| Passos mecânicos | Na corrida completa, 145 das 176 chamadas do analista principal produziram menos de 200 tokens e somaram metade do tempo dele |
| Releituras | 45 leituras de bloco, onde 15 bastariam |
| Espera | Analista principal parado em um terço do tempo |
| Codificação vazia | Numa corrida, todos os blocos foram fechados como "codificado" sem excerto algum |
| Citações do rival | 38 de 38 falharam por formato: caminho com a pasta (`corpus-anonimizado/D001.txt`) ou nome do arquivo no lugar do identificador da fonte |
| Avaliação de arquivo inexistente | Na corrida completa, 4 de 11 avaliações de portão começaram antes de o arquivo da fase existir |

**Limite desta evidência.** Não há corrida em Alto ou Extra alto com medição por chamada. As falhas estão no programa e valem para qualquer esforço; a frequência delas em esforços maiores não foi medida.

## 3. Objetivos e limites

**Objetivos**
1. Metade do tempo ou menos, em Extra alto, com o mesmo documento e a mesma profundidade.
2. Cobertura e lastro garantidos pelo programa.
3. Todas as regras da skill preservadas: rival, contestação, guardião, adequação, dois portões por fase, estatuto final.

**Fora do escopo**
- Mudar o texto da skill (`resources/ai/analise-tematica-reflexiva/`).
- Mudar a análise de conteúdo, a anonimização ou as conexões de IA.
- Mudar a lógica de `crates/labiia-atr`, que precisa dar os mesmos resultados dos scripts da skill.
- Variar o esforço no meio de uma conversa.

**O que não pode acontecer**
- Fixar número mínimo de excertos, códigos ou temas.
- Repetir uma fase até ela passar, ou transformar reprovação em aprovação.
- Cortar corpus ou registro em silêncio porque não coube.
- O rival receber algo do analista principal além da constituição (F0), ou o principal ver o rival antes de F4.

## 4. Abordagens

| | Como é | Por que sim ou não |
|---|---|---|
| Só as correções | O modelo continua conduzindo; o programa recusa trabalho vazio | Melhora a qualidade, mas não chega à metade do tempo |
| **O programa conduz (escolhida)** | O programa executa uma sequência fixa de passos; cada passo é um pedido curto ao modelo, com os textos já dentro | Elimina o trabalho mecânico e permite codificar blocos ao mesmo tempo |
| Esforço por passo | Baixo no mecânico, Extra alto na interpretação | Depende do serviço e não corrige as falhas |

A análise de conteúdo do programa já funciona como a abordagem escolhida, o que reduz o risco.

## 5. Quem faz o quê

- **O programa:** ordem das fases, leitura e entrega dos textos, conferência das citações, auditorias, abertura dos avaliadores, tabelas, contagens, arquivos de saída e retomada.
- **O modelo:** memos, hipóteses, códigos, temas, contestação, decisões, pareceres e redação.

Regras de todo passo:
- Cada passo é uma **conversa nova**, que recebe só o necessário. A skill já recomenda usar os arquivos como memória entre fases, em vez do que ficou na conversa.
- As instruções de cada passo trazem os trechos da skill daquela fase, lidos da cópia `skill/` da própria análise. A skill continua sendo a única fonte do método.
- A resposta vem em campos definidos. O programa valida os campos; se faltar algo, diz o que falta e pede de novo, no máximo duas vezes.
- **Analista principal:** modelo e esforço escolhidos na tela. **Avaliadores e rival:** o modelo dos avaliadores, por padrão o mesmo em Alto, como já decidido.

## 6. As fases

"Ao mesmo tempo" respeita o limite da seção 8.

### F0 Constituição
1. Teste de aptidão e constituição analítica, ao mesmo tempo. A constituição recebe pergunta, contexto, inventário e o começo de cada documento. O programa preenche perfil, modelo, inventário e delegação.
2. O programa corrige o teste. `parcial` ou `inapto` vira aviso e segue para o estatuto final, como hoje.
3. Portão.

### F1 Familiarização
1. O corpus é lido **por documento inteiro**, em lotes de até 100 mil caracteres, para preservar o andamento da conversa. Cada lote devolve um memo por bloco, tensões, hipóteses e identificadores pessoais que escaparam da anonimização.
2. Se algum identificador escapou, o programa refaz a cópia anonimizada antes de seguir.
3. Uma síntese transversal junta os memos e fixa as hipóteses.
4. `leitura.jsonl` só registra um bloco que foi enviado e recebeu memo.
5. Portão.

O **analista rival** começa ao fim do item 2, para não ler um corpus que ainda vai mudar. Recebe só o corpus e a constituição, e trabalha até os próprios temas candidatos enquanto o principal segue até F3.

### F2 Codificação
1. Blocos codificados ao mesmo tempo. Cada pedido traz a constituição, a síntese de F1, o memo daquele trecho, o bloco com linhas numeradas e algumas linhas vizinhas, só para contexto.
2. O programa confere cada citação na hora. As que falham voltam no mesmo passo com o trecho mais parecido, no máximo duas vezes. A que continuar falhando vira paráfrase e não sustenta tema.
3. Um bloco só fecha de dois modos:
   - **codificado**, com ao menos um excerto literal conferido daquele bloco, ligado a um código;
   - **sem material**, com a razão. Uma segunda leitura, sem ver a primeira, confirma ou codifica.
4. **Revisão conjunta dos códigos, obrigatória.** Uma conversa recebe todos os excertos e códigos e decide o que fundir, renomear, dividir ou recusar, para que a mesma ideia não fique com nomes diferentes em blocos diferentes. O programa confere que nenhum código sumiu: cada um continua ativo ou tem destino e motivo.
5. **Só na Aprofundada:** uma segunda passada pelos blocos com os códigos já revistos, para achar o que a primeira não viu.
6. Portão, com o corpus e o mapa de cobertura.

### F3 Temas candidatos
1. Uma conversa recebe constituição, síntese e registro completo e propõe os temas: conceito, afirmação, códigos, fronteira, tensão e aposta.
2. Portão. Tema classificado como resumo de tópico é reconstruído antes de F4.

### F4 Contestação
1. O **contestador** primeiro recebe só nome, conceito e afirmação de cada tema e escreve as condições de derrota. Só depois recebe registro e corpus para buscar contraevidência e fazer os testes de exclusão e fusão.
2. O **guardião** aponta perdas e ambiguidades ao mesmo tempo que o contestador. Na Essencial, os dois podem ser um só passe, como a skill permite; na Aprofundada, são dois.
3. O programa libera o mapa do rival. O analista principal compara os mapas e decide manter, revisar, dividir, fundir ou abandonar cada tema.
4. Releitura de todos os blocos contra o mapa revisto, ao mesmo tempo: `coberto` ou `não representado`, com o excerto.
5. Decisão final do analista principal sobre o que ficou de fora.
6. Portão.

### F5 Temas finais
1. Passaportes dos temas e destino de cada hipótese de F1. A genealogia é gerada do registro.
2. **Adequação:** o avaliador recebe excerto, contexto e afirmação, sem o nome do tema. `não se relaciona` e `tensiona` voltam para correção.
3. Portão.

### F6 Relato
1. O analista principal escreve o relatório e indica os excertos pelo identificador, como `{{Q012}}` ou `{{Q012|trecho}}`. O programa insere o texto e o localizador. Ele recusa identificador inexistente, não conferido, ou trecho que não esteja no excerto.
2. Portão, correção e auditorias finais.
3. O programa monta o dossiê com delegação, portões, citações, cobertura e trilha do rival. O modelo escreve só as respostas aos alertas, as decisões adversariais e os limites.
4. O estatuto final é calculado dos resultados. "Completa" só aparece com todos os portões aprovados e leitura integral.

## 7. Portões e correção

- O portão só abre depois que os arquivos da fase existem.
- O avaliador dá nota e trecho por critério e aponta o tema mais fraco e o problema mais grave. O programa calcula o resultado: qualquer `insuficiente` é `FAIL`.
- `frágil` ou `insuficiente` gera **uma** correção. A correção é uma lista de mudanças que o programa aplica; `correcoes-FN.md` mostra o que de fato mudou, e não só o que o modelo disse ter mudado.
- Só `insuficiente` gera reavaliação, uma vez, restrita a esses critérios. Se continuar, a análise segue e o `FAIL` vai para o estatuto final.
- A correção pode mudar códigos e temas de fases anteriores, porque o método é recursivo. Nada é apagado: muda de estado.
- Parecer inválido depois de duas novas tentativas conta como `FAIL` por avaliação não feita, e o dossiê diz isso.

## 8. Pedidos ao mesmo tempo, falhas e retomada

- **Limite:** até 6 pedidos simultâneos no total, somando principal e rival. No Ollama, 1. Quando há fila, o rival cede a vez ao analista principal, porque só o principal segura o passo seguinte.
- **Passo adiantado:** enquanto o portão avalia, o passo seguinte já é pedido, sobre uma cópia do que está em avaliação. A resposta só é usada se o pedido, depois do portão, for igual palavra por palavra ao que foi enviado; se o portão mudou algo, o passo é refeito. Vale de F0 a F4 e não existe no Ollama. O dossiê marca os passos adiantados. O custo é gastar à toa os pedidos adiantados quando o portão pede correção.
- **Recusa por excesso de pedidos:** no plano do ChatGPT, o programa hoje trata qualquer recusa desse tipo como limite do plano e pausa. Com pedidos simultâneos, ele espera os outros terminarem e tenta de novo, um por vez. Só pausa se a recusa se repetir com um pedido só.
- **Passo que falha** depois das novas tentativas: codificação ou decisão do analista principal pausa a análise com uma mensagem clara; nunca segue com resultado vazio.
- **Retomada:** cada passo concluído é gravado. Pausar, fechar o programa ou atingir o limite do plano só refaz os pedidos que estavam em andamento.
- **Corpus grande:** texto que não cabe no modelo é dividido em lotes; registro que não cabe passa por uma síntese por documento. As duas situações ficam declaradas no dossiê.
- **Análises já criadas** continuam e são retomadas com as regras com que começaram.

## 9. O que aparece na tela

As etapas continuam F0 a F6. A linha de atividade passa a dizer, por exemplo:

```
● Codificação
  Codificando os blocos 4, 5 e 6 de 10
  Analista rival: bloco 3 de 10
```

A estimativa antes de rodar passa a ser calculada pelos passos, que agora são conhecidos.

## 10. Entregas

**Entrega 1. Correções no fluxo atual.** Pequena e útil por si só, mesmo que o fluxo novo não seja aprovado. As mesmas regras valem no fluxo novo.
- Aceitar o arquivo da fonte com ou sem a pasta e o nome do arquivo no lugar do identificador, corrigindo o registro antes de conferir.
- Recusar "codificado" sem excerto literal conferido no bloco.
- Recusar portão, contestação e adequação sem o arquivo a avaliar.
- Ao fechar um bloco, já devolver o texto do próximo.

**Entrega 2. Prova curta.** Só F1 e F2 no modo novo, com um documento e em Extra alto. Compara tempo, cobertura e qualidade dos códigos antes de construir o resto. É descartável se não convencer.

**Entrega 3. Fluxo completo**, F0 a F6, com o rival, a tela, a estimativa e o manual.

**Entrega 4. Comparação final** e troca do fluxo das análises novas. Até ela ser aceita, as análises novas continuam no fluxo atual.

## 11. Como saber que deu certo

Mesmo documento, pergunta e profundidade, analista principal em Extra alto e avaliadores em Alto: uma corrida no fluxo atual com a entrega 1 e uma no fluxo novo.

| Critério | Aceite |
|---|---|
| Tempo em execução | No máximo metade da corrida de referência |
| Blocos | 100% codificados com excerto conferido ou "sem material" confirmado |
| Citações literais do relatório | 100% conferidas |
| Citações do rival | Nenhuma falha por formato |
| Portões | Nenhum aberto sem o arquivo da fase |
| Independência do rival | Demonstrada pela trilha |
| Resumos de tópico entre os temas finais | Não mais que na referência |
| Leitura humana | O responsável compara os dois relatórios sem saber qual é qual |

Uma corrida de cada lado mostra a direção, não a variação entre corridas. Se o tempo ficar perto do limite, repetir antes de decidir.

**Teste no programa aberto.** As entregas 2 e 4 são testadas no programa, com as conexões já feitas pelo responsável:
- ChatGPT como serviço principal da comparação;
- OpenCode Go, se estiver conectado, só para conferir que o fluxo funciona em outro formato de serviço;
- pasta de dados separada e cópia do projeto, para não tocar nas análises nem nos projetos originais;
- primeiro um corpus curto inventado, para achar defeitos gastando pouco do plano; depois o documento escolhido pelo responsável, cujo texto é enviado ao serviço;
- conferir também pausar, fechar, reabrir e retomar, e enviar os temas ao projeto.

**Contraprovas automáticas,** com um modelo simulado:
- codificação vazia nunca chega a F3;
- citação inventada nunca chega ao relatório;
- o pedido do rival nunca contém texto do analista principal além de F0;
- portão reprovado duas vezes nunca vira "completa";
- interromper em qualquer passo e retomar dá o mesmo resultado, sem repetir passo concluído.

**Medidas.** Três entrevistas inventadas (13 mil caracteres, 3 blocos), Essencial, gpt-6-luna, principal em Extra alto e avaliadores em Alto:

| Versão do fluxo | Tempo | Chamadas | Temas finais | Portões aprovados |
|---|---|---|---|---|
| Até 4 pedidos, passo seguinte só depois do portão | 37 min | 45 | 6 | 7 de 7 |
| Até 6 pedidos, passo seguinte adiantado durante o portão | 25 min | 39 | 4 | 7 de 7 |

Nas duas, toda citação do relatório estava palavra por palavra no documento. É uma corrida de cada versão: parte da diferença de tempo vem de haver menos respostas refeitas e menos temas, e não só do adiantamento. A segunda não teve correção de portão antes de F5, que é o caso em que o adiantamento mais rende.

**O que falta medir.** O fluxo anterior não foi medido com este corpus, então a redução pela metade ainda não está demonstrada. Também faltam um corpus grande, um documento real e outro serviço. Os blocos correm em paralelo, mas os passos que leem o registro inteiro crescem com o corpus. Reduzir portões ou esforço do analista principal não está entre os ajustes de tempo.

## 12. Escolhas feitas aqui, para conferir

1. **Vários casos** (cidades, grupos): o fluxo novo analisa o corpus como um conjunto e declara isso no dossiê. Quem precisa de isolamento entre casos roda uma análise por caso. A síntese comparativa automática fica para depois.
2. **F1 por documento inteiro e F2 por bloco:** a primeira leitura guarda o andamento da conversa; a segunda dá atenção igual a cada trecho.
3. **Segunda leitura de "sem material"** nas duas profundidades, porque um bloco descartado por engano não reaparece depois.
4. **O rival continua em Alto**, como já decidido.
5. **Limite de 6 pedidos simultâneos.** Muda uma decisão anterior, que era de no máximo 2 avaliadores ao lado do analista principal (3 conversas). O motivo é codificar blocos ao mesmo tempo sem parar o rival. Gasta o limite do plano mais depressa; o número é um ponto de partida, a ajustar na entrega 2.
6. **Leitura de F1 em lotes grandes.** Também muda a regra atual, de ler bloco a bloco. O risco é o meio de um documento longo receber menos atenção; o memo obrigatório por bloco e a codificação bloco a bloco em F2 existem para conter isso.

## 13. Para quem implementa

- Motor novo ao lado do atual, escolhido por `atrFlow: 3` em `run.ts`; `atrFlow: 2` fica só para retomar análises antigas. Código em pasta própria dentro de `src/helper/ai/`, no molde de `ac.ts`.
- A correção do registro (entrega 1) fica no ajudante, antes da gravação, e nunca em `crates/labiia-atr`: `scripts/ai/atr-parity.mjs` exige os mesmos resultados dos scripts da skill.
- Reaproveitar `blocks.ts`, `checkEvidence`, `fixRelocated`, a trilha e a cobertura. Manter nomes e formato de `evidencias.jsonl` e `verificacao-citacoes.jsonl`, que `atr-to-project.ts` lê.
- Resposta em campos por uma ferramenta única de entrega, aceitando também JSON no texto: a chamada à Anthropic não pode forçar ferramenta. O modelo local sem ferramentas usa a segunda forma.
- `programa/` só aceita os nomes listados no Rust; o arquivo dos passos concluídos precisa entrar nessa lista.
- `state` e gravações simultâneas seguem a fila que já existe em `run.ts`.
- `callCap` e `estimateAtr` precisam dos números novos; `run-steps.ts` mostra hoje no máximo 3 atividades.
- Registrar cada chamada em `chamadas.jsonl` com o nome do passo, sem texto do corpus.
- Textos de tela por `t()`, nas chaves `labiia.*`; manual e `CHANGELOG.labiia.md` na entrega 3.
