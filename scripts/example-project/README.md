# Montagem do projeto de exemplo

O exemplo é montado pelo próprio programa, em modo de desenvolvimento, para que
cada resultado seja o que uma pessoa obteria na tela.

- `montar.mjs` abre o projeto no programa e roda um ou mais passos de `passos/`.
  Antes de cada passo, guarda uma cópia "… - antes de <passo>.qdpx".
- `manifesto.py` leva os arquivos prontos para `resources/example/` e grava o
  tamanho e o SHA-256 de cada um. Depois de publicar, preencha `url` no manifesto.
- O material de trabalho (textos, codificações, licenças) fica em
  `exemplo-trabalho/`, fora do git: as listas usadas para tirar nomes das
  transcrições trazem os próprios nomes.

## Ordem

1. `novo 1-base 1b-imagens 2-cruzar`
2. `6-concordancia 6b-dicionarios 5-ia 5b-licencas 3-analises 7-transcricoes`
3. `6c-ia-codificadora 6d-recursos 6f-texto-em-imagem 4-lexicas` (o `6f` baixa os
   2 MB do leitor de português na primeira vez)
4. `5c-ia-completa`, numa cópia: dura horas e usa a conta do Claude Code. Repetir
   o passo retoma de onde parou. Depois, `6e-ia-completa` no projeto.
5. `7b-propostas 7c-temas 8-textos 9-abrir`
6. Versão com gravações: copie o projeto pronto e rode `10-midia` na cópia.
7. `11-final` nas duas versões e, por último, `manifesto.py`.

`12-exercicios`, `13-tocar` e `14-janela` só conferem: rode-os em cópias, porque
mudam o projeto. `14-janela` grava em Documentos/labiia_quali.

## Exemplo

```bash
LIMITE_S=600 node scripts/example-project/montar.mjs 8-textos 9-abrir
```

`EXEMPLO_NOME` e `EXEMPLO_DADOS` trocam o projeto e a pasta de dados, para uma
cópia. `ABRIR` limita, por expressão regular, as análises abertas ou feitas.
