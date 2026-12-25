//! The ATR skill's audit script (`scripts/auditar_analise.py`): it checks
//! the computable part of a reflexive thematic analysis (references between
//! excerpts, codes and themes, the report's quotations, reading coverage,
//! template leftovers, the distribution of the evidence) with the script's
//! error codes (`E01` to `E13`, no `E12`), warning codes (`A01` to `A17`, no
//! `A05`), messages, output and exit codes.
//!
//! Paths are relative to a root folder, which plays the part of the script's
//! working folder, and never lead out of it: a path that would is read as a
//! missing file. Text rules follow Python's (`str.isspace`, `\w` as
//! `str.isalnum` or `_`, `str.lower`, code point positions).
//!
//! Where the script stops with an exception (a value of a type its code does
//! not expect, a file that is not UTF-8, a file it reads without guarding
//! that is missing), the rewrite returns `Err` with a short reason that
//! carries no file content. A pattern that fails to run (fancy-regex's
//! backtracking limit) is such an `Err` too, so no finding is dropped
//! without notice.
//!
//! Defined differences from the script:
//! - JSON lines are read with serde_json, not Python's `json`. `NaN`,
//!   `Infinity`, lone surrogates (`"\ud800"`) and numbers out of the float
//!   range (`1e400`) are refused, which gives `E01 JSON inválido` where
//!   Python accepts the line. Integers above the u64 range become floats,
//!   which only changes how an echoed value is written.
//! - The reason inside `JSON inválido (...)` follows Python's
//!   `JSONDecodeError.msg` for the usual mistakes, with two known gaps:
//!   `{"a"` at the end of a line gives `Expecting ',' delimiter` (Python:
//!   `Expecting ':' delimiter`), and `01` gives `Expecting value` (Python:
//!   `Extra data`). In `aptidao`, the position written after that reason is
//!   counted from serde_json's and may differ from Python's.
//! - `.md` files are listed in POSIX Python's order and matching (see
//!   `walk_md`), the same on every system.
//! - Output files end lines with LF (Python on Windows writes CRLF).

mod aptidao;
mod citacoes;
mod homogeneizacao;
mod idioma;
mod integridade;
mod privacidade;
mod registro;
mod relatorio;
mod sobrealegacao;
mod tabelas;

pub use integridade::integridade;

use crate::paths;
use crate::py::{self, Crash};
pub(crate) use crate::pyre::{S, W};
use fancy_regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

/// The script's command-line options, with the same names. Paths are
/// relative to the root folder given with them.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AuditArgs {
    pub registro: Option<String>,
    pub verificacao: Option<String>,
    pub relatorio: Vec<String>,
    pub saida: Option<String>,
    pub templates: Option<String>,
    pub manifesto: Option<String>,
    pub leitura: Option<String>,
    pub nomes: Option<String>,
    pub relatorios: Vec<String>,
    pub limiar: Option<f64>,
    pub respostas: Option<String>,
    pub output: Option<String>,
    /// `es` or `en` when the analysis is written in that language; anything
    /// else is Portuguese, as in the script (see `idioma`).
    pub idioma: Option<String>,
}

/// What a subcommand gives: its result, its exit code and the text the
/// script writes to `--output`.
///
/// `json` is the result: the object the script writes for most
/// subcommands, the rows for `citacoes` and the Markdown text (a string) for
/// `tabelas`.
#[derive(Clone, Debug, PartialEq)]
pub struct AuditOutcome {
    pub json: Value,
    pub exit_code: i32,
    /// The exact text of the `--output` file. `None` when the script prints
    /// its result instead of writing it: a record that gave only problems
    /// (exit code 2), whose result is in `json`.
    pub output_text: Option<String>,
}

impl AuditOutcome {
    /// The JSON result as the script writes it: `json.dumps(..., indent=2)`
    /// and a final line break.
    pub fn text(&self) -> String {
        py::dumps_indent2(&self.json) + "\n"
    }

    /// A result the script writes with `gravar`.
    fn written(json: Value, exit_code: i32) -> Self {
        let text = py::dumps_indent2(&json) + "\n";
        AuditOutcome { json, exit_code, output_text: Some(text) }
    }

    /// The same result with its messages in the analysis's language.
    fn em(mut self, idioma: idioma::Idioma) -> Self {
        if idioma != idioma::Idioma::Pt {
            idioma::traduzir(idioma, &mut self.json);
            if self.output_text.is_some() {
                self.output_text = Some(self.text());
            }
        }
        self
    }

    /// A result the script prints instead of writing (exit code 2).
    fn printed(json: Value) -> Self {
        AuditOutcome { json, exit_code: 2, output_text: None }
    }
}

/// The description of the model's `auditar_analise` tool: per subcommand,
/// the script's arguments as its `--help` lists them (required ones first),
/// with the paths relative to the analysis folder.
pub const DESCRICAO_FERRAMENTA: &str = "\
Executa scripts/auditar_analise.py da skill sobre a pasta da análise. Devolve { exit_code, resumo }; \
o resultado completo fica em `output` (com exit_code 2 sem arquivo gravado, ele vem em `resultado`). \
Caminhos relativos à pasta da análise; `templates` pode ser `skill/templates`.
- integridade: confere o registro de evidências e os arquivos de saída. registro (obrigatório); \
verificacao (saída de verificar_citacoes); relatorio (lista, relatório analítico); saida (pasta com os \
arquivos .md da análise); templates (pasta de templates da skill); manifesto; leitura; output.
- citacoes: exporta os excertos literais para verificar_citacoes. registro e output (obrigatórios).
- tabelas: gera a genealogia em Markdown a partir do registro. registro e output (obrigatórios).
- privacidade: lista possíveis identificadores pessoais na saída. saida (obrigatório); nomes (lista de \
nomes reais conhecidos, um por linha); output.
- sobrealegacao: marca generalizações, causalidade e vocabulário incompatível. relatorio (lista, \
obrigatório); output.
- homogeneizacao: mede semelhança entre relatórios de casos diferentes. relatorios (lista, obrigatório); \
templates; limiar (padrão 0,05); output.
- aptidao: corrige o teste de aptidão do modelo. respostas (obrigatório); output.
Em integridade, resumo traz erros, alertas, codigos e problemas: o código e o lugar (identificador, linha ou arquivo) dos 20 primeiros. Os códigos E.. e A.. estão explicados no SKILL.md, seção Auditoria computável; as mensagens completas ficam em output. Um caminho errado volta como invalid-path em <argumento>.";

/// Runs one of the script's subcommands over the files of `args` (relative
/// to `raiz`): `integridade`, `citacoes`, `tabelas`, `privacidade`,
/// `sobrealegacao`, `homogeneizacao` (`limiar` 0.05 when not given) or
/// `aptidao` (which reads `skill/scripts/aptidao/microcorpus.txt` under
/// `raiz`, where the program keeps its copy of the skill). Writes
/// `output_text` to `args.output` when both are there, as the script does.
pub fn auditar(subcomando: &str, args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    let lingua = idioma::idioma_de(args);
    let outcome = match subcomando {
        "integridade" => return integridade(args, raiz),
        "citacoes" => citacoes::citacoes(args, raiz)?,
        "tabelas" => tabelas::tabelas(args, raiz)?,
        "privacidade" => privacidade::privacidade(args, raiz)?.em(lingua),
        "sobrealegacao" => sobrealegacao::sobrealegacao(args, raiz)?.em(lingua),
        "homogeneizacao" => homogeneizacao::homogeneizacao(args, raiz)?,
        "aptidao" => aptidao::aptidao(args, raiz)?,
        _ => return Err("subcomando desconhecido".into()),
    };
    gravar(raiz, args.output.as_deref(), &outcome)?;
    Ok(outcome)
}

/// A required argument, or the reason it is missing.
fn required<'a>(value: Option<&'a str>, name: &str) -> Result<&'a str, String> {
    value.ok_or_else(|| format!("falta o argumento {name}"))
}

impl From<Crash> for String {
    fn from(c: Crash) -> String {
        c.0.to_string()
    }
}

/// Writes the outcome's output text to `output` (relative to `root`), as
/// the script does; without either, nothing is written.
fn gravar(root: &Path, output: Option<&str>, outcome: &AuditOutcome) -> Result<(), String> {
    let (Some(rel), Some(text)) = (output, outcome.output_text.as_deref()) else { return Ok(()) };
    let path = paths::for_writing(root, rel).ok_or("caminho de saída fora da pasta da análise")?;
    std::fs::write(path, text).map_err(|_| "não foi possível gravar a saída".to_string())
}

// ---------------------------------------------------------------- patterns

/// The library gives up after a million steps, which a text of a few
/// megabytes passes just by being read. The patterns here are fixed and
/// their work grows with the text, so the size of the text is the limit.
fn re(pattern: &str) -> Regex {
    fancy_regex::RegexBuilder::new(pattern).backtrack_limit(usize::MAX).build().expect("valid pattern")
}

/// A Python pattern, translated (see `crate::pyre`).
fn py_re(pattern: &str, ignorecase: bool) -> Regex {
    re(&crate::pyre::translate(pattern, ignorecase))
}

/// A pattern that could not run to the end (fancy-regex's backtracking
/// limit): the audit stops rather than drop a finding.
const REGEX_FAILED: Crash = Crash("expressão regular não pôde ser avaliada");

/// `re.compile(r"[“\"«]([^“”\"«»]{12,}?)[”\"»]")`.
static RE_CITACAO: LazyLock<Regex> = LazyLock::new(|| re(r#"[“"«]([^“”"«»]{12,}?)[”"»]"#));
fn elipse() -> String {
    format!(r"\[[{S}]*(?:\.\.\.|…)[{S}]*\]|\([{S}]*(?:\.\.\.|…)[{S}]*\)|…|\.\.\.")
}
/// `RE_ELIPSE`.
static RE_ELIPSE: LazyLock<Regex> = LazyLock::new(|| re(&elipse()));
/// `RE_ELIPSE.fullmatch`.
static RE_ELIPSE_FULL: LazyLock<Regex> = LazyLock::new(|| re(&format!(r"\A(?:{})\z", elipse())));
/// `re.compile(r"linhas?\s+(\d+)", re.IGNORECASE)`: under Python's
/// IGNORECASE, `i` also matches `İ` and `ı`, and `s` also matches `ſ`.
static RE_LINHA: LazyLock<Regex> =
    LazyLock::new(|| re(&format!(r"[lL][iIİı][nN][hH][aA][sSſ]?[{S}]+(\p{{Nd}}+)")));
static RE_PALAVRAS: LazyLock<Regex> = LazyLock::new(|| re(&format!(r"[{W}À-ÿ'\-]+")));
static RE_PARAGRAFO: LazyLock<Regex> = LazyLock::new(|| re(&format!(r"\n[{S}]*\n")));
static RE_QUEBRA: LazyLock<Regex> = LazyLock::new(|| re(&format!(r"\n[{S}]*>?[{S}]*")));

/// Every non-overlapping match of `re` in `text`.
fn find_all<'t>(re: &Regex, text: &'t str) -> Result<Vec<fancy_regex::Captures<'t>>, Crash> {
    re.captures_iter(text).map(|c| c.map_err(|_| REGEX_FAILED)).collect()
}

/// Every non-overlapping match of `re` in `text`, as spans.
fn find_iter<'t>(re: &Regex, text: &'t str) -> Result<Vec<fancy_regex::Match<'t>>, Crash> {
    re.find_iter(text).map(|m| m.map_err(|_| REGEX_FAILED)).collect()
}

/// `bool(re.search(pattern, text))`.
fn is_match(re: &Regex, text: &str) -> Result<bool, Crash> {
    re.is_match(text).map_err(|_| REGEX_FAILED)
}

/// `re.sub(pattern, repl, text)` with a fixed replacement.
fn sub(re: &Regex, repl: &str, text: &str) -> Result<String, Crash> {
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for m in find_iter(re, text)? {
        out.push_str(&text[last..m.start()]);
        out.push_str(repl);
        last = m.end();
    }
    out.push_str(&text[last..]);
    Ok(out)
}

/// `re.split(pattern, text)` for a pattern without groups.
fn split<'t>(re: &Regex, text: &'t str) -> Result<Vec<&'t str>, Crash> {
    let mut out = Vec::new();
    let mut last = 0;
    for m in find_iter(re, text)? {
        out.push(&text[last..m.start()]);
        last = m.end();
    }
    out.push(&text[last..]);
    Ok(out)
}

// --------------------------------------------------------------- utilities

const ASPAS: &str = "“”\"«»";

/// The script's `normalizar`: lower case, plain apostrophes, Markdown marks
/// as spaces, runs of spaces as one, and punctuation and quotes stripped
/// from both ends.
fn normalizar(texto: &str) -> String {
    let lower = texto.to_lowercase().replace(['’', '‘'], "'");
    let mut out = String::with_capacity(lower.len());
    let mut in_space = false;
    for c in lower.chars() {
        let c = if matches!(c, '*' | '_' | '`' | '>') { ' ' } else { c };
        if py::is_py_space(c) {
            if !in_space {
                out.push(' ');
            }
            in_space = true;
        } else {
            out.push(c);
            in_space = false;
        }
    }
    out.trim_matches(|c: char| " .,;:!?".contains(c) || ASPAS.contains(c)).to_string()
}

/// The script's `palavras`: `re.findall(r"[\wÀ-ÿ'-]+", texto)`.
fn palavras(texto: &str) -> Result<Vec<&str>, Crash> {
    Ok(find_iter(&RE_PALAVRAS, texto)?.into_iter().map(|m| m.as_str()).collect())
}

fn n_palavras(texto: &str) -> Result<usize, Crash> {
    Ok(palavras(texto)?.len())
}

/// The script's `paragrafos`: blocks between blank lines, each on one line.
fn paragrafos(texto: &str) -> Result<Vec<String>, Crash> {
    let mut out = Vec::new();
    for bloco in split(&RE_PARAGRAFO, texto)? {
        if !py::py_strip(bloco).is_empty() {
            out.push(py::py_strip(&sub(&RE_QUEBRA, " ", bloco)?).to_string());
        }
    }
    Ok(out)
}

/// The script's `sem_citacoes`: the text with every quotation replaced by a
/// space.
fn sem_citacoes(texto: &str) -> Result<String, Crash> {
    sub(&RE_CITACAO, " ", texto)
}

/// The last part of a path as given, like `Path(rel).name`.
fn name_of(rel: &str) -> String {
    Path::new(rel).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Why a file could not be read: Python's `OSError` text (as the script
/// would show it run from the root folder), or an undecodable file, which
/// stops the script.
enum ReadError {
    Os(String),
    Crash(Crash),
}

const NOT_UTF8: Crash = Crash("arquivo que não está em UTF-8");
/// A file the script reads without guarding is missing or unreadable.
const UNREADABLE: Crash = Crash("arquivo ausente ou ilegível");

/// `Path(rel).read_text(encoding="utf-8-sig")` where the script does not
/// catch errors: a missing file stops the audit.
fn read_unguarded(root: &Path, rel: &str) -> Result<String, Crash> {
    match read_text(root, rel) {
        Ok(text) => Ok(text),
        Err(ReadError::Os(_)) => Err(UNREADABLE),
        Err(ReadError::Crash(c)) => Err(c),
    }
}

/// `Path(rel).read_text(encoding="utf-8-sig")`, line ends read as Python's
/// text mode reads them.
fn read_text(root: &Path, rel: &str) -> Result<String, ReadError> {
    let missing = || ReadError::Os(format!("[Errno 2] No such file or directory: {}", py::str_repr(rel)));
    let path = paths::existing(root, rel).ok_or_else(missing)?;
    if path.is_dir() {
        return Err(ReadError::Os(format!("[Errno 21] Is a directory: {}", py::str_repr(rel))));
    }
    let raw = std::fs::read(&path).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => missing(),
        _ => ReadError::Os(format!("[Errno 13] Permission denied: {}", py::str_repr(rel))),
    })?;
    py::decode_utf8_sig(&raw).map(py::universal_newlines).ok_or(ReadError::Crash(NOT_UTF8))
}

/// A record of a JSON-lines file, with the script's `_linha` field.
type Item = Map<String, Value>;

/// The text Python's `json.JSONDecodeError.msg` gives for the same mistake.
fn json_error_msg(line: &str, err: &serde_json::Error) -> &'static str {
    let text = err.to_string();
    let last = line.trim_end_matches([' ', '\t', '\r', '\n']).chars().last();
    let at = line.chars().nth(err.column().saturating_sub(1));
    if text.starts_with("trailing characters") {
        "Extra data"
    } else if text.starts_with("key must be a string") {
        "Expecting property name enclosed in double quotes"
    } else if text.starts_with("expected `:`") {
        "Expecting ':' delimiter"
    } else if text.starts_with("expected `,`") {
        "Expecting ',' delimiter"
    } else if text.starts_with("EOF while parsing an object") {
        match last {
            Some('{') | Some(',') => "Expecting property name enclosed in double quotes",
            Some(':') => "Expecting value",
            _ => "Expecting ',' delimiter",
        }
    } else if text.starts_with("EOF while parsing a list") {
        match last {
            Some('[') | Some(',') => "Expecting value",
            _ => "Expecting ',' delimiter",
        }
    } else if text.starts_with("EOF while parsing a string") {
        "Unterminated string starting at"
    } else if text.starts_with("control character") {
        "Invalid control character at"
    } else if text.starts_with("invalid escape") {
        "Invalid \\escape"
    } else if text.contains("hex escape") || text.starts_with("invalid unicode code point") {
        "Invalid \\uXXXX escape"
    } else if text.starts_with("trailing comma") {
        if at == Some('}') {
            "Illegal trailing comma before end of object"
        } else {
            "Illegal trailing comma before end of array"
        }
    } else {
        "Expecting value"
    }
}

/// The script's `ler_jsonl`: one object per non-blank line, each with its
/// line number in `_linha`, and the problems found.
fn ler_jsonl(root: &Path, rel: &str) -> Result<(Vec<Item>, Vec<String>), Crash> {
    let name = name_of(rel);
    let texto = match read_text(root, rel) {
        Ok(t) => t,
        Err(ReadError::Os(exc)) => return Ok((Vec::new(), vec![format!("{name}: {exc}")])),
        Err(ReadError::Crash(c)) => return Err(c),
    };
    let mut registros = Vec::new();
    let mut problemas = Vec::new();
    for (i, linha) in py::py_splitlines(&texto).into_iter().enumerate() {
        let numero = i + 1;
        if py::py_strip(linha).is_empty() {
            continue;
        }
        match serde_json::from_str::<Value>(linha) {
            Err(e) => problemas.push(format!("{name}, linha {numero}: JSON inválido ({})", json_error_msg(linha, &e))),
            Ok(Value::Object(mut dado)) => {
                dado.insert("_linha".into(), numero.into());
                registros.push(dado);
            }
            Ok(_) => problemas.push(format!("{name}, linha {numero}: registro não é objeto")),
        }
    }
    Ok((registros, problemas))
}

/// Files under `dir` (not following links) whose name ends in `.md`, with
/// their names. They are sorted as POSIX Python's `sorted(Path)` sorts them:
/// part by part, by code point, on NFC names, and `.md` is matched with its
/// case. Windows Python sorts without regard to case and also matches
/// `*.MD`; the POSIX rule is kept so the same folder gives the same files in
/// the same order on every system.
fn walk_md(base: &Path, folder: &Path, out: &mut Vec<(Vec<String>, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_symlink() {
            continue;
        }
        let path = entry.path();
        if kind.is_dir() {
            walk_md(base, &path, out);
        } else if kind.is_file()
            && entry.file_name().to_string_lossy().ends_with(".md")
            && let Ok(rel) = path.strip_prefix(base)
        {
            let parts = rel.components().map(|c| c.as_os_str().to_string_lossy().nfc().collect()).collect();
            out.push((parts, path));
        }
    }
}

/// The script's `arquivos_md`: the `.md` files under the folder `rel`, as
/// (file name, path); none when it is not a folder inside the root.
fn arquivos_md(root: &Path, rel: &str) -> Vec<(String, PathBuf)> {
    let Some(dir) = paths::existing(root, rel).filter(|d| d.is_dir()) else { return Vec::new() };
    let mut out = Vec::new();
    walk_md(&dir, &dir, &mut out);
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out.into_iter().map(|(parts, path)| (parts.last().cloned().unwrap_or_default(), path)).collect()
}

/// Reads a file found by `arquivos_md`; the script does not catch errors here.
fn read_md(path: &Path) -> Result<String, Crash> {
    let raw = std::fs::read(path).map_err(|_| Crash("arquivo da análise ilegível"))?;
    py::decode_utf8_sig(&raw).map(py::universal_newlines).ok_or(NOT_UTF8)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The coding of a large study is one text of several megabytes, and
    /// most of it has nothing a pattern looks for.
    #[test]
    fn a_text_of_megabytes_is_read_to_the_end() {
        let longo = format!("{}12 códigos", "fala de quem viveu a enchente\n".repeat(80_000));
        let re = re(&format!(r"(?<![{W}])(\p{{Nd}}+)[{S}]+c[óo]digos(?![{W}])"));
        assert_eq!(find_all(&re, &longo).unwrap().len(), 1);
    }

    #[test]
    fn words_follow_python_word_characters() {
        // Python's \w leaves out combining marks and takes other numbers (²).
        assert_eq!(palavras("e\u{301}s x\u{b2}y a\u{203f}b").unwrap(), ["e", "s", "x\u{b2}y", "a", "b"]);
        assert_eq!(palavras("× ÷ d'água bem-vindo").unwrap(), ["×", "÷", "d'água", "bem-vindo"]);
    }

    #[test]
    fn normalising_strips_marks_quotes_and_spaces() {
        assert_eq!(normalizar("  “Quem *cobra*\u{1c}regra’s.”  "), "quem cobra regra's");
    }

    #[test]
    fn paragraphs_join_lines_and_drop_quote_marks() {
        assert_eq!(paragrafos("a\n> b\n\n \u{a0}\n\nc\n").unwrap(), ["a b", "c"]);
    }

    #[test]
    fn line_locator_ignores_case_as_python_does() {
        let m = RE_LINHA.captures("LİNHAſ \u{663}4").unwrap().unwrap();
        assert_eq!(&m[1], "\u{663}4");
        assert!(RE_LINHA.is_match("Linha 4").unwrap());
    }

    #[test]
    fn json_errors_use_python_wording() {
        let msg = |s: &str| json_error_msg(s, &serde_json::from_str::<Value>(s).unwrap_err());
        assert_eq!(msg("{"), "Expecting property name enclosed in double quotes");
        assert_eq!(msg("{\"a\":"), "Expecting value");
        assert_eq!(msg("{\"a\":1"), "Expecting ',' delimiter");
        assert_eq!(msg("[1,]"), "Illegal trailing comma before end of array");
        assert_eq!(msg("{\"a\":1,}"), "Illegal trailing comma before end of object");
        assert_eq!(msg("1 2"), "Extra data");
        assert_eq!(msg("{1:2}"), "Expecting property name enclosed in double quotes");
        assert_eq!(msg("{\"a\" 1}"), "Expecting ':' delimiter");
        assert_eq!(msg("[1 2]"), "Expecting ',' delimiter");
        assert_eq!(msg("\"abc"), "Unterminated string starting at");
        assert_eq!(msg("\"a\tb\""), "Invalid control character at");
        assert_eq!(msg("tru"), "Expecting value");
    }
}
