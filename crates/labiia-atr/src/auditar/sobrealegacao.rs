//! The `sobrealegacao` subcommand: generalisation, causality, quantification
//! and vocabulary that does not fit a reflexive thematic analysis, sentence
//! by sentence, outside quotations. Each item asks the analyst to keep it
//! with its evidence, narrow it or cut it.

use super::{find_iter, is_match, name_of, py_re, read_unguarded, sem_citacoes, split, AuditArgs, AuditOutcome};
use crate::py::{py_splitlines, py_strip, take_chars, Crash};
use fancy_regex::Regex;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::LazyLock;

/// `PADROES_SOBREALEGACAO`, in the script's order, under IGNORECASE.
static PADROES: LazyLock<Vec<(&'static str, Regex)>> = LazyLock::new(|| {
    [
        (
            "generalização",
            r"\btod[oa]s\s+[oa]s\b|\bsempre\b|\bnunca\b|\bninguém\b|\ba maioria\b|\bem geral\b|\bunânim\w*|\bpredominant\w*|\bdominante\w*|\bo eleitor\b|\bos brasileiros\b|\ba população\b",
        ),
        (
            "causalidade",
            r"\bcausa[mr]?\b|\bleva[m]?\s+[aà]\b|\bprovoca[m]?\b|\bresulta[m]?\s+em\b|\bpor causa de\b|\btende[m]?\s+a\b|\bdetermina[m]?\b|\bprova[m]?\s+que\b|\bdemonstra[m]?\s+que\b|\bcomprova[m]?\b|\bexplica[m]?\s+por\s+que\b|\bfaz(?:em)?\s+com\s+que\b|\bgarante[m]?\b",
        ),
        ("quantificação", r"\d+\s?%|\b\d+\s+(?:de|dos|das)\s+\d+\b|\bminoria\b"),
        (
            "vocabulário incompatível com ATR",
            r"\bemerg\w+|\bsaturaç\w+|\bvi[ée]s\b|\bvieses\b|\bvariáve(?:l|is)\s+(?:in)?dependentes?\b|\bcorrelacion\w+|\bconfiabilidade\b|\brepresentativ\w+|\bgeneraliz\w+|\btriangulaç\w+|\bconsenso entre\b|\bconcordância entre\b",
        ),
    ]
    .into_iter()
    .map(|(classe, padrao)| (classe, py_re(padrao, true)))
    .collect()
});
/// `re.split(r"(?<=[.!?;])\s+", ...)`: sentences.
static RE_FRASE: LazyLock<Regex> = LazyLock::new(|| py_re(r"(?<=[.!?;])\s+", false));
/// A term used to refuse ("não busquei saturação") is usually legitimate.
static RE_NEGACAO: LazyLock<Regex> =
    LazyLock::new(|| py_re(r"\b(não|sem|nem|nenhum\w*|recus\w+|evit\w+)\b", true));

const ORIENTACAO: &str = "Cada item pede uma de três respostas: manter com a evidência que sustenta, restringir ou cortar. Termos negados ou citados para recusar não são falha.";

fn itens(raiz: &Path, relatorios: &[String]) -> Result<Vec<Value>, Crash> {
    let mut itens = Vec::new();
    for rel in relatorios {
        let texto = read_unguarded(raiz, rel)?;
        let name = name_of(rel);
        for (i, linha) in py_splitlines(&texto).into_iter().enumerate() {
            let sem = sem_citacoes(linha)?;
            for frase in split(&RE_FRASE, &sem)? {
                for (classe, padrao) in PADROES.iter() {
                    for encontro in find_iter(padrao, frase)? {
                        let antes = &frase[..encontro.start()];
                        itens.push(json!({
                            "classe": classe,
                            "termo": encontro.as_str(),
                            "onde": format!("{name}:{}", i + 1),
                            "frase": take_chars(py_strip(frase), 240),
                            "negado_na_frase": is_match(&RE_NEGACAO, antes)?,
                        }));
                    }
                }
            }
        }
    }
    Ok(itens)
}

/// Exit code 1 with items, 0 without.
pub(super) fn sobrealegacao(args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    if args.relatorio.is_empty() {
        return Err("falta o argumento relatorio".into());
    }
    let itens = itens(raiz, &args.relatorio)?;
    let exit_code = if itens.is_empty() { 0 } else { 1 };
    Ok(AuditOutcome::written(json!({ "orientacao": ORIENTACAO, "itens": itens }), exit_code))
}
