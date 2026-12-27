# Problemas registrados para versões futuras

Problemas confirmados, que não foram corrigidos porque são independentes do que
estava em andamento. Cada item diz o efeito para quem pesquisa. Ao corrigir um
deles, retire-o daqui e registre a correção em `CHANGELOG.labiia.md`.

## O modo Binário não é guardado com a análise

- **Onde:** Códigos nos documentos, Resultados nos documentos e Coocorrências de
  códigos.
- **Efeito:** uma tabela salva em Binário reabre em Contagens. Os números estão
  certos, mas a pessoa pode ler contagens achando que vê presença ou ausência. O
  relatório tem uma opção própria e não é afetado.
- **Causa:** a escolha fica só na tela e não entra na configuração gravada. O
  comportamento vem do Magnolia.

## O total em Binário não diz quantas pessoas são

- **Onde:** as mesmas tabelas, agrupadas por casos ou por característica.
- **Efeito:** o total conta colunas com o código. Agrupado por casos, a coluna
  Outros soma 1 aos participantes; agrupado por característica, o total é de
  valores, e não de pessoas. Falta um número de participantes distintos.

## Sínteses de casos unidos no mesmo projeto

- **Onde:** Matriz de estrutura, depois de unir dois casos no painel Casos.
- **Efeito:** nada se perde, mas a síntese do caso que saiu fica numa linha
  marcada como excluída, e a pessoa precisa copiá-la para a linha do caso que
  ficou. Juntar os textos sozinho mudaria o que ela escreveu; o programa poderia
  oferecer a junção.

## Análises com IA não aceitam filtro por caso

- **Onde:** análise de conteúdo e análise temática com IA.
- **Efeito:** leem o documento inteiro, com a fala da moderação e de todos. A
  tela não oferece o filtro e o manual avisa, então nada se perde em silêncio,
  mas não dá para analisar só um participante de um grupo focal.

## Filtros por caso em análises trazidas de outra cópia

- **Onde:** mesclar projetos, quando um caso da outra cópia é juntado a um daqui.
- **Efeito:** uma análise salva que filtra pelo caso da outra cópia deixa de
  encontrá-lo. A Matriz de estrutura já segue o caso que ficou; os filtros das
  outras análises, não.
