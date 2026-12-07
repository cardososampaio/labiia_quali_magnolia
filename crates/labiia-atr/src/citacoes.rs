//! The ATR skill's citation checker (`scripts/verificar_citacoes.py`),
//! with the same statuses, counts, locators and exit codes.
//!
//! Two modes:
//! - inventory: one row per corpus file, with its size, line count and SHA-256;
//! - verification: each citation is looked up literally in its declared
//!   source; failing that, with case and spacing normalised, first in the
//!   same source and then in the other corpus files; failing that, the most
//!   similar window of 1 to 5 lines is offered as a replacement when its
//!   similarity reaches 0.80.
//!
//! Text rules follow Python's: positions count code points, "whitespace" is
//! what `str.isspace` accepts, lines are what `str.splitlines` returns, and
//! the similarity is `difflib.SequenceMatcher(...).ratio()`.
//!
//! Error messages never carry file names or file content.

use crate::difflib;
use crate::py::{decode_utf8_sig as decode, is_py_space, py_splitlines, py_strip};
pub use crate::py::round3;
use fancy_regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

/// Fields every citation record must have, as strings.
pub const REQUIRED: [&str; 4] = ["citation_id", "text", "source", "declared_locator"];
/// Smallest similarity for which a replacement excerpt is offered.
pub const SIMILAR_THRESHOLD: f64 = 0.80;

const READ_ERROR: &str = "erro de leitura";

/// One corpus file in the inventory.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct InventarioRow {
    pub source: String,
    pub bytes: u64,
    pub lines: usize,
    pub sha256: String,
}

/// One citation to check.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Citacao {
    pub citation_id: String,
    pub text: String,
    pub source: String,
    pub declared_locator: String,
}

/// How a record's `source` becomes a path; `None` when it may not be read.
type Resolver<'a> = Box<dyn Fn(&str) -> Option<PathBuf> + 'a>;

/// Where the sources of the citations are, and which files are not part of
/// the corpus (the checker's own input and output).
pub struct Fontes<'a> {
    base: PathBuf,
    exclude: Vec<PathBuf>,
    resolve: Resolver<'a>,
}

impl<'a> Fontes<'a> {
    /// Sources only inside `base`: a relative path whose real location
    /// (after links) stays under `base`. Anything else is `source_missing`,
    /// so a citation cannot make the checker read a file outside the corpus.
    /// (The script also reads absolute and `..` sources; the program never
    /// does, so there is no constructor that allows it.)
    pub fn confined(base: &Path) -> Self {
        let owned = base.to_path_buf();
        Fontes {
            base: base.to_path_buf(),
            exclude: Vec::new(),
            resolve: Box::new(|_| None),
        }
        .resolving_with(move |source| crate::paths::existing(&owned, source))
    }

    /// Files left out of the corpus searches.
    pub fn excluding(mut self, paths: &[&Path]) -> Self {
        self.exclude = paths.iter().map(|p| identity(p)).collect();
        self
    }

    /// Replaces how a record's `source` becomes a path. `None` means the
    /// source may not be read (for example, it lies outside the corpus) and
    /// the citation is reported as `source_missing`.
    pub fn resolving_with(mut self, resolve: impl Fn(&str) -> Option<PathBuf> + 'a) -> Self {
        self.resolve = Box::new(resolve);
        self
    }

    fn excluded(&self, path: &Path) -> bool {
        !self.exclude.is_empty() && self.exclude.contains(&identity(path))
    }
}

/// Python's `bytes.splitlines()` count: lines end at `\n`, `\r` or `\r\n`.
fn byte_line_count(raw: &[u8]) -> usize {
    let mut count = 0;
    let mut i = 0;
    let mut open = false;
    while i < raw.len() {
        match raw[i] {
            b'\n' => {
                count += 1;
                open = false;
            }
            b'\r' => {
                count += 1;
                open = false;
                if raw.get(i + 1) == Some(&b'\n') {
                    i += 1;
                }
            }
            _ => open = true,
        }
        i += 1;
    }
    count + usize::from(open)
}

/// Every place `needle` occurs in `text`, without overlaps, as "linha N" or
/// "linhas N-M". Lines are counted by `\n` only, as the script does.
pub fn locators(text: &str, needle: &str) -> Vec<String> {
    let mut found = Vec::new();
    let newlines_in_needle = needle.matches('\n').count();
    let mut start = 0usize;
    let mut counted_to = 0usize;
    let mut newlines_before = 0usize;
    while start <= text.len() {
        let Some(rel) = text[start..].find(needle) else { break };
        let offset = start + rel;
        newlines_before += text[counted_to..offset].matches('\n').count();
        counted_to = offset;
        let first = newlines_before + 1;
        let last = first + newlines_in_needle;
        found.push(if first == last { format!("linha {first}") } else { format!("linhas {first}-{last}") });
        start = if needle.is_empty() {
            offset + text[offset..].chars().next().map_or(1, char::len_utf8)
        } else {
            offset + needle.len()
        };
    }
    found
}

/// `re.sub(r"\s+", " ", value).strip()`.
fn normalized(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut in_space = false;
    for c in value.chars() {
        if is_py_space(c) {
            if !in_space {
                out.push(' ');
            }
            in_space = true;
        } else {
            out.push(c);
            in_space = false;
        }
    }
    py_strip(&out).to_string()
}

/// The words of `value`, lower-cased, joined by "one or more spaces", matched
/// without regard to case. `None` when `value` has no words.
fn normalized_pattern(value: &str) -> Option<Regex> {
    let lower = normalized(value).to_lowercase();
    let words: Vec<String> = lower
        .split(is_py_space)
        .filter(|w| !w.is_empty())
        .map(|w| fancy_regex::escape(w).into_owned())
        .collect();
    if words.is_empty() {
        return None;
    }
    // A case-insensitive pattern takes about 200 bytes of compiled program
    // per character of the citation, so the limit grows with it, with room
    // to spare, up to MAX_NORMALIZED_CHARS.
    let chars = lower.chars().count();
    if chars > MAX_NORMALIZED_CHARS {
        // Rule: a citation longer than this skips the normalised search and
        // goes on to the similarity step, as if no normalised match existed.
        return None;
    }
    let pattern = format!("(?i){}", words.join(r"[\s\x1C-\x1F]+"));
    let limit = (chars * 512).max(10 * 1024 * 1024);
    // Within the limit the pattern always compiles; if it still failed, the
    // same rule as above applies.
    fancy_regex::RegexBuilder::new(&pattern).delegate_size_limit(limit).build().ok()
}

/// Longest citation, in characters, searched with case and spacing
/// normalised (about 60 pages of text).
pub const MAX_NORMALIZED_CHARS: usize = 200_000;

fn search<'t>(pattern: &Regex, text: &'t str) -> Option<&'t str> {
    pattern.find(text).ok().flatten().map(|m| m.as_str())
}

/// Longest citation, and longest window of lines, compared by similarity, in
/// characters. The comparison grows with the product of the two lengths, so
/// past this a check would run for minutes: a longer citation is reported as
/// not found by similarity, and a longer window is not a candidate.
pub const MAX_SIMILAR_CHARS: usize = 20_000;

/// Most comparison work one citation may take across all windows, counted as
/// citation length × window length summed over the windows compared. Past it
/// the search stops and keeps the best window found so far, so a long
/// citation checked against a long transcript ends in seconds, not minutes.
pub const MAX_SIMILAR_WORK: u64 = 500_000_000;

/// Best window of 1 to 5 consecutive lines, by similarity to `needle`: the
/// first window with the highest score wins. Within `MAX_SIMILAR_CHARS` and
/// `MAX_SIMILAR_WORK` only.
fn similar_search(needle: &str, text: &str) -> (f64, String) {
    let needle: Vec<char> = needle.chars().collect();
    let (mut best_score, mut best_seg) = (0.0f64, String::new());
    if needle.len() > MAX_SIMILAR_CHARS {
        return (best_score, best_seg);
    }
    let mut work: u64 = 0;
    let lines = py_splitlines(text);
    for i in 0..lines.len() {
        if work > MAX_SIMILAR_WORK {
            break;
        }
        for size in 1..6 {
            let end = i + size;
            if end > lines.len() {
                break;
            }
            let seg = lines[i..end].join("\n");
            let seg_chars: Vec<char> = seg.chars().collect();
            // Longer windows only grow from here.
            if seg_chars.len() > MAX_SIMILAR_CHARS {
                break;
            }
            work += (needle.len() as u64) * (seg_chars.len() as u64);
            let score = difflib::ratio(&needle, &seg_chars);
            if score > best_score {
                best_score = score;
                best_seg = seg;
            }
        }
    }
    (best_score, best_seg)
}

fn sha256(raw: &[u8]) -> String {
    Sha256::digest(raw).iter().map(|b| format!("{b:02x}")).collect()
}

/// What identifies a file on disk, for comparing paths: the real location,
/// or for a file that does not exist yet, its real folder and name.
fn identity(path: &Path) -> PathBuf {
    if let Ok(real) = std::fs::canonicalize(path) {
        return real;
    }
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => std::fs::canonicalize(parent)
            .map(|p| p.join(name))
            .unwrap_or_else(|_| path.to_path_buf()),
        _ => path.to_path_buf(),
    }
}

/// Collects files with their relative names; the names are NFC and meant for
/// display and comparison in the results, while the paths are what is read.
fn walk(base: &Path, folder: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        // Links and junctions are never followed: the corpus is what is
        // really inside its folder.
        if kind.is_symlink() {
            continue;
        }
        let path = entry.path();
        if kind.is_dir() {
            walk(base, &path, out);
        } else if kind.is_file()
            && let Ok(rel) = path.strip_prefix(base)
        {
            // Names are reported in NFC, the form the program writes, so
            // the same corpus gives the same names on every system.
            let text = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy().nfc().collect::<String>())
                .collect::<Vec<_>>()
                .join("/");
            out.push((text, path));
        }
    }
}

/// Files under `base`, sorted by their relative name (code point order).
fn files_under(base: &Path) -> Vec<(String, PathBuf)> {
    if !base.is_dir() {
        return Vec::new();
    }
    let mut out = Vec::new();
    walk(base, base, &mut out);
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

fn read_text(path: &Path) -> Option<(Vec<u8>, String)> {
    let raw = std::fs::read(path).ok()?;
    let text = decode(&raw)?;
    Some((raw, text))
}

/// Normalised search in the corpus files other than the declared source:
/// the excerpt may exist elsewhere, or with surface differences (double
/// spaces, capitals, a speaker prefix, a cut).
fn relocate(needle: &str, fontes: &Fontes, declared: &Path) -> Option<Map<String, Value>> {
    let pattern = normalized_pattern(needle)?;
    let declared = identity(declared);
    for (rel, path) in files_under(&fontes.base) {
        if fontes.excluded(&path) || identity(&path) == declared {
            continue;
        }
        let Some((raw, text)) = read_text(&path) else { continue };
        let Some(exact) = search(&pattern, &text) else { continue };
        let found = locators(&text, exact);
        let mut out = Map::new();
        out.insert("relocated_source".into(), rel.into());
        out.insert("relocated_locator".into(), found.first().cloned().unwrap_or_default().into());
        out.insert("candidate_exact".into(), exact.into());
        out.insert("relocated_sha256".into(), sha256(&raw).into());
        out.insert("metodo".into(), "normalizado".into());
        return Some(out);
    }
    None
}

struct Suggestion {
    similaridade: f64,
    source: String,
    locator: String,
    text: String,
}

/// The most similar excerpt in the corpus, when its rounded similarity
/// reaches the threshold. A later file replaces the best one only when its
/// raw score beats the best's rounded score, as in the script.
fn suggest(needle: &str, fontes: &Fontes) -> Option<Suggestion> {
    let mut best: Option<Suggestion> = None;
    for (rel, path) in files_under(&fontes.base) {
        if fontes.excluded(&path) {
            continue;
        }
        let Some((_, text)) = read_text(&path) else { continue };
        let (score, seg) = similar_search(needle, &text);
        if best.as_ref().is_none_or(|b| score > b.similaridade) {
            let found = locators(&text, &seg);
            best = Some(Suggestion {
                similaridade: round3(score),
                source: rel,
                locator: found.first().cloned().unwrap_or_default(),
                text: seg,
            });
        }
    }
    best.filter(|b| b.similaridade >= SIMILAR_THRESHOLD)
}

fn invalid(error: &str) -> Value {
    json!({ "status": "invalid_record", "error": error })
}

/// Inventory of `base` without the file `output`: the rows, and whether the
/// inventory is valid. An invalid inventory is a single `invalid_record` row.
pub fn inventory(base: &Path, output: Option<&Path>) -> (Vec<Value>, bool) {
    if !base.is_dir() {
        return (vec![invalid("corpus não é diretório")], false);
    }
    let excluded = output.map(identity);
    let mut rows = Vec::new();
    for (rel, path) in files_under(base) {
        if excluded.as_ref().is_some_and(|e| *e == identity(&path)) {
            continue;
        }
        let Ok(raw) = std::fs::read(&path) else {
            return (vec![invalid(READ_ERROR)], false);
        };
        let row = InventarioRow {
            source: rel,
            bytes: raw.len() as u64,
            lines: byte_line_count(&raw),
            sha256: sha256(&raw),
        };
        rows.push(serde_json::to_value(row).unwrap_or(Value::Null));
    }
    if rows.is_empty() {
        return (vec![invalid("corpus sem arquivos")], false);
    }
    (rows, true)
}

/// The inventory of `dir`, one row per file; empty when it cannot be made.
pub fn inventario(dir: &Path) -> Vec<InventarioRow> {
    match inventory(dir, None) {
        (rows, true) => rows.into_iter().filter_map(|r| serde_json::from_value(r).ok()).collect(),
        _ => Vec::new(),
    }
}

/// Exit code of the inventory mode: 0 when valid, 2 otherwise.
pub fn inventory_exit_code(valid: bool) -> i32 {
    if valid { 0 } else { 2 }
}

/// Checks one record, as the script's `verify`: the result row, and whether
/// the record was valid.
pub fn verify_record(record: &Value, fontes: &Fontes) -> (Value, bool) {
    let fields = record.as_object();
    let valid = fields.is_some_and(|o| {
        REQUIRED.iter().all(|k| o.get(*k).is_some_and(Value::is_string))
            && ["citation_id", "text", "source"]
                .iter()
                .all(|k| !py_strip(o[*k].as_str().unwrap_or_default()).is_empty())
    });
    let Some(o) = fields.filter(|_| valid) else {
        let citation_id = fields
            .and_then(|o| o.get("citation_id"))
            .cloned()
            .unwrap_or_else(|| Value::String(String::new()));
        return (
            json!({
                "citation_id": citation_id,
                "status": "invalid_record",
                "error": format!("campos obrigatórios: {}", REQUIRED.join(", ")),
            }),
            false,
        );
    };
    let get = |k: &str| o[k].as_str().unwrap_or_default();
    let (needle, source_text, declared_locator) = (get("text"), get("source"), get("declared_locator"));

    let mut result = Map::new();
    result.insert("citation_id".into(), get("citation_id").into());
    result.insert("source".into(), source_text.into());
    result.insert("declared_locator".into(), declared_locator.into());
    let done = |result: Map<String, Value>| (Value::Object(result), true);

    let source = match (fontes.resolve)(source_text) {
        Some(path) if path.is_file() => path,
        _ => {
            result.insert("status".into(), "source_missing".into());
            result.insert("computed_locators".into(), json!([]));
            result.insert("source_sha256".into(), "".into());
            return done(result);
        }
    };
    let raw = match std::fs::read(&source) {
        Ok(raw) => raw,
        Err(_) => {
            result.insert("status".into(), "source_unreadable".into());
            result.insert("computed_locators".into(), json!([]));
            result.insert("source_sha256".into(), "".into());
            result.insert("error".into(), READ_ERROR.into());
            return done(result);
        }
    };
    let Some(text) = decode(&raw) else {
        result.insert("status".into(), "source_unreadable".into());
        result.insert("computed_locators".into(), json!([]));
        result.insert("source_sha256".into(), sha256(&raw).into());
        result.insert("error".into(), "o arquivo não está em UTF-8".into());
        return done(result);
    };

    let matches = locators(&text, needle);
    let source_sha = sha256(&raw);
    result.insert("computed_locators".into(), json!(matches));
    result.insert("source_sha256".into(), source_sha.clone().into());
    result.insert("match_count".into(), matches.len().into());

    let declared = py_strip(declared_locator);
    if matches.len() == 1 {
        let status = if !declared.is_empty() && declared != matches[0] {
            "exact_locator_mismatch"
        } else {
            "verified_exact"
        };
        result.insert("status".into(), status.into());
        return done(result);
    }
    if matches.len() > 1 {
        let status = if matches.iter().any(|m| m == declared) {
            "verified_exact"
        } else {
            "exact_multiple_needs_locator"
        };
        result.insert("status".into(), status.into());
        return done(result);
    }

    // Normalised search (case, spaces, line breaks) in the declared source.
    if let Some(pattern) = normalized_pattern(needle)
        && let Some(exact) = search(&pattern, &text)
    {
        let found = locators(&text, exact);
        result.insert("status".into(), "relocalizado".into());
        result.insert("relocated_source".into(), source_text.into());
        result.insert("relocated_locator".into(), found.first().cloned().unwrap_or_default().into());
        result.insert("candidate_exact".into(), exact.into());
        result.insert("relocated_sha256".into(), source_sha.into());
        result.insert("metodo".into(), "normalizado".into());
        return done(result);
    }

    if let Some(relocated) = relocate(needle, fontes, &source) {
        result.insert("status".into(), "relocalizado".into());
        result.extend(relocated);
        return done(result);
    }

    // The closest similar excerpt, offered as a replacement.
    if let Some(s) = suggest(needle, fontes) {
        result.insert("status".into(), "substituir".into());
        result.insert("trecho_original".into(), needle.into());
        result.insert("similaridade".into(), json!(s.similaridade));
        result.insert("suggested_source".into(), s.source.into());
        result.insert("suggested_locator".into(), s.locator.into());
        result.insert("suggested_text".into(), s.text.into());
        // The suggested excerpt is another text and may not support the
        // same claim: the swap holds only after its fit is judged again.
        result.insert("reavaliar_adequacao".into(), true.into());
        return done(result);
    }

    result.insert("status".into(), "not_found".into());
    done(result)
}

/// Checks numbered records (line number, parsed record) and returns the rows
/// and the script's exit code: 2 when a record is invalid or there is none,
/// 0 when every citation is `verified_exact`, 1 otherwise.
fn verify_numbered(records: impl IntoIterator<Item = (usize, Value)>, fontes: &Fontes) -> (Vec<Value>, i32) {
    let mut rows = Vec::new();
    let mut any_invalid = false;
    for (line_number, record) in records {
        let (mut row, valid) = verify_record(&record, fontes);
        if !valid {
            any_invalid = true;
            row["input_line"] = line_number.into();
        }
        rows.push(row);
    }
    if rows.is_empty() {
        let row = json!({
            "citation_id": "",
            "status": "invalid_record",
            "error": "nenhuma citação informada",
        });
        return (vec![row], 2);
    }
    if any_invalid {
        return (rows, 2);
    }
    let all_exact = rows.iter().all(|r| r["status"] == "verified_exact");
    (rows, if all_exact { 0 } else { 1 })
}

/// The script's `--input` mode over the citation file's bytes (`None` when it
/// could not be read): one JSON record per line, blank lines skipped.
pub fn verify_jsonl(input: Option<&[u8]>, fontes: &Fontes) -> (Vec<Value>, i32) {
    let Some(text) = input.and_then(decode) else {
        let row = json!({ "citation_id": "", "status": "invalid_record", "error": READ_ERROR });
        return (vec![row], 2);
    };
    let records = py_splitlines(&text)
        .into_iter()
        .enumerate()
        .filter(|(_, line)| !py_strip(line).is_empty())
        .map(|(i, line)| {
            let record = serde_json::from_str::<Value>(line)
                .unwrap_or_else(|_| json!({ "citation_id": "", "_error": "json inválido" }));
            (i + 1, record)
        })
        .collect::<Vec<_>>();
    verify_numbered(records, fontes)
}

/// Checks the citations against the files under `base` and returns one row
/// per citation and the script's exit code (0, 1 or 2).
pub fn verificar(citacoes: &[Citacao], base: &Path) -> (Vec<Value>, i32) {
    let records = citacoes
        .iter()
        .enumerate()
        .map(|(i, c)| (i + 1, serde_json::to_value(c).unwrap_or(Value::Null)));
    verify_numbered(records, &Fontes::confined(base))
}

/// Rows as JSON lines, written as Python's `json.dumps(row, ensure_ascii=False)`
/// writes them (", " and ": " between items), so the file is the script's.
pub fn jsonl(rows: &[Value]) -> String {
    let mut out = Vec::new();
    for row in rows {
        let mut ser = serde_json::Serializer::with_formatter(&mut out, PyFormatter);
        if row.serialize(&mut ser).is_ok() {
            out.push(b'\n');
        }
    }
    String::from_utf8(out).unwrap_or_default()
}

struct PyFormatter;

impl serde_json::ser::Formatter for PyFormatter {
    fn begin_array_value<W: ?Sized + std::io::Write>(&mut self, w: &mut W, first: bool) -> std::io::Result<()> {
        if first { Ok(()) } else { w.write_all(b", ") }
    }
    fn begin_object_key<W: ?Sized + std::io::Write>(&mut self, w: &mut W, first: bool) -> std::io::Result<()> {
        if first { Ok(()) } else { w.write_all(b", ") }
    }
    fn begin_object_value<W: ?Sized + std::io::Write>(&mut self, w: &mut W) -> std::io::Result<()> {
        w.write_all(b": ")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_matches_python_round_with_ties_to_even() {
        // round(0.8125, 3) == 0.812, round(0.0625, 3) == 0.062, round(0.1875, 3) == 0.188
        assert_eq!(round3(0.8125), 0.812);
        assert_eq!(round3(0.0625), 0.062);
        assert_eq!(round3(0.1875), 0.188);
        assert_eq!(round3(0.7995), 0.799);
        assert_eq!(round3(0.9230769230769231), 0.923);
    }

    #[test]
    fn lines_split_where_python_splits_them() {
        assert_eq!(py_splitlines("a\r\nb\rc\nd\u{2028}e\u{1c}f\u{85}g\u{b}h\u{c}i\n"), ["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
        assert_eq!(py_splitlines(""), Vec::<&str>::new());
        assert_eq!(py_splitlines("\n\n"), ["", ""]);
        assert_eq!(byte_line_count(b"um\ndois\n"), 2);
        assert_eq!(byte_line_count(b"a\r\nb\rc"), 3);
        assert_eq!(byte_line_count(b""), 0);
        assert_eq!(byte_line_count(b"a\x0bb"), 1);
    }

    #[test]
    fn locators_count_lines_by_newline_and_never_overlap() {
        assert_eq!(locators("aa\naa\n", "aa"), ["linha 1", "linha 2"]);
        assert_eq!(locators("aaa", "aa"), ["linha 1"]);
        assert_eq!(locators("x\ny\nz", "y\nz"), ["linhas 2-3"]);
        assert_eq!(locators("ab", ""), ["linha 1", "linha 1", "linha 1"]);
        assert_eq!(locators("é\né", "é"), ["linha 1", "linha 2"]);
    }

    #[test]
    fn whitespace_is_what_python_str_isspace_accepts() {
        assert_eq!(normalized("\u{1f} a\u{a0}\u{3000}b\t\n"), "a b");
        assert!(normalized_pattern(" \u{2003} ").is_none());
        let pattern = normalized_pattern("O  PIOR").unwrap();
        assert_eq!(search(&pattern, "é o\u{1c}pior"), Some("o\u{1c}pior"));
    }

    #[test]
    fn long_citations_up_to_the_limit_still_get_the_normalised_search() {
        let words: Vec<&str> = std::iter::repeat_n("participação", 70_000 / 13).collect();
        let citation = words.join("  ").to_uppercase();
        let text = format!("início {} fim", words.join(" "));
        // Past the 10 MB default program size (about 50 000 characters).
        assert!(citation.chars().count() > 70_000);
        let pattern = normalized_pattern(&citation).expect("compiles within the limit");
        assert_eq!(search(&pattern, &text).map(|m| m.chars().count()), Some(words.join(" ").chars().count()));
        // Past the limit the normalised step is skipped, by rule.
        let longer = "a ".repeat(MAX_NORMALIZED_CHARS);
        assert!(normalized_pattern(&longer).is_none());
    }

    #[test]
    fn similarity_is_compared_only_within_its_length_limit() {
        let text = "primeira fala da entrevista\nsegunda fala\n";
        let (score, seg) = similar_search("primeira fala da entrevista", text);
        assert_eq!((score, seg.as_str()), (1.0, "primeira fala da entrevista"));
        // A citation past the limit is not compared at all: not found by similarity.
        let long = "palavra ".repeat(MAX_SIMILAR_CHARS / 8 + 1);
        assert!(long.chars().count() > MAX_SIMILAR_CHARS);
        assert_eq!(similar_search(&long, &format!("{long}\n")), (0.0, String::new()));
        // A window of lines past the limit is not a candidate; shorter ones in the same text still are.
        let huge = "x".repeat(MAX_SIMILAR_CHARS + 1);
        let started = std::time::Instant::now();
        let (score, seg) = similar_search("segunda fala", &format!("{huge}\nsegunda fala\n{huge}\n"));
        assert_eq!((score, seg.as_str()), (1.0, "segunda fala"));
        assert!(started.elapsed() < std::time::Duration::from_secs(30));
    }

    #[test]
    fn similarity_search_stops_at_its_work_budget_and_keeps_the_best_so_far() {
        // A long citation against thousands of long lines would compare for minutes.
        let needle = "a".repeat(10_000);
        let line = "b".repeat(10_000);
        let mut text = String::from("aaaa\n");
        for _ in 0..2_000 {
            text.push_str(&line);
            text.push('\n');
        }
        let started = std::time::Instant::now();
        let (score, seg) = similar_search(&needle, &text);
        assert!(started.elapsed() < std::time::Duration::from_secs(30));
        // The first line, compared before the budget ran out, is still the best match.
        assert!(score > 0.0);
        assert!(seg.starts_with("aaaa"));
    }

    #[test]
    fn rows_are_written_like_python_json_dumps() {
        let rows = vec![json!({ "a": "é\n\u{1}", "b": [1, 0.812, true], "c": "" })];
        assert_eq!(jsonl(&rows), "{\"a\": \"é\\n\\u0001\", \"b\": [1, 0.812, true], \"c\": \"\"}\n");
    }
}
