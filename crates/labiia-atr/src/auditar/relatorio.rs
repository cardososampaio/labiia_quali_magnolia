//! Checks on the analysis's written files: quotations in the report against
//! the evidence record, unfilled template markers, and counts the text
//! declares against the record.

use super::idioma::Idioma;
use super::registro::{estado, g, Registro};
use super::{
    arquivos_md, find_all, is_match, n_palavras, name_of, normalizar, read_md, read_text, sem_citacoes, split,
    ReadError, S, W, RE_CITACAO, RE_ELIPSE, RE_ELIPSE_FULL,
};
use crate::py::{digits_value, py_splitlines, py_str, py_strip, take_chars, Crash};
use fancy_regex::Regex;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::path::Path;
use std::sync::LazyLock;

const MIN_PALAVRAS_CITACAO: usize = 5;

/// `re.compile(r"\[([^\]\[]{12,})\](?!\()")`: bracketed text that is not a
/// Markdown link.
static RE_COLCHETE: LazyLock<Regex> = LazyLock::new(|| super::re(r"\[([^\]\[]{12,})\](?!\()"));

/// A word written as Python's IGNORECASE matches it: besides the two cases,
/// `i` also matches `İ` and `ı`, `s` also `ſ`, and `k` also the Kelvin sign.
fn ignorecase(word: &str) -> String {
    crate::pyre::translate(word, true)
}

/// `re.search(r"continuar para todos|\bTODO\b|lorem ipsum", ..., re.IGNORECASE)`,
/// except that `TODO` matches in capitals only: "todo" is a common word in
/// Portuguese ("todo o argumento"), and a draft note is written TODO. The
/// script's case-blind match flagged ordinary sentences as template leftovers.
static RE_RASCUNHO: LazyLock<Regex> = LazyLock::new(|| {
    super::re(&format!(
        "{}|(?<![{W}])TODO(?![{W}])|{}",
        ignorecase("continuar para todos"),
        ignorecase("lorem ipsum")
    ))
});
/// `re.findall(r"\b(\d+)\s+c[óo]digos\b", ...)`.
static RE_N_CODIGOS: LazyLock<Regex> =
    LazyLock::new(|| super::re(&format!(r"(?<![{W}])(\p{{Nd}}+)[{S}]+c[óo]digos(?![{W}])")));
/// `re.findall(r"\b(\d+)\s+temas\s+(finais|candidatos)\b", ...)`.
static RE_N_TEMAS: LazyLock<Regex> =
    LazyLock::new(|| super::re(&format!(r"(?<![{W}])(\p{{Nd}}+)[{S}]+temas[{S}]+(finais|candidatos)(?![{W}])")));

/// The same two counts in English; Spanish shares the first with Portuguese.
static RE_N_CODIGOS_EN: LazyLock<Regex> =
    LazyLock::new(|| super::re(&format!(r"(?<![{W}])(\p{{Nd}}+)[{S}]+codes(?![{W}])")));
static RE_N_TEMAS_ES: LazyLock<Regex> =
    LazyLock::new(|| super::re(&format!(r"(?<![{W}])(\p{{Nd}}+)[{S}]+temas[{S}]+(finales|candidatos)(?![{W}])")));
static RE_N_TEMAS_EN: LazyLock<Regex> =
    LazyLock::new(|| super::re(&format!(r"(?<![{W}])(\p{{Nd}}+)[{S}]+(final|candidate)[{S}]+themes(?![{W}])")));

/// The parts of a quotation between ellipses, normalised, with three words
/// or more.
fn fragmentos(citacao: &str) -> Result<Vec<String>, Crash> {
    let mut out = Vec::new();
    for parte in split(&RE_ELIPSE, citacao)? {
        let parte = normalizar(parte);
        if n_palavras(&parte)? >= 3 {
            out.push(parte);
        }
    }
    Ok(out)
}

fn normalizados(reg: &Registro, tipo: &str, forma: Option<&str>) -> Vec<(String, String)> {
    reg.tipo(tipo)
        .iter()
        .filter(|(_, v)| forma.is_none_or(|f| g(v, "forma").as_str() == Some(f)))
        .map(|(k, v)| (k.clone(), normalizar(&py_str(g(v, "texto")))))
        .collect()
}

pub(super) fn conferir_relatorio(reg: &mut Registro, root: &Path, relatorios: &[String]) -> Result<Value, Crash> {
    let literais = normalizados(reg, "excerto", Some("literal"));
    let parafrases = normalizados(reg, "excerto", Some("parafrase"));
    let externas = normalizados(reg, "citacao_externa", None);
    let contem = |partes: &[String], t: &str| partes.iter().all(|p| t.contains(p.as_str()));
    let mut publicados: BTreeSet<String> = BTreeSet::new();
    let mut total = 0usize;
    for rel in relatorios {
        let name = name_of(rel);
        let texto = match read_text(root, rel) {
            Ok(t) => t,
            Err(ReadError::Os(exc)) => {
                reg.erro("E01", exc, name);
                continue;
            }
            Err(ReadError::Crash(c)) => return Err(c),
        };
        let blocos = super::paragrafos(&texto)?;
        let mut e_citacao = Vec::with_capacity(blocos.len());
        for bloco in &blocos {
            let mut achadas: Vec<&str> = Vec::new();
            let mut dentro = 0usize;
            for c in find_all(&RE_CITACAO, bloco)? {
                let citacao = c.get(1).map(|m| m.as_str()).unwrap_or("");
                let n = n_palavras(citacao)?;
                if n >= MIN_PALAVRAS_CITACAO {
                    achadas.push(citacao);
                    dentro += n;
                }
            }
            for citacao in &achadas {
                total += 1;
                let partes = fragmentos(citacao)?;
                if partes.is_empty() {
                    continue;
                }
                if let Some((dono, _)) = literais.iter().find(|(_, t)| contem(&partes, t)) {
                    publicados.insert(dono.clone());
                    continue;
                }
                if externas.iter().any(|(_, t)| contem(&partes, t)) {
                    continue;
                }
                let trecho = take_chars(py_strip(citacao), 90);
                if parafrases.iter().any(|(_, t)| contem(&partes, t)) {
                    reg.erro("E09", format!("paráfrase apresentada entre aspas: “{trecho}”"), name.clone());
                } else {
                    reg.erro("E08", format!("citação fora do registro de evidências: “{trecho}”"), name.clone());
                }
            }
            let resto = n_palavras(&sem_citacoes(bloco)?)?;
            e_citacao.push(!achadas.is_empty() && dentro >= 4 * resto.max(1) && !bloco.starts_with('|'));
        }
        for (indice, marcado) in e_citacao.iter().enumerate() {
            if !marcado {
                continue;
            }
            let seguinte = blocos.get(indice + 1).map(String::as_str).unwrap_or("");
            if seguinte.is_empty() || seguinte.starts_with('#') || e_citacao[indice + 1] {
                reg.alerta(
                    "A08",
                    format!("citação sem comentário interpretativo em seguida: “{}”", take_chars(&blocos[indice], 70)),
                    name.clone(),
                );
            }
        }
    }
    Ok(json!({ "citacoes_no_relatorio": total, "excertos_publicados": publicados.into_iter().collect::<Vec<_>>() }))
}

/// Everything the analysis read, on one line: transcripts bring brackets of
/// their own, such as a time mark or a note of what was taken out.
fn texto_do_corpus(root: &Path) -> String {
    let mut out = String::new();
    for pasta in ["corpus", "corpus-anonimizado"] {
        let Some(dir) = crate::paths::existing(root, pasta) else { continue };
        for entrada in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let nome = format!("{pasta}/{}", entrada.file_name().to_string_lossy());
            if let Some(raw) = crate::paths::existing(root, &nome).filter(|p| p.is_file()).and_then(|p| std::fs::read(p).ok()) {
                out.push_str(&String::from_utf8_lossy(&raw));
                out.push('\n');
            }
        }
    }
    numa_linha(&out)
}

fn numa_linha(texto: &str) -> String {
    texto.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(super) fn conferir_marcadores(
    reg: &mut Registro,
    root: &Path,
    pasta: &str,
    templates: Option<&str>,
) -> Result<(), Crash> {
    let mut modelo: BTreeSet<String> = BTreeSet::new();
    if let Some(templates) = templates {
        for (_, path) in arquivos_md(root, templates) {
            for linha in py_splitlines(&read_md(&path)?) {
                let limpa = py_strip(linha);
                if ["#", "|", ">", "```"].iter().any(|p| limpa.starts_with(p)) || n_palavras(limpa)? < 8 {
                    continue;
                }
                modelo.insert(normalizar(limpa));
            }
        }
    }
    let corpus = LazyLock::<String, _>::new(|| texto_do_corpus(root));
    for (name, path) in arquivos_md(root, pasta) {
        let texto = read_md(&path)?;
        for (i, linha) in py_splitlines(&texto).into_iter().enumerate() {
            let limpa = py_strip(linha);
            let ref_ = format!("{name}:{}", i + 1);
            for m in find_all(&RE_COLCHETE, limpa)? {
                let conteudo = m.get(1).map(|c| c.as_str()).unwrap_or("");
                if n_palavras(conteudo)? >= 4
                    && !is_match(&RE_ELIPSE_FULL, py_strip(conteudo))?
                    // A bracket quoted from a source is the source's, not a gap left in the template.
                    && !corpus.contains(&format!("[{}]", numa_linha(conteudo)))
                {
                    reg.erro(
                        "E10",
                        format!("marcador de template não preenchido: [{}]", take_chars(conteudo, 60)),
                        ref_.clone(),
                    );
                }
            }
            if is_match(&RE_RASCUNHO, limpa)? {
                reg.erro("E10", "resto de template ou anotação de rascunho", ref_.clone());
            }
            if !limpa.starts_with('|') && limpa.matches(" | ").count() >= 2 && n_palavras(limpa)? <= 12 {
                reg.erro("E10", format!("alternativas do template não escolhidas: {}", take_chars(limpa, 70)), ref_.clone());
            }
            if limpa.starts_with('|') && !limpa.chars().all(|c| "|-: ".contains(c)) {
                let celulas: Vec<&str> = limpa.trim_matches('|').split('|').map(py_strip).collect();
                if celulas.len() >= 3 && !celulas[0].is_empty() && celulas[1..].iter().all(|c| c.is_empty()) {
                    reg.erro("E10", format!("linha de tabela vazia: {}", take_chars(limpa, 60)), ref_.clone());
                }
            }
            if !modelo.is_empty() && modelo.contains(&normalizar(limpa)) {
                reg.alerta("A11", format!("frase copiada do template: {}", take_chars(limpa, 70)), ref_.clone());
            }
        }
    }
    Ok(())
}

fn list_repr(values: &BTreeSet<usize>) -> String {
    format!("[{}]", values.iter().map(usize::to_string).collect::<Vec<_>>().join(", "))
}

pub(super) fn conferir_contagens(
    reg: &mut Registro,
    root: &Path,
    pasta: &str,
    idioma: Idioma,
) -> Result<(), Crash> {
    let codigos = reg.codigos();
    let aceitos_codigos: BTreeSet<usize> = [
        codigos.len(),
        codigos.values().filter(|c| estado(c).as_str() == Some("ativo")).count(),
        codigos.values().filter(|c| estado(c).as_str() != Some("recusado")).count(),
    ]
    .into_iter()
    .collect();
    let finais: BTreeSet<usize> = [reg.temas("final").len()].into_iter().collect();
    let candidatos: BTreeSet<usize> = [reg.temas("candidato").len()].into_iter().collect();
    let aceito = |set: &BTreeSet<usize>, numero: &str| {
        digits_value(numero).is_some_and(|n| usize::try_from(n).is_ok_and(|n| set.contains(&n)))
    };
    let (re_codigos, re_temas) = match idioma {
        Idioma::Pt => (&RE_N_CODIGOS, &RE_N_TEMAS),
        Idioma::Es => (&RE_N_CODIGOS, &RE_N_TEMAS_ES),
        Idioma::En => (&RE_N_CODIGOS_EN, &RE_N_TEMAS_EN),
    };
    for (name, path) in arquivos_md(root, pasta) {
        let texto = sem_citacoes(&read_md(&path)?)?;
        for m in find_all(re_codigos, &texto)? {
            let numero = &m[1];
            if !aceito(&aceitos_codigos, numero) {
                reg.alerta(
                    "A07",
                    format!("texto declara {numero} códigos; o registro tem {}", list_repr(&aceitos_codigos)),
                    name.clone(),
                );
            }
        }
        for m in find_all(re_temas, &texto)? {
            let (numero, fase) = (&m[1], &m[2]);
            let aceitos = if fase.starts_with("fina") { &finais } else { &candidatos };
            if aceitos.iter().ne([0usize].iter()) && !aceito(aceitos, numero) {
                reg.alerta(
                    "A07",
                    format!("texto declara {numero} temas {fase}; o registro tem {}", list_repr(aceitos)),
                    name.clone(),
                );
            }
        }
    }
    Ok(())
}
