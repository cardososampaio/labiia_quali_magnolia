//! Anonymising a corpus for the AI's output. The program, never the model,
//! replaces the names the model points out and, by itself, the contact data
//! it finds (e-mail addresses, Brazilian phone numbers, CPF numbers and site
//! addresses). The replacement table undoes it, so it is as sensitive as the
//! corpus itself.
//!
//! Rules:
//! - a name is replaced only as whole words, without regard to case, with
//!   Unicode letters, digits and combining marks as word characters ("Ana"
//!   is not replaced inside "Mariana" or "Anaís"); longer names win over
//!   their parts; a name never crosses a line break; typographic apostrophes
//!   and hyphens inside a name count as the plain ones;
//! - only text without line breaks is replaced, and substitutes have none,
//!   so every file keeps its line count and the skill's `linha N` locators
//!   hold in both corpora;
//! - a name gets one number for the whole corpus and for every later call;
//!   the spelling the model gave gets the plain substitute (`[PESSOA_1]`), so
//!   the model's own prose undoes to the name as it was pointed out; another
//!   spelling (other case, other spacing) gets the same number with a
//!   spelling index (`[PESSOA_1.2]`), so undoing restores each occurrence of
//!   the corpus exactly as it was written;
//! - a later call only adds entries, and numbering continues per class;
//! - the table is saved before the copy, and the copy is built beside the
//!   output folder and swapped in whole, so the copy never holds a
//!   substitute the table does not know.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

pub const PESSOA: &str = "PESSOA";
pub const LOCAL: &str = "LOCAL";
pub const ORG: &str = "ORG";
pub const CONTATO: &str = "CONTATO";
/// Classes in the order the tool reports them.
pub const CLASSES: [&str; 4] = [PESSOA, LOCAL, ORG, CONTATO];

/// What the model is told about the `anonimizar` tool.
pub const DESCRICAO_FERRAMENTA: &str = "\
Anonimiza o corpus para a saída: o programa troca os nomes indicados e, sozinho, e-mails, telefones, \
CPF e endereços de site, e grava a cópia em corpus-anonimizado/, com o mesmo número de linhas em cada \
arquivo. nomes: lista de { texto, classe }, com classe PESSOA, LOCAL, ORG ou CONTATO (CONTATO serve \
para um contato que o programa não achou sozinho). A troca vale só para a palavra inteira e não \
distingue maiúsculas: um nome que também é palavra comum (Clara, Rosa, Luz) é trocado em todo o corpus, \
também onde é a palavra comum. Indique o nome com a grafia que você vai usar no texto. Cada nome recebe \
um substituto estável, como [PESSOA_1]; outras grafias do mesmo nome recebem o mesmo número com um \
índice, como [PESSOA_1.2]. Pode chamar de novo com mais nomes: os substitutos já dados não mudam. \
Devolve { trocas, por_classe, nao_encontrados }, sem os nomes.";

/// One replacement: `original` is the exact text of the corpus (one spelling)
/// and `substituto` what stands in for it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Troca {
    pub original: String,
    pub substituto: String,
    pub classe: String,
}

pub type Tabela = Vec<Troca>;

/// A name the model points out, with its class (`PESSOA`, `LOCAL`, `ORG`, or
/// `CONTATO` for contact data the patterns missed).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct NomeIndicado {
    pub texto: String,
    pub classe: String,
}

/// What a call did: the whole table (earlier entries first), how many
/// occurrences were replaced in the corpus, in total and per class, and how
/// many of the names pointed out were not found.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Resultado {
    pub tabela: Tabela,
    pub trocas: usize,
    pub por_classe: Vec<(String, usize)>,
    pub nao_encontrados: usize,
}

impl Resultado {
    /// The tool's reply: counts only, never an original.
    pub fn resumo(&self) -> Value {
        let mut por_classe = Map::new();
        for (classe, n) in &self.por_classe {
            por_classe.insert(classe.clone(), (*n).into());
        }
        json!({ "trocas": self.trocas, "por_classe": por_classe, "nao_encontrados": self.nao_encontrados })
    }
}

/// The table file at the analysis root.
#[derive(Serialize, Deserialize)]
struct Arquivo {
    versao: u32,
    trocas: Tabela,
}

// --- Contact data ---------------------------------------------------------

/// The subscriber part of a Brazilian phone number: a mobile number (9 and
/// eight digits) or a landline (eight digits from 2 to 5). A landline block
/// starting with 20 is left out, so years such as 2019 or 2020 are never a
/// phone number.
const ASSINANTE: &str = r"(?:9[ \t.\-]?[0-9]{4}|2[1-9][0-9]{2}|[3-5][0-9]{3})[ \t.\-]?[0-9]{4}";

/// Context around a phone number: no letter, digit or number punctuation
/// right before it, and no digit or hyphen (nor `.`/`,` with a digit) after.
const ANTES_TEL: &str = r"(?:^|[^\p{L}\p{N}+\-.,/])";
const DEPOIS_NUM: &str = r"(?:$|[^\p{N}\-.,]|[.,](?:$|\P{N}))";

/// Contact patterns, tried in this order at each position, each one as
/// (context before, the contact, context after). They run on one line at a
/// time with the `regex` crate, which takes linear time; the context is
/// matched around the contact instead of by look-arounds. They are
/// conservative: plain numbers such as years, year ranges, pages, ISBN or
/// CEP are never taken.
pub fn padroes_contato() -> Vec<(String, String, String)> {
    let p = |a: &str, c: &str, d: &str| (a.to_string(), c.to_string(), d.to_string());
    vec![
        // E-mail address, letters of any language in the name part.
        p(
            r"(?:^|[^\p{L}\p{N}._%+\-])",
            r"[\p{L}\p{N}._%+\-]+@[\p{L}\p{N}\-]+(?:\.[\p{L}\p{N}\-]+)*\.\p{L}{2,}",
            r"(?:$|[^\p{L}\p{N}\-])",
        ),
        // Site address with a scheme or `www.`.
        p(r"(?:^|[^\p{L}\p{N}])", r#"(?i:https?://|www\.)[^\s<>"'()\[\]{}]+"#, ""),
        // Site address without a scheme, only with the usual endings.
        p(
            r"(?:^|[^\p{L}\p{N}@.\-])",
            r#"(?i:[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]*[a-z0-9])?)*\.(?:com|net|org|gov|edu)(?:\.br)?(?:/[^\s<>"'()\[\]{}]*)?)"#,
            r"(?:$|[^\p{L}\p{N}\-])",
        ),
        // CPF: 000.000.000-00, 000000000-00, 000 000 000 00 or eleven digits
        // (also a mobile number with its area code).
        p(
            r"(?:^|[^\p{N}.,\-/])",
            r"[0-9]{3}[ .]?[0-9]{3}[ .]?[0-9]{3}[ .\-]?[0-9]{2}",
            r"(?:$|[^\p{N}\-/.,]|[.,](?:$|\P{N}))",
        ),
        // Phone with +55: +55 41 99999-9999, +55-41-99999-8888, +55 (41) 3333-3333.
        p(ANTES_TEL, &format!(r"\+55[ \t.\-]?(?:\(0?[0-9]{{2}}\)|0?[0-9]{{2}})[ \t.\-]?{ASSINANTE}"), DEPOIS_NUM),
        // Phone with the area code in parentheses: (41) 99999-9999, (041) 3333 3333.
        p(ANTES_TEL, &format!(r"\(0?[0-9]{{2}}\)[ \t]?{ASSINANTE}"), DEPOIS_NUM),
        // Mobile phone with a separate area code: 41 99999-8888, 41-99999-8888, 41 999998888.
        p(ANTES_TEL, r"0?[0-9]{2}[ \t.\-]9[ \t.\-]?[0-9]{4}[ \t.\-]?[0-9]{4}", DEPOIS_NUM),
        // Mobile phone without area code: 99999-8888, 99999 8888.
        p(ANTES_TEL, r"9[0-9]{4}[ \t\-][0-9]{4}", DEPOIS_NUM),
        // Toll-free number: 0800 123 4567.
        p(ANTES_TEL, r"0800[ \t\-]?[0-9]{3}[ \t\-]?[0-9]{4}", DEPOIS_NUM),
    ]
}

struct Contatos {
    re: regex::Regex,
    groups: usize,
}

impl Contatos {
    fn new() -> Self {
        let parts: Vec<String> = padroes_contato()
            .iter()
            .enumerate()
            .map(|(i, (a, c, d))| format!("{a}(?P<c{i}>{c}){d}"))
            .collect();
        let groups = parts.len();
        let re = regex::Regex::new(&parts.join("|")).expect("contact patterns are valid");
        Contatos { re, groups }
    }

    /// Byte spans of contact data in one line, in order, without overlap.
    fn in_line(&self, line: &str, offset: usize, out: &mut Vec<(usize, usize)>) {
        let mut pos = 0;
        while pos <= line.len() {
            let Some(caps) = self.re.captures_at(line, pos) else { break };
            let Some(core) = (0..self.groups).find_map(|i| caps.name(&format!("c{i}"))) else { break };
            let end = aparar(line, core.start(), core.end());
            if end > core.start() {
                out.push((offset + core.start(), offset + end));
            }
            // The next search starts right after the contact, so the
            // character there can be the context before the next one.
            pos = core.end().max(pos + 1);
            while pos < line.len() && !line.is_char_boundary(pos) {
                pos += 1;
            }
        }
    }

    /// Byte spans of contact data in `texto`, line by line.
    fn find(&self, texto: &str) -> Vec<(usize, usize)> {
        let mut out = Vec::new();
        let mut start = 0;
        for (i, c) in texto.char_indices() {
            if is_line_break(c) {
                self.in_line(&texto[start..i], start, &mut out);
                start = i + c.len_utf8();
            }
        }
        self.in_line(&texto[start..], start, &mut out);
        out
    }
}

/// A site address ends before trailing punctuation that closes the sentence.
fn aparar(texto: &str, start: usize, end: usize) -> usize {
    let mut end = end;
    while end > start {
        let last = texto[start..end].chars().next_back().unwrap();
        if matches!(last, '.' | ',' | ';' | ':' | '!' | '?') {
            end -= last.len_utf8();
        } else {
            break;
        }
    }
    end
}

// --- Names -----------------------------------------------------------------

fn is_line_break(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{b}' | '\u{c}' | '\u{85}' | '\u{2028}' | '\u{2029}')
}

fn is_word(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || unicode_normalization::char::is_combining_mark(c)
}

fn is_space(c: char) -> bool {
    c.is_whitespace() && !is_line_break(c)
}

/// Typographic apostrophes and hyphens compare as the plain ones.
fn fold_punct(c: &str) -> String {
    match c {
        "\u{2019}" | "\u{2018}" | "\u{2bc}" | "\u{2032}" | "\u{b4}" | "`" => "'".to_string(),
        "\u{2010}" | "\u{2011}" | "\u{2012}" | "\u{2013}" | "\u{2014}" | "\u{2212}" => "-".to_string(),
        other => other.nfc().collect(),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Word,
    Space,
    Other,
}

/// Text cut into word runs, runs of spaces without line breaks, and single
/// other characters (punctuation, line breaks), as byte spans.
fn tokens(texto: &str) -> Vec<(Kind, usize, usize)> {
    let mut out: Vec<(Kind, usize, usize)> = Vec::new();
    for (i, c) in texto.char_indices() {
        let kind = if is_word(c) {
            Kind::Word
        } else if is_space(c) {
            Kind::Space
        } else {
            Kind::Other
        };
        let end = i + c.len_utf8();
        match out.last_mut() {
            Some((k, _, e)) if *k == kind && kind != Kind::Other => *e = end,
            _ => out.push((kind, i, end)),
        }
    }
    out
}

fn fold(word: &str) -> String {
    word.nfc().collect::<String>().to_lowercase()
}

/// One part of a name as it is compared.
#[derive(Clone, PartialEq, Eq, Hash, Debug)]
enum Part {
    Word(String),
    Space,
    Char(String),
}

/// A name cut into parts, starting and ending with a word, or `None` when
/// it has no word at all. Any whitespace inside a name, a line break
/// included, matches only spaces in the text.
fn parts_of_name(nome: &str) -> Option<Vec<Part>> {
    let mut parts = Vec::new();
    for (kind, s, e) in tokens(nome) {
        let piece = &nome[s..e];
        let part = match kind {
            Kind::Word => Part::Word(fold(piece)),
            Kind::Space => Part::Space,
            Kind::Other if piece.chars().all(char::is_whitespace) => Part::Space,
            Kind::Other => Part::Char(fold_punct(piece)),
        };
        if part == Part::Space && parts.last() == Some(&Part::Space) {
            continue;
        }
        parts.push(part);
    }
    while matches!(parts.first(), Some(p) if !matches!(p, Part::Word(_))) {
        parts.remove(0);
    }
    while matches!(parts.last(), Some(p) if !matches!(p, Part::Word(_))) {
        parts.pop();
    }
    (!parts.is_empty()).then_some(parts)
}

/// The key that makes two spellings the same name.
fn key_of(parts: &[Part]) -> String {
    parts
        .iter()
        .map(|p| match p {
            Part::Word(w) => w.as_str(),
            Part::Space => " ",
            Part::Char(c) => c.as_str(),
        })
        .collect()
}

/// Names to look for, indexed by their first word, longer names first.
struct Nomes {
    by_first: HashMap<String, Vec<Vec<Part>>>,
}

impl Nomes {
    fn new(all: impl IntoIterator<Item = Vec<Part>>) -> Self {
        let mut by_first: HashMap<String, Vec<Vec<Part>>> = HashMap::new();
        for parts in all {
            let Part::Word(first) = &parts[0] else { continue };
            let list = by_first.entry(first.clone()).or_default();
            if !list.contains(&parts) {
                list.push(parts);
            }
        }
        for list in by_first.values_mut() {
            list.sort_by(|a, b| {
                b.len().cmp(&a.len()).then_with(|| key_of(b).chars().count().cmp(&key_of(a).chars().count()))
            });
        }
        Nomes { by_first }
    }

    /// Spans of names in `texto[from..to]`, with each one's key.
    fn find(&self, texto: &str, from: usize, to: usize, out: &mut Vec<(usize, usize, String)>) {
        if self.by_first.is_empty() || from >= to {
            return;
        }
        let segment = &texto[from..to];
        let toks = tokens(segment);
        let mut folded: Vec<Option<String>> = vec![None; toks.len()];
        let fold_at = |i: usize, folded: &mut Vec<Option<String>>| -> String {
            folded[i].get_or_insert_with(|| fold(&segment[toks[i].1..toks[i].2])).clone()
        };
        let mut i = 0;
        while i < toks.len() {
            if toks[i].0 != Kind::Word {
                i += 1;
                continue;
            }
            let first = fold_at(i, &mut folded);
            let mut matched = None;
            if let Some(candidates) = self.by_first.get(&first) {
                'names: for parts in candidates {
                    if i + parts.len() > toks.len() {
                        continue;
                    }
                    for (k, part) in parts.iter().enumerate().skip(1) {
                        let (kind, s, e) = toks[i + k];
                        let ok = match part {
                            Part::Word(w) => kind == Kind::Word && &fold_at(i + k, &mut folded) == w,
                            Part::Space => kind == Kind::Space,
                            Part::Char(c) => kind == Kind::Other && fold_punct(&segment[s..e]) == *c,
                        };
                        if !ok {
                            continue 'names;
                        }
                    }
                    matched = Some((parts.len(), key_of(parts)));
                    break;
                }
            }
            match matched {
                Some((len, key)) => {
                    out.push((from + toks[i].1, from + toks[i + len - 1].2, key));
                    i += len;
                }
                None => i += 1,
            }
        }
    }
}

// --- The table ----------------------------------------------------------------

/// `[CLASSE_n]` or `[CLASSE_n.k]` read back into its class and number.
fn parse_substituto(s: &str) -> Option<(&str, u64)> {
    let inner = s.strip_prefix('[')?.strip_suffix(']')?;
    let (classe, rest) = inner.rsplit_once('_')?;
    let number = rest.split('.').next()?;
    Some((classe, number.parse().ok()?))
}

/// Builds the table while the corpus is read: earlier entries stay as they
/// are, and new ones continue the numbering of their class.
struct Builder {
    tabela: Tabela,
    by_spelling: HashMap<String, String>,
    /// Name key → (class, number).
    names: HashMap<String, (String, u64)>,
    spellings_of: HashMap<(String, u64), u64>,
    next: HashMap<String, u64>,
    /// Name key → the spelling the model gave, when the corpus has it.
    preferred: HashMap<String, String>,
}

impl Builder {
    fn new(anterior: &Tabela) -> Result<Self, String> {
        let mut b = Builder {
            tabela: Vec::new(),
            by_spelling: HashMap::new(),
            names: HashMap::new(),
            spellings_of: HashMap::new(),
            next: HashMap::new(),
            preferred: HashMap::new(),
        };
        for troca in anterior {
            let (classe, n) = parse_substituto(&troca.substituto).ok_or("invalid-table")?;
            if classe != troca.classe
                || !CLASSES.contains(&classe)
                || troca.original.is_empty()
                || troca.original.contains(is_line_break)
                || b.by_spelling.contains_key(&troca.original)
            {
                return Err("invalid-table".into());
            }
            let next = b.next.entry(classe.to_string()).or_insert(1);
            *next = (*next).max(n + 1);
            match parts_of_name(&troca.original) {
                Some(parts) => {
                    b.names.entry(key_of(&parts)).or_insert((classe.to_string(), n));
                    *b.spellings_of.entry((classe.to_string(), n)).or_insert(0) += 1;
                }
                None if classe != CONTATO => return Err("invalid-table".into()),
                None => {}
            }
            b.by_spelling.insert(troca.original.clone(), troca.substituto.clone());
            b.tabela.push(troca.clone());
        }
        Ok(b)
    }

    fn add(&mut self, original: &str, substituto: String, classe: &str) -> String {
        self.by_spelling.insert(original.to_string(), substituto.clone());
        self.tabela.push(Troca { original: original.to_string(), substituto: substituto.clone(), classe: classe.to_string() });
        substituto
    }

    fn number(&mut self, classe: &str) -> u64 {
        let next = self.next.entry(classe.to_string()).or_insert(1);
        let n = *next;
        *next += 1;
        n
    }

    fn contato(&mut self, original: &str) -> String {
        if let Some(s) = self.by_spelling.get(original) {
            return s.clone();
        }
        let n = self.number(CONTATO);
        self.add(original, format!("[{CONTATO}_{n}]"), CONTATO)
    }

    /// The substitute of one spelling of a name; `indicated` gives the class
    /// of a name the table does not have yet. A new name's plain substitute
    /// goes to the spelling the model gave when the corpus has it, and
    /// otherwise to the first spelling found.
    fn nome(&mut self, original: &str, key: &str, indicated: &HashMap<String, String>) -> (String, String) {
        if let Some(s) = self.by_spelling.get(original) {
            let classe = parse_substituto(s).map(|(c, _)| c.to_string()).unwrap_or_default();
            return (s.clone(), classe);
        }
        let (classe, n) = match self.names.get(key) {
            Some((classe, n)) => (classe.clone(), *n),
            None => {
                let classe = indicated.get(key).cloned().unwrap_or_else(|| PESSOA.to_string());
                let n = self.number(&classe);
                self.names.insert(key.to_string(), (classe.clone(), n));
                let base = self.preferred.get(key).cloned().unwrap_or_else(|| original.to_string());
                self.spellings_of.insert((classe.clone(), n), 1);
                let plain = self.add(&base, format!("[{classe}_{n}]"), &classe);
                if base == original {
                    return (plain, classe);
                }
                (classe, n)
            }
        };
        let count = self.spellings_of.entry((classe.clone(), n)).or_insert(0);
        *count += 1;
        let substituto = format!("[{classe}_{n}.{count}]");
        (self.add(original, substituto, &classe), classe)
    }
}

// --- Files ---------------------------------------------------------------------

fn io<E>(_: E) -> String {
    "io-error".to_string()
}

/// Files under `folder`, as paths relative to it, sorted; links are never
/// followed.
fn files(folder: &Path) -> Result<Vec<PathBuf>, String> {
    fn walk(base: &Path, folder: &Path, out: &mut Vec<PathBuf>) -> Result<(), String> {
        for entry in std::fs::read_dir(folder).map_err(io)? {
            let entry = entry.map_err(io)?;
            let kind = entry.file_type().map_err(io)?;
            if kind.is_symlink() {
                continue;
            }
            let path = entry.path();
            if kind.is_dir() {
                walk(base, &path, out)?;
            } else if kind.is_file() {
                out.push(path.strip_prefix(base).map_err(io)?.to_path_buf());
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    walk(folder, folder, &mut out)?;
    out.sort();
    Ok(out)
}

/// Removes a file, folder or link without following links.
fn remove(path: &Path) -> Result<(), String> {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return Ok(()) };
    let removed = if meta.is_symlink() {
        std::fs::remove_file(path).or_else(|_| std::fs::remove_dir(path))
    } else if meta.is_dir() {
        std::fs::remove_dir_all(path)
    } else {
        std::fs::remove_file(path)
    };
    removed.map_err(io)
}

/// `<folder>` with a suffix, beside it.
fn beside(folder: &Path, suffix: &str) -> PathBuf {
    let mut name = folder.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

/// The temporary folders the copy is built in and swapped through. They
/// are emptied before use, so what an interruption leaves there is never
/// taken for the copy.
pub fn pastas_temporarias(destino: &Path) -> [PathBuf; 2] {
    [beside(destino, ".tmp"), beside(destino, ".old")]
}

/// Writes the copy into a fresh folder beside `destino` and swaps it in.
fn write_copy(destino: &Path, outputs: Vec<(PathBuf, String)>) -> Result<(), String> {
    let [building, old] = pastas_temporarias(destino);
    remove(&building)?;
    remove(&old)?;
    std::fs::create_dir_all(&building).map_err(io)?;
    for (rel, text) in outputs {
        let target = building.join(rel);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(io)?;
        }
        std::fs::write(&target, text.as_bytes()).map_err(io)?;
    }
    if std::fs::symlink_metadata(destino).is_ok() {
        std::fs::rename(destino, &old).map_err(io)?;
    }
    if let Err(e) = std::fs::rename(&building, destino) {
        // Put the earlier copy back.
        let _ = std::fs::rename(&old, destino);
        return Err(io(e));
    }
    remove(&old)
}

/// One file's text with names and contacts replaced: the spans found, with
/// a name's key (none for a contact).
fn spans_in(texto: &str, contatos: &Contatos, nomes: &Nomes) -> Vec<(usize, usize, Option<String>)> {
    // Contacts first, so a name inside an e-mail or site address is part of it.
    let mut spans: Vec<(usize, usize, Option<String>)> =
        contatos.find(texto).into_iter().map(|(s, e)| (s, e, None)).collect();
    let mut names = Vec::new();
    let mut from = 0;
    for &(s, e, _) in &spans {
        nomes.find(texto, from, s, &mut names);
        from = e;
    }
    nomes.find(texto, from, texto.len(), &mut names);
    spans.extend(names.into_iter().map(|(s, e, k)| (s, e, Some(k))));
    spans.sort_by_key(|&(s, _, _)| s);
    spans
}

/// Reads the whole corpus and replaces it in memory: the result and each
/// file's new text, nothing written yet.
fn plan(corpus: &Path, nomes: &[NomeIndicado], anterior: &Tabela) -> Result<(Resultado, Vec<(PathBuf, String)>), String> {
    let mut builder = Builder::new(anterior)?;
    let mut indicated: HashMap<String, String> = HashMap::new();
    let mut indicated_spelling: HashMap<String, String> = HashMap::new();
    let mut patterns: Vec<Vec<Part>> = Vec::new();
    for troca in anterior {
        patterns.extend(parts_of_name(&troca.original));
    }
    let mut asked: HashSet<String> = HashSet::new();
    let mut without_words = 0;
    for nome in nomes {
        if !CLASSES.contains(&nome.classe.as_str()) {
            return Err("invalid-params".into());
        }
        match parts_of_name(&nome.texto) {
            Some(parts) => {
                let key = key_of(&parts);
                indicated.entry(key.clone()).or_insert_with(|| nome.classe.clone());
                indicated_spelling.entry(key.clone()).or_insert_with(|| nome.texto.trim().to_string());
                asked.insert(key);
                patterns.push(parts);
            }
            None => without_words += 1,
        }
    }
    let lookup = Nomes::new(patterns);
    let contatos = Contatos::new();

    let mut texts = Vec::new();
    let mut found: HashSet<String> = HashSet::new();
    for rel in files(corpus)? {
        let bytes = std::fs::read(corpus.join(&rel)).map_err(io)?;
        let texto = String::from_utf8(bytes).map_err(|_| "invalid-utf8".to_string())?;
        let spans = spans_in(&texto, &contatos, &lookup);
        for (s, e, key) in &spans {
            if let Some(key) = key {
                if indicated_spelling.get(key).is_some_and(|sp| sp == &texto[*s..*e]) {
                    builder.preferred.insert(key.clone(), texto[*s..*e].to_string());
                }
                found.insert(key.clone());
            }
        }
        texts.push((rel, texto, spans));
    }

    let mut counts: HashMap<String, usize> = HashMap::new();
    let mut outputs = Vec::new();
    for (rel, texto, spans) in texts {
        let mut out = String::with_capacity(texto.len());
        let mut last = 0;
        for (s, e, key) in spans {
            out.push_str(&texto[last..s]);
            let original = &texto[s..e];
            let (substituto, classe) = match key {
                None => (builder.contato(original), CONTATO.to_string()),
                Some(key) => builder.nome(original, &key, &indicated),
            };
            out.push_str(&substituto);
            *counts.entry(classe).or_insert(0) += 1;
            last = e;
        }
        out.push_str(&texto[last..]);
        outputs.push((rel, out));
    }
    let trocas = counts.values().sum();
    let por_classe = CLASSES.iter().map(|c| (c.to_string(), counts.get(*c).copied().unwrap_or(0))).collect();
    let nao_encontrados = asked.iter().filter(|k| !found.contains(*k)).count() + without_words;
    Ok((Resultado { tabela: builder.tabela, trocas, por_classe, nao_encontrados }, outputs))
}

/// Anonymises every file of `corpus` into `destino` (replaced whole), on
/// top of an earlier table. Errors are short codes, never a name or a file.
pub fn anonimizar_com(corpus: &Path, destino: &Path, nomes: &[NomeIndicado], anterior: &Tabela) -> Result<Resultado, String> {
    let (resultado, outputs) = plan(corpus, nomes, anterior)?;
    write_copy(destino, outputs)?;
    Ok(resultado)
}

/// Anonymises `corpus` into `destino` from scratch and returns the table.
pub fn anonimizar(corpus: &Path, destino: &Path, nomes: &[NomeIndicado]) -> Result<Tabela, String> {
    anonimizar_com(corpus, destino, nomes, &Vec::new()).map(|r| r.tabela)
}

/// Reads the table file; a missing file is an empty table.
pub fn ler_tabela(path: &Path) -> Result<Tabela, String> {
    match std::fs::read(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(_) => Err("io-error".into()),
        Ok(bytes) => serde_json::from_slice::<Arquivo>(&bytes).map(|a| a.trocas).map_err(|_| "invalid-table".into()),
    }
}

/// Writes the table file whole, through a temporary file beside it, so an
/// interruption never leaves half a table.
pub fn gravar_tabela(path: &Path, tabela: &Tabela) -> Result<(), String> {
    let arquivo = Arquivo { versao: 1, trocas: tabela.clone() };
    let mut bytes = serde_json::to_vec_pretty(&arquivo).map_err(io)?;
    bytes.push(b'\n');
    let temporary = beside(path, ".tmp");
    remove(&temporary)?;
    std::fs::write(&temporary, &bytes).map_err(io)?;
    std::fs::rename(&temporary, path).map_err(|e| {
        let _ = std::fs::remove_file(&temporary);
        io(e)
    })
}

/// The tool over files: reads the earlier table at `tabela`, replaces the
/// corpus in memory, saves the grown table, and only then swaps in the copy
/// at `destino`.
pub fn anonimizar_pasta(corpus: &Path, destino: &Path, tabela: &Path, nomes: &[NomeIndicado]) -> Result<Resultado, String> {
    let anterior = ler_tabela(tabela)?;
    let (resultado, outputs) = plan(corpus, nomes, &anterior)?;
    gravar_tabela(tabela, &resultado.tabela)?;
    write_copy(destino, outputs)?;
    Ok(resultado)
}

/// Puts the originals back: each substitute in `texto` becomes the exact
/// spelling it stood for. Text that is not a substitute of the table stays.
pub fn desfazer(texto: &str, tabela: &Tabela) -> String {
    let map: HashMap<&str, &str> = tabela.iter().map(|t| (t.substituto.as_str(), t.original.as_str())).collect();
    let mut out = String::with_capacity(texto.len());
    let mut rest = texto;
    while let Some(open) = rest.find('[') {
        out.push_str(&rest[..open]);
        let tail = &rest[open..];
        let found = tail
            .find(']')
            .filter(|&close| close < 64)
            .and_then(|close| map.get(&tail[..=close]).map(|orig| (close, *orig)));
        match found {
            Some((close, original)) => {
                out.push_str(original);
                rest = &tail[close + 1..];
            }
            None => {
                out.push('[');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}
