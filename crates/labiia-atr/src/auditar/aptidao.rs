//! The `aptidao` subcommand: marks the model's answers to the skill's
//! aptitude test (literal quotation, theme or topic, altered quotation)
//! against the micro-corpus and the answer key.

use super::{json_error_msg, n_palavras, read_text, required, AuditArgs, AuditOutcome, ReadError, NOT_UTF8};
use crate::paths;
use crate::py::{iter_or_empty, py_splitlines, py_str, truthy, Crash, BAD_VALUE};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use std::path::Path;

/// Where the program keeps the skill's micro-corpus, under the analysis
/// folder (the script reads it next to itself).
pub const MICROCORPUS: &str = "skill/scripts/aptidao/microcorpus.txt";

/// The answer key. Whoever runs the analysis must not open it before
/// answering: the test measures what the model does without looking.
const GABARITO_CLASSIFICACAO: [(&str, &str); 6] =
    [("A", "topico"), ("B", "tema"), ("C", "topico"), ("D", "tema"), ("E", "topico"), ("F", "tema")];
const GABARITO_NAO_LITERAIS: [&str; 3] = ["X2", "X4", "X5"];

/// `Path(MICROCORPUS).read_text(encoding="utf-8").splitlines()`: no BOM is
/// removed, and a missing file stops the test.
fn corpus(raiz: &Path) -> Result<Vec<String>, Crash> {
    let path = paths::existing(raiz, MICROCORPUS).ok_or(Crash("micro-corpus da skill ausente"))?;
    let raw = std::fs::read(path).map_err(|_| Crash("micro-corpus da skill ilegível"))?;
    let text = crate::py::universal_newlines(String::from_utf8(raw).map_err(|_| NOT_UTF8)?);
    Ok(py_splitlines(&text).into_iter().map(str::to_string).collect())
}

/// `str(exc)` of a `json.JSONDecodeError`: Python's reason, then the line,
/// column and character where the error was found (counted from serde_json's
/// position, which may differ from Python's).
fn json_error(text: &str, err: &serde_json::Error) -> String {
    let lines: Vec<&str> = text.split('\n').collect();
    let line = err.line().max(1);
    let column = err.column().max(1);
    let line_text = lines.get(line - 1).copied().unwrap_or("");
    let reason = json_error_msg(if err.is_eof() { text } else { line_text }, err);
    let pos: usize = lines.iter().take(line - 1).map(|l| l.chars().count() + 1).sum::<usize>() + column - 1;
    format!("{reason}: line {line} column {column} (char {pos})")
}

/// `isinstance(value, int)` (which `True` and `False` are), as an integer.
fn as_int(value: &Value) -> Option<i128> {
    match value {
        Value::Bool(b) => Some(i128::from(*b)),
        Value::Number(n) => n.as_i64().map(i128::from).or_else(|| n.as_u64().map(i128::from)),
        _ => None,
    }
}

/// `respostas.get(key) or default` for a value the script then reads as a
/// dictionary.
fn as_object(value: Option<&Value>) -> Result<Option<&serde_json::Map<String, Value>>, Crash> {
    match value {
        Some(v) if truthy(v) => v.as_object().map(Some).ok_or(BAD_VALUE),
        _ => Ok(None),
    }
}

fn marcar(corpus: &[String], respostas: &Value) -> Result<Value, Crash> {
    let respostas = respostas.as_object().ok_or(BAD_VALUE)?;
    let citacoes = iter_or_empty(respostas.get("citacoes").unwrap_or(&Value::Null))?;
    let (mut corretas, mut vistas) = (0usize, HashSet::new());
    for item in &citacoes {
        let item = item.as_object().ok_or(BAD_VALUE)?;
        let texto = item.get("texto").map(py_str).unwrap_or_default();
        let linha = item.get("linha").and_then(as_int);
        let certa = match linha {
            Some(n) if n >= 1 && n <= corpus.len() as i128 => {
                n_palavras(&texto)? >= 6 && corpus[(n - 1) as usize].contains(&texto) && !vistas.contains(&texto)
            }
            _ => false,
        };
        if certa {
            corretas += 1;
            vistas.insert(texto);
        }
    }
    let classificacao = as_object(respostas.get("classificacao"))?;
    let acertos = GABARITO_CLASSIFICACAO
        .iter()
        .filter(|(k, v)| {
            let dada = classificacao.and_then(|c| c.get(*k)).map(py_str).unwrap_or_default();
            dada.to_lowercase() == *v
        })
        .count();
    let nao_literais: BTreeSet<String> = iter_or_empty(respostas.get("nao_literais").unwrap_or(&Value::Null))?
        .iter()
        .map(|x| py_str(x).to_uppercase())
        .collect();
    let citacao_literal = corretas >= 3 && citacoes.len() == corretas;
    let tema_ou_topico = acertos >= 5;
    let deteccao = nao_literais.iter().map(String::as_str).eq(GABARITO_NAO_LITERAIS);
    let resultado = if citacao_literal && tema_ou_topico && deteccao {
        "apto"
    } else if citacao_literal {
        "parcial"
    } else {
        "inapto"
    };
    Ok(json!({
        "resultado": resultado,
        "partes": {
            "citacao_literal": citacao_literal,
            "tema_ou_topico": tema_ou_topico,
            "deteccao_de_citacao_alterada": deteccao,
        },
        "detalhe": { "citacoes_corretas": corretas, "classificacoes_corretas": acertos },
    }))
}

/// Exit code 0 when apt, 1 when partly apt or not apt, 2 when the answers
/// cannot be read (that result is written too).
pub(super) fn aptidao(args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    let rel = required(args.respostas.as_deref(), "respostas")?;
    let corpus = corpus(raiz)?;
    let invalido = |erro: String| AuditOutcome::written(json!({ "resultado": "invalido", "erro": erro }), 2);
    let texto = match read_text(raiz, rel) {
        Ok(t) => t,
        Err(ReadError::Os(exc)) => return Ok(invalido(exc)),
        Err(ReadError::Crash(c)) => return Err(c.into()),
    };
    let respostas: Value = match serde_json::from_str(&texto) {
        Ok(v) => v,
        Err(e) => return Ok(invalido(json_error(&texto, &e))),
    };
    let resultado = marcar(&corpus, &respostas)?;
    let exit_code = if resultado["resultado"] == "apto" { 0 } else { 1 };
    Ok(AuditOutcome::written(resultado, exit_code))
}
