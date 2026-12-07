# Licença e atribuição: Análise Temática Reflexiva (ATR)

O código desta pasta (`crates/labiia-atr/`) reescreve em Rust scripts da skill
**Análise Temática Reflexiva**, versão 2.0.0:

> Sampaio, Rafael. *Análise Temática Reflexiva*. Skill para agentes de IA.
> Versão 2.0.0, 2026. https://github.com/labiia-lab/analise-tematica-reflexiva

- Autor: Rafael Cardoso Sampaio / labiia-lab.
- Commit de origem: `3fb9a8984ad2d75e24e50fe1e076c0eb24a7fef9`.
- Licença: Creative Commons Attribution 4.0 International (CC BY 4.0),
  https://creativecommons.org/licenses/by/4.0/legalcode.pt
  (texto em inglês: https://creativecommons.org/licenses/by/4.0/legalcode).

## O que foi modificado

| Arquivo da skill | Arquivo aqui | Mudança |
|---|---|---|
| `scripts/verificar_citacoes.py` | `src/citacoes.rs`, `src/difflib.rs` | Tradução para Rust, com as mesmas situações, contagens, localizadores e códigos de saída. A semelhança reproduz o `difflib.SequenceMatcher` do Python. As mensagens de erro não citam nomes de arquivo, e a fonte de cada citação precisa ficar dentro da pasta da análise. |
| `scripts/auditar_analise.py` | `src/auditar/` | Tradução para Rust, com os mesmos códigos de erro e de aviso, mensagens, saídas e códigos de saída. Os caminhos nunca saem da pasta da análise, e onde o script pararia com uma exceção a reescrita devolve um erro curto, sem conteúdo de arquivo. As demais diferenças estão no início de `src/auditar/mod.rs`. |
| `testes/test_verificar_citacoes.py`, `testes/test_scripts.py` | `tests/citacoes.rs` | Os mesmos casos e valores esperados, em Rust. |
| `testes/test_auditar_analise.py` | `tests/auditar_comandos.rs`, `tests/auditar_registro.rs` | Os mesmos casos e valores esperados, em Rust. |

A skill em si é distribuída sem alteração, com a sua própria licença.

A CC BY 4.0 permite copiar, redistribuir e adaptar o material para qualquer
fim, desde que se dê o crédito adequado, se indique a licença e se informe
se houve mudanças. O material é oferecido como está, sem garantias.

---

# Licence and attribution: Reflexive Thematic Analysis (ATR)

The code in this folder rewrites in Rust scripts from the **Análise Temática
Reflexiva** skill, version 2.0.0, by Rafael Cardoso Sampaio / labiia-lab
(commit `3fb9a8984ad2d75e24e50fe1e076c0eb24a7fef9`), licensed under Creative
Commons Attribution 4.0 International (CC BY 4.0),
https://creativecommons.org/licenses/by/4.0/legalcode. The changes are listed
in the table above: `verificar_citacoes.py` and `auditar_analise.py`
translated to Rust with the same statuses, codes, counts, locators and exit
codes; error messages without file names or file content; and every path
must stay inside the analysis folder. The material is
provided as is, without warranties.
