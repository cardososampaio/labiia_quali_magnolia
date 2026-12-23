//! The `privacidade` subcommand: candidates for personal identifiers in the
//! `.md` files of the output folder (e-mail, phone, CPF, social profile,
//! names given by the user and capitalised words that may be names). It
//! lists candidates and decides nothing.

use super::idioma::{idioma_de, Idioma};
use super::{arquivos_md, find_all, find_iter, is_match, py_re, read_md, read_unguarded, required, sub};
use super::{AuditArgs, AuditOutcome};
use crate::py::{py_rstrip, py_split, py_splitlines, py_strip, Crash};
use crate::pyre::contains_name;
use fancy_regex::Regex;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::sync::LazyLock;

/// `RE_PRIVACIDADE`, in the script's order.
static PADROES: LazyLock<Vec<(&'static str, Regex)>> = LazyLock::new(|| {
    vec![
        ("e-mail", py_re(r"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b", false)),
        ("telefone", py_re(r"(?<!\d)(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}(?!\d)", false)),
        ("CPF", py_re(r"(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)", false)),
        ("perfil em rede", py_re(r"(?<![\w/])@[A-Za-z0-9_.]{3,}", false)),
    ]
});
/// Outside Brazil: phone numbers of nine digits or more with an area code or
/// a country code, so that dates and line numbers are not taken for one, and
/// identity documents of Spanish-speaking countries and of the United States.
static PADROES_OUTROS: LazyLock<Vec<(&'static str, Regex)>> = LazyLock::new(|| {
    vec![
        ("e-mail", py_re(r"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b", false)),
        (
            "telefone",
            py_re(r"(?<![\d.-])(?:\+\d{1,3}[\s.-]?)?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{4}(?![\d-])", false),
        ),
        (
            "documento de identidade",
            py_re(
                r"(?<![\d.])\d{1,2}\.\d{3}\.\d{3}(?:-[\dkK])?(?![\d.])|\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b|(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])",
                false,
            ),
        ),
        ("perfil em rede", py_re(r"(?<![\w/])@[A-Za-z0-9_.]{3,}", false)),
    ]
});
/// `RE_NOME`.
static RE_NOME: LazyLock<Regex> = LazyLock::new(|| {
    py_re(r"\b[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+(?:d[aeo]s?\s+)?[A-ZÀ-Ý][a-zà-ÿ]+)*(?:\s+[A-Z]\.)?", false)
});
/// The same with the particles of Spanish names ("María de la Cruz").
static RE_NOME_ES: LazyLock<Regex> = LazyLock::new(|| {
    py_re(
        r"\b[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+(?:de\s+(?:l[ao]s?\s+)?|del\s+)?[A-ZÀ-Ý][a-zà-ÿ]+)*(?:\s+[A-Z]\.)?",
        false,
    )
});
/// `re.sub(r"^[\s#>*\-|\d.]+", "", linha)`: list, heading and quote marks at
/// the start of the line.
static RE_MARCAS: LazyLock<Regex> = LazyLock::new(|| py_re(r"^[\s#>*\-|\d.]+", false));
/// `re.search(r"\s[A-Z]\.$", nome)`.
static RE_ABREVIADO: LazyLock<Regex> = LazyLock::new(|| py_re(r"\s[A-Z]\.$", false));

/// Words that appear capitalised without naming anyone.
const NAO_NOMES: &[&str] = &[
    "análise", "temática", "reflexiva", "braun", "clarke", "markdown", "python", "tema",
    "temas", "código", "códigos", "fonte", "fontes", "excerto", "fase", "relatório",
    "dossiê", "apêndice", "tabela", "figura", "brasil", "estado", "deus", "internet",
    "essencial", "aprofundada", "isolado", "sequencial", "claude", "sonnet", "opus", "haiku",
    "gpt", "gemini", "codex", "deepseek", "qwen", "mistral", "llama", "openai", "anthropic",
    "google", "windows", "linux", "json", "utf",
    "janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto",
    "setembro", "outubro", "novembro", "dezembro",
];

const NAO_NOMES_ES: &[&str] = &[
    "análisis", "temático", "temática", "reflexivo", "reflexiva", "tema", "temas", "código", "códigos",
    "fuente", "fuentes", "fragmento", "fragmentos", "fase", "informe", "expediente", "auditoría", "apéndice",
    "tabla", "figura", "estado", "dios", "internet", "esencial", "profundizada", "aislado", "secuencial",
    "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "setiembre",
    "octubre", "noviembre", "diciembre",
];
const NAO_NOMES_EN: &[&str] = &[
    "analysis", "thematic", "reflexive", "theme", "themes", "code", "codes", "source", "sources", "excerpt",
    "excerpts", "phase", "report", "dossier", "audit", "appendix", "table", "figure", "state", "god",
    "internet", "essential", "in-depth", "isolated", "sequential", "january", "february", "march", "april",
    "may", "june", "july", "august", "september", "october", "november", "december", "monday", "tuesday",
    "wednesday", "thursday", "friday", "saturday", "sunday", "english", "spanish", "portuguese",
];

const ORIENTACAO: &str =
    "Lista de candidatos, não decisão. Mostrar ao usuário e perguntar o que fazer com cada classe.";

/// Candidates by (class, text), in the order first found, with where each
/// was found.
#[derive(Default)]
struct Achados {
    ordem: Vec<((String, String), Vec<String>)>,
    indice: HashMap<(String, String), usize>,
}

impl Achados {
    fn add(&mut self, classe: &str, texto: &str, ref_: &str) {
        let key = (classe.to_string(), texto.to_string());
        let i = *self.indice.entry(key.clone()).or_insert_with(|| {
            self.ordem.push((key, Vec::new()));
            self.ordem.len() - 1
        });
        self.ordem[i].1.push(ref_.to_string());
    }
}

fn linha(achados: &mut Achados, linha: &str, ref_: &str, conhecidos: &[String], idioma: Idioma) -> Result<(), Crash> {
    let (padroes, nomes, proprios): (_, _, &[&str]) = match idioma {
        Idioma::Pt => (&PADROES, &RE_NOME, &[]),
        Idioma::Es => (&PADROES_OUTROS, &RE_NOME_ES, NAO_NOMES_ES),
        Idioma::En => (&PADROES_OUTROS, &RE_NOME, NAO_NOMES_EN),
    };
    for (classe, padrao) in padroes.iter() {
        for m in find_all(padrao, linha)? {
            achados.add(classe, py_strip(m.get(0).map(|g| g.as_str()).unwrap_or("")), ref_);
        }
    }
    for nome in conhecidos {
        if contains_name(linha, nome) {
            achados.add("nome informado pelo usuário", nome, ref_);
        }
    }
    let corpo = sub(&RE_MARCAS, "", linha)?;
    for encontro in find_iter(nomes, &corpo)? {
        let nome = encontro.as_str();
        let anterior = py_rstrip(&corpo[..encontro.start()]);
        let inicio_de_frase = anterior.chars().last().is_none_or(|c| ".!?:|(“\"*—–-".contains(c));
        let partes = py_split(nome);
        let comum = |p: &str| NAO_NOMES.contains(&p) || proprios.contains(&p);
        if partes.iter().all(|p| comum(p.to_lowercase().trim_matches('.'))) {
            continue;
        }
        if is_match(&RE_ABREVIADO, nome)? {
            achados.add("nome com sobrenome abreviado", nome, ref_);
        } else if partes.len() > 1 || !inicio_de_frase {
            achados.add("possível nome próprio", nome, ref_);
        }
    }
    Ok(())
}

/// Exit code 1 with candidates, 0 without.
pub(super) fn privacidade(args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    let saida = required(args.saida.as_deref(), "saida")?;
    let conhecidos: Vec<String> = match args.nomes.as_deref() {
        Some(nomes) => py_splitlines(&read_unguarded(raiz, nomes)?)
            .into_iter()
            .map(py_strip)
            .filter(|l| !l.is_empty())
            .map(str::to_string)
            .collect(),
        None => Vec::new(),
    };
    let mut achados = Achados::default();
    for (name, path) in arquivos_md(raiz, saida) {
        let texto = read_md(&path)?;
        for (i, texto_linha) in py_splitlines(&texto).into_iter().enumerate() {
            linha(&mut achados, texto_linha, &format!("{name}:{}", i + 1), &conhecidos, idioma_de(args))?;
        }
    }
    let mut ordem = achados.ordem;
    // `sorted(..., key=lambda kv: (kv[0][0], -len(kv[1])))`, which is stable.
    ordem.sort_by(|a, b| a.0 .0.cmp(&b.0 .0).then(b.1.len().cmp(&a.1.len())));
    let itens: Vec<Value> = ordem
        .into_iter()
        .map(|((classe, texto), refs)| {
            json!({
                "classe": classe,
                "texto": texto,
                "ocorrencias": refs.len(),
                "onde": refs.into_iter().take(5).collect::<Vec<_>>(),
            })
        })
        .collect();
    let exit_code = if itens.is_empty() { 0 } else { 1 };
    Ok(AuditOutcome::written(json!({ "orientacao": ORIENTACAO, "candidatos": itens }), exit_code))
}
