//! The `sobrealegacao` subcommand: generalisation, causality, quantification
//! and vocabulary that does not fit a reflexive thematic analysis, sentence
//! by sentence, outside quotations. Each item asks the analyst to keep it
//! with its evidence, narrow it or cut it.

use super::idioma::{idioma_de, Idioma};
use super::{find_iter, is_match, name_of, py_re, read_unguarded, sem_citacoes, split, AuditArgs, AuditOutcome};
use crate::py::{py_splitlines, py_strip, take_chars, Crash};
use fancy_regex::Regex;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::LazyLock;

/// `PADROES_SOBREALEGACAO`, in the script's order, under IGNORECASE.
type Padroes = Vec<(&'static str, Regex)>;

fn padroes(lista: [(&'static str, &str); 4]) -> Padroes {
    lista.into_iter().map(|(classe, padrao)| (classe, py_re(padrao, true))).collect()
}

static PADROES: LazyLock<Padroes> = LazyLock::new(|| {
    padroes([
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
    ])
});
/// The same four classes for a report in Spanish, with the words of Latin
/// America and of Spain. The classes keep their Portuguese name here and are
/// translated with the messages.
static PADROES_ES: LazyLock<Padroes> = LazyLock::new(|| {
    padroes([
        (
            "generalização",
            r"\btod[oa]s\s+l[oa]s\b|\bsiempre\b|\bnunca\b|\bjamás\b|\bnadie\b|\bla mayoría\b|\ben general\b|\bunánim\w*|\bpredomin\w*|\bdominante\w*|\bel votante\b|\bel elector\b|\bla población\b",
        ),
        (
            "causalidade",
            r"\bcausan?\b|\bcausar\b|\blleva[n]?\s+a\b|\bprovoca[n]?\b|\bresulta[n]?\s+en\b|\bpor culpa de\b|\btiende[n]?\s+a\b|\bdetermina[n]?\b|\bprueba[n]?\s+que\b|\bdemuestra[n]?\s+que\b|\bcomprueba[n]?\b|\bexplica[n]?\s+por\s+qué\b|\bhace[n]?\s+que\b|\bgarantiza[n]?\b",
        ),
        ("quantificação", r"\d+\s?%|\b\d+\s+de\s+(?:l[oa]s\s+)?\d+\b|\bminoría\b"),
        (
            "vocabulário incompatível com ATR",
            r"\bemerg\w+|\bsaturaci\w+|\bsesgos?\b|\bvariables?\s+(?:in)?dependientes?\b|\bcorrelacion\w+|\bcorrelación\b|\bconfiabilidad\b|\bfiabilidad\b|\brepresentativ\w+|\bgeneraliz\w+|\btriangulaci\w+|\bconsenso entre\b|\bconcordancia entre\b|\bacuerdo entre\b",
        ),
    ])
});
/// And for a report in English.
static PADROES_EN: LazyLock<Padroes> = LazyLock::new(|| {
    padroes([
        (
            "generalização",
            r"\ball\s+(?:of\s+)?the\b|\balways\b|\bnever\b|\bnobody\b|\bno one\b|\beveryone\b|\bthe majority\b|\bmost\s+(?:people|participants|respondents|interviewees)\b|\bin general\b|\bunanim\w*|\bpredomin\w*|\bdominant\w*|\bthe voter\b|\bthe population\b",
        ),
        (
            "causalidade",
            r"\bcauses?\b|\bcaused\b|\bleads?\s+to\b|\bled\s+to\b|\bprovokes?\b|\bresults?\s+in\b|\bbecause of\b|\btends?\s+to\b|\bdetermines?\b|\bproves?\s+that\b|\bdemonstrates?\s+that\b|\bconfirms?\s+that\b|\bexplains?\s+why\b|\bguarantees?\b",
        ),
        ("quantificação", r"\d+\s?%|\b\d+\s+(?:out\s+)?of\s+(?:the\s+)?\d+\b|\bminority\b"),
        (
            "vocabulário incompatível com ATR",
            r"\bemerg\w+|\bsaturat\w+|\bbias(?:es|ed)?\b|\b(?:in)?dependent\s+variables?\b|\bcorrelat\w+|\breliability\b|\brepresentative\w*|\bgenerali[sz]\w+|\btriangulat\w+|\bconsensus (?:among|between)\b|\bagreement (?:among|between)\b",
        ),
    ])
});
/// `re.split(r"(?<=[.!?;])\s+", ...)`: sentences.
static RE_FRASE: LazyLock<Regex> = LazyLock::new(|| py_re(r"(?<=[.!?;])\s+", false));
/// A term used to refuse ("não busquei saturação") is usually legitimate.
static RE_NEGACAO: LazyLock<Regex> =
    LazyLock::new(|| py_re(r"\b(não|sem|nem|nenhum\w*|recus\w+|evit\w+)\b", true));

static RE_NEGACAO_ES: LazyLock<Regex> =
    LazyLock::new(|| py_re(r"\b(no|sin|ni|ningún|ningun\w*|rechaz\w+|evit\w+)\b", true));
static RE_NEGACAO_EN: LazyLock<Regex> =
    LazyLock::new(|| py_re(r"\b(no|not|without|nor|none|refus\w+|reject\w+|avoid\w+)\b|n['’]t\b", true));

const ORIENTACAO: &str = "Cada item pede uma de três respostas: manter com a evidência que sustenta, restringir ou cortar. Termos negados ou citados para recusar não são falha.";

fn itens(raiz: &Path, relatorios: &[String], idioma: Idioma) -> Result<Vec<Value>, Crash> {
    let (padroes, negacao) = match idioma {
        Idioma::Pt => (&PADROES, &RE_NEGACAO),
        Idioma::Es => (&PADROES_ES, &RE_NEGACAO_ES),
        Idioma::En => (&PADROES_EN, &RE_NEGACAO_EN),
    };
    let mut itens = Vec::new();
    for rel in relatorios {
        let texto = read_unguarded(raiz, rel)?;
        let name = name_of(rel);
        for (i, linha) in py_splitlines(&texto).into_iter().enumerate() {
            let sem = sem_citacoes(linha)?;
            for frase in split(&RE_FRASE, &sem)? {
                for (classe, padrao) in padroes.iter() {
                    for encontro in find_iter(padrao, frase)? {
                        let antes = &frase[..encontro.start()];
                        itens.push(json!({
                            "classe": classe,
                            "termo": encontro.as_str(),
                            "onde": format!("{name}:{}", i + 1),
                            "frase": take_chars(py_strip(frase), 240),
                            "negado_na_frase": is_match(negacao, antes)?,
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
    let itens = itens(raiz, &args.relatorio, idioma_de(args))?;
    let exit_code = if itens.is_empty() { 0 } else { 1 };
    Ok(AuditOutcome::written(json!({ "orientacao": ORIENTACAO, "itens": itens }), exit_code))
}
