# Recursos das análises léxicas

Arquivos que o labiia_quali usa para preparar o corpus e desenhar os testes
léxicos. Eles vão junto com o programa, fora do arquivo compactado do app,
porque o R precisa lê-los diretamente.

| Pasta | Conteúdo | Origem e licença |
|---|---|---|
| `dictionaries/` | Dicionários de formas, lemas e classes gramaticais (`lexique_pt`, `lexique_en`, `lexique_sp`), expressões compostas e `key.cfg` (classes ativas e suplementares) | IRaMuTeQ, de Pierre Ratinaud (GPL). O dicionário português é a versão revisada usada pelo labiia_lex. O francês do IRaMuTeQ foi construído a partir do Lexique 3 (lexique.org). |
| `stopwords/pt.txt`, `en.txt`, `es.txt` | Palavras vazias do Snowball, as mesmas que o pacote R `stopwords` entrega ao labiia_lex | Projeto Snowball (licença BSD) |
| `stopwords/visual_*.txt`, `allow_*.txt` | Palavras retiradas dos gráficos e nuvens (palavras vazias, marcas de conversa como "né" e "aí") e palavras curtas mantidas ("ia", "sus") | labiia_lex (GPL-3.0 ou posterior), exportadas da sua política de stopwords para que o labiia_quali mostre as mesmas palavras |
| `stopwords/lexicon_pt.txt` | Formas e lemas das classes suplementares do dicionário português do IRaMuTeQ (com e sem acento), que o labiia_lex tira dos bigramas e trigramas | Exportada da função `build_portuguese_stopwords_from_lexicon` do labiia_lex (GPL-3.0 ou posterior), sobre o dicionário do IRaMuTeQ (GPL) |
| `lexicons/oplexicon.csv` | Léxico de polaridade do português (OpLexicon), usado no Sentimento | OpLexicon, de Souza, Vieira e colaboradores (PUCRS), na cópia distribuída com o labiia_lex, sob a **CC BY-NC-SA 2.5 BR** (não permite uso comercial). Citar: Souza M., Vieira R. (2012), "Sentiment Analysis on Twitter Data for Portuguese Language", PROPOR 2012 |
| `lexicons/elhpolar_es.lex` | Léxico de polaridade do espanhol (ElhPolar 1.0), usado no Sentimento em espanhol, sem nenhuma alteração | ElhPolar, de Xabier Saralegi e Iñaki San Vicente (Fundação Elhuyar), sob a LGPLLR; o texto da licença está em `lexicons/LGPLLR.txt`. Citar: Saralegi X., San Vicente I. (2013), "Elhuyar at TASS 2013", XXIX Congreso de la SEPLN, p. 143-150 |
| `yake/` | Palavras vazias do YAKE (pt, en, es) | Biblioteca yake 0.7.3 (LGPL-3.0) |
| `synonyms/pt.syn.br` | Sentidos, sinônimos e termos próximos do português, para os "Termos parecidos" da busca (feito por `scripts/build-synonyms.mjs`) | OpenWN-PT, de Valeria de Paiva e Alexandre Rademaker (**CC BY-SA 3.0**; o arquivo de dados segue a mesma licença), com as relações da Princeton WordNet 3.0; ver `synonyms/LICENSE-pt.txt` |
| `synonyms/es.syn.br` | O mesmo, em espanhol | Multilingual Central Repository 3.0, de Gonzalez-Agirre, Laparra e Rigau (CC BY 3.0), com as relações da Princeton WordNet 3.0; ver `synonyms/LICENSE-es.txt` |
| `synonyms/en.syn.br` | O mesmo, em inglês | Princeton WordNet 3.0 (licença WordNet 3.0); ver `synonyms/LICENSE-en.txt` |
| `R/` | Scripts R dos testes | Adaptados do labiia_lex e do IRaMuTeQ |
| `R/iramuteq/` | `CHD.R`, `chdtxt.R`, `anacor.R`, `Rgraph.R`, `chdfunct.R`: a classificação hierárquica descendente (método Reinert) e seus gráficos. Uma correção em `chdtxt.R` (`getfille`): o 0 que marca classe sem filhas não é mais lido como classe, o que fazia a classificação dupla parar com erro | IRaMuTeQ, de Pierre Ratinaud (GPL), nas versões usadas pelo labiia_lex |

Os dicionários e as listas do Snowball entram na preparação do corpus. Ao
atualizar um deles, aumente `PREPARATION_VERSION` em
`src/main/lexical/corpus/prepare.ts`: assim os corpora já guardados no cache
são preparados de novo com os arquivos novos. As listas `visual_*` e
`allow_*` só valem na hora de mostrar os resultados e não pedem isso.
