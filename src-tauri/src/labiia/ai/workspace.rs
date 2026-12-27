//! The working folder of one AI analysis: `<data>/ia-analises/<id>/`.
//!
//! Everything in the folder is reachable from the model or the window only
//! through `resolve`, the single gate for paths. It refuses anything that is
//! not a plain relative path, anything that would land on a part of the
//! folder the program owns, and anything whose real location (after links and
//! junctions) is outside the analysis folder. Errors are short codes, never
//! file names or content.
//!
//! Layout:
//! - `labiia-manifesto.json`, `estado.json`, `subagentes.jsonl`,
//!   `chamadas.jsonl`, `anonimizacao.json`: written only by the program;
//! - `corpus/`, `skill/`, `contexto/` (the researcher's context attachment),
//!   `programa/` (the program's own working files, such as a content
//!   analysis's units and codebook): read-only for the model; `corpus-anonimizado/` is written only by the
//!   anonymising tool;
//! - everything else belongs to the model.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::Write as _;
use std::path::{Component, Path, PathBuf};

/// Largest slice `read_file` returns, in characters.
pub const AI_READ_CHUNK: usize = 60_000;
/// Largest file the model may write, in bytes.
pub const MAX_FILE_BYTES: usize = 5 * 1024 * 1024;
/// Largest total `read_all` returns, in bytes.
pub const MAX_READ_ALL_BYTES: u64 = 20 * 1024 * 1024;
/// Most files the model may keep in one analysis.
pub const MAX_FILES: usize = 2000;

const MANIFEST: &str = "labiia-manifesto.json";
const STATE: &str = "estado.json";
const SUBAGENTS: &str = "subagentes.jsonl";
/// One line per model call, with numbers only (duration, tokens, tool
/// names), so the time of an analysis can be measured afterwards.
const CALLS: &str = "chamadas.jsonl";
/// Root files and folders the model never writes (compared in lower case).
const PROTECTED_FILES: [&str; 5] = [MANIFEST, STATE, SUBAGENTS, CALLS, "anonimizacao.json"];
/// The temporary names `save_state` and the anonymising tool use; the model
/// cannot reach them either. Each state save writes its own
/// `estado.json.<n>.tmp`, so two writers never share a temporary file;
/// every name that starts with `estado.json.` is covered.
const STATE_TEMP: &str = "estado.json.tmp";
const STATE_TEMP_PREFIX: &str = "estado.json.";
static STATE_TEMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
const TABLE_TEMP: &str = "anonimizacao.json.tmp";
/// The folders the anonymising tool builds its copy in and swaps it through.
const COPY_TEMPS: [&str; 2] = ["corpus-anonimizado.tmp", "corpus-anonimizado.old"];
const PROTECTED_DIRS: [&str; 5] = ["corpus", "corpus-anonimizado", "skill", "contexto", "programa"];
/// Root files the model never reads (compared in lower case).
/// The call log is the program's measurement, of no use to the analysis.
const HIDDEN_FROM_MODEL: [&str; 5] = [STATE, STATE_TEMP, CALLS, "anonimizacao.json", TABLE_TEMP];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnalysisKind {
    /// Thematic analysis.
    Atr,
    /// Content analysis.
    Ac,
    /// Grounded theory.
    Tf,
    /// Discourse analysis.
    Ad,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Access {
    /// The program and the window: every file of the folder.
    Read,
    /// The model (its read route and the scripts): never the run state or
    /// the anonymisation table, which maps substitutes back to real names,
    /// and, when the analysis anonymises its corpus, never the original
    /// `corpus/` either: the model works on `corpus-anonimizado/`.
    ModelRead,
    /// The program's own steps that run in the helper (reading the corpus
    /// to anonymise it, its own outputs): like `ModelRead`, but the original
    /// corpus stays readable.
    HelperRead,
    Write,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FileEntry {
    pub path: String,
    pub size: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadChunk {
    pub text: String,
    pub total_chars: usize,
    pub next_offset: Option<usize>,
}

fn io_err<E>(_: E) -> String {
    "io-error".to_string()
}

pub(crate) fn root_of(data_dir: &Path) -> PathBuf {
    data_dir.join("ia-analises")
}

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(crate) fn dir_in(data_dir: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("invalid-id".into());
    }
    Ok(root_of(data_dir).join(id))
}

/// Checks the text of a relative path and returns its parts, in NFC. The
/// rule is the one the project file uses for the files it saves and
/// extracts (magnolia-core `labiia_ai::path_parts`), so every file the model
/// can write also travels with the project, on Windows and on macOS.
fn parts_of(rel: &str) -> Result<Vec<String>, String> {
    magnolia_core::qdpx::labiia_ai::path_parts(rel).ok_or_else(|| "invalid-path".to_string())
}

/// Whether a first path part names something the program owns. Case-insensitive
/// file systems also fold the long s and the Kelvin sign to s and k, so those
/// are folded here too; other non-ASCII letters stay valid.
pub(crate) fn folded(first: &str) -> String {
    first
        .to_lowercase()
        .chars()
        .map(|c| match c {
            '\u{17f}' => 's',
            '\u{212a}' => 'k',
            other => other,
        })
        .collect()
}

/// Whether a first path part names a file the model may not read, with the
/// same folding as `is_protected`.
fn is_hidden_from_model(first: &str) -> bool {
    let lower = folded(first);
    HIDDEN_FROM_MODEL.contains(&lower.as_str()) || lower.starts_with(STATE_TEMP_PREFIX)
}

/// Whether the analysis at `dir` anonymises its corpus (its manifest says
/// so). A manifest that exists but cannot be read or parsed (for example,
/// held by an antivirus scan) counts as yes: the original corpus is then
/// refused to the model rather than shown. No manifest at all means the
/// analysis was not set up to anonymise.
fn anonymizes(dir: &Path) -> bool {
    match std::fs::read(dir.join(MANIFEST)) {
        Err(e) => e.kind() != std::io::ErrorKind::NotFound,
        Ok(bytes) => serde_json::from_slice::<Value>(&bytes)
            .map(|m| m.get("anonymize") == Some(&Value::Bool(true)))
            .unwrap_or(true),
    }
}

/// Whether the model may not read this first path part of the analysis at
/// `dir`: the hidden program files, and the original corpus of an analysis
/// that anonymises it.
fn refused_to_model(dir: &Path, first: &str) -> bool {
    is_hidden_from_model(first) || (folded(first) == "corpus" && anonymizes(dir))
}

fn is_protected(first: &str) -> bool {
    let lower = folded(first);
    PROTECTED_DIRS.contains(&lower.as_str())
        || PROTECTED_FILES.contains(&lower.as_str())
        || lower.starts_with(STATE_TEMP_PREFIX)
        || lower == TABLE_TEMP
        || COPY_TEMPS.contains(&lower.as_str())
}

/// Real location of `target`, which may not exist yet: the deepest existing
/// ancestor is canonicalised (so a link or junction is followed) and the
/// missing tail, which is made of validated plain names, is appended.
pub(crate) fn real_location(target: &Path) -> Result<PathBuf, String> {
    let mut existing = target.to_path_buf();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    // A dangling link counts as existing: it must fail to canonicalise.
    while std::fs::symlink_metadata(&existing).is_err() {
        let name = existing.file_name().ok_or("outside")?.to_os_string();
        tail.push(name);
        if !existing.pop() {
            return Err("outside".into());
        }
    }
    let mut real = std::fs::canonicalize(&existing).map_err(|_| "outside".to_string())?;
    for name in tail.iter().rev() {
        real.push(name);
    }
    Ok(real)
}

pub(crate) fn resolve_in(data_dir: &Path, id: &str, rel: &str, access: Access) -> Result<PathBuf, String> {
    let dir = dir_in(data_dir, id)?;
    let parts = parts_of(rel)?;
    if access == Access::Write && is_protected(&parts[0]) {
        return Err("read-only".into());
    }
    let hidden = |first: &str| match access {
        Access::ModelRead => refused_to_model(&dir, first),
        Access::HelperRead => is_hidden_from_model(first),
        Access::Read | Access::Write => false,
    };
    if hidden(&parts[0]) {
        return Err("not-allowed".into());
    }
    let dir_real = std::fs::canonicalize(&dir).map_err(|_| "not-found".to_string())?;
    let mut target = dir.clone();
    for part in &parts {
        target.push(part);
    }
    let real = real_location(&target)?;
    // The real parent must stay inside the analysis folder; the real target
    // must too when it exists (a link to a file elsewhere).
    let inside = real.strip_prefix(&dir_real).map_err(|_| "outside".to_string())?;
    if let Some(parent) = real.parent() {
        if !parent.starts_with(&dir_real) {
            return Err("outside".into());
        }
    }
    if matches!(access, Access::ModelRead | Access::HelperRead) {
        // The same check on the real location catches short names and links.
        let first = inside.components().find_map(|c| match c {
            Component::Normal(n) => Some(n.to_string_lossy().into_owned()),
            _ => None,
        });
        if first.as_deref().is_some_and(hidden) {
            return Err("not-allowed".into());
        }
    }
    if access == Access::Write {
        // The same check on the real location catches short names and links
        // that lead to a protected part.
        let comps: Vec<String> = inside
            .components()
            .filter_map(|c| match c {
                Component::Normal(n) => Some(n.to_string_lossy().into_owned()),
                _ => None,
            })
            .collect();
        match comps.first() {
            None => return Err("read-only".into()),
            Some(first) if is_protected(first) => {
                return Err("read-only".into())
            }
            _ => {}
        }
    }
    Ok(target)
}

fn walk(base: &Path, folder: &Path, out: &mut Vec<FileEntry>) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        // Links and junctions are never followed.
        if kind.is_symlink() {
            continue;
        }
        let path = entry.path();
        if kind.is_dir() {
            walk(base, &path, out);
        } else if kind.is_file() {
            let Ok(meta) = entry.metadata() else { continue };
            if let Ok(rel) = path.strip_prefix(base) {
                let text = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect::<Vec<_>>()
                    .join("/");
                out.push(FileEntry { path: text, size: meta.len() });
            }
        }
    }
}

pub(crate) fn list_files_in(data_dir: &Path, id: &str) -> Result<Vec<FileEntry>, String> {
    let dir = dir_in(data_dir, id)?;
    if !dir.is_dir() {
        return Err("not-found".into());
    }
    let mut out = Vec::new();
    walk(&dir, &dir, &mut out);
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

fn read_text(path: &Path, limit: u64) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|_| "not-found".to_string())?;
    if !meta.is_file() {
        return Err("not-found".into());
    }
    if meta.len() > limit {
        return Err("too-large".into());
    }
    let bytes = std::fs::read(path).map_err(io_err)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn read_file_in(data_dir: &Path, id: &str, rel: &str, offset: usize) -> Result<ReadChunk, String> {
    read_chunk_at(data_dir, id, rel, offset, Access::Read)
}

fn read_chunk_at(data_dir: &Path, id: &str, rel: &str, offset: usize, access: Access) -> Result<ReadChunk, String> {
    let path = resolve_in(data_dir, id, rel, access)?;
    let text = read_text(&path, MAX_READ_ALL_BYTES)?;
    let total_chars = text.chars().count();
    if offset >= total_chars {
        return Ok(ReadChunk { text: String::new(), total_chars, next_offset: None });
    }
    let chunk: String = text.chars().skip(offset).take(AI_READ_CHUNK).collect();
    let end = offset + chunk.chars().count();
    Ok(ReadChunk {
        text: chunk,
        total_chars,
        next_offset: (end < total_chars).then_some(end),
    })
}

fn read_all_in(data_dir: &Path, id: &str, rel: &str) -> Result<String, String> {
    read_all_at(data_dir, id, rel, Access::Read)
}

fn read_all_at(data_dir: &Path, id: &str, rel: &str, access: Access) -> Result<String, String> {
    let path = resolve_in(data_dir, id, rel, access)?;
    read_text(&path, MAX_READ_ALL_BYTES)
}

/// Files the model keeps: everything except what the program owns.
fn count_model_files(dir: &Path) -> usize {
    let mut all = Vec::new();
    walk(dir, dir, &mut all);
    all.iter()
        .filter(|f| {
            let first = f.path.split('/').next().unwrap_or("");
            !is_protected(first)
        })
        .count()
}

pub(crate) fn write_file_in(data_dir: &Path, id: &str, rel: &str, text: &str) -> Result<(), String> {
    if text.len() > MAX_FILE_BYTES {
        return Err("too-large".into());
    }
    let target = resolve_in(data_dir, id, rel, Access::Write)?;
    let dir = dir_in(data_dir, id)?;
    if !target.exists() && count_model_files(&dir) >= MAX_FILES {
        return Err("too-many-files".into());
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(io_err)?;
    }
    // The folders now exist: check again that the real parent is inside.
    resolve_in(data_dir, id, rel, Access::Write)?;
    std::fs::write(&target, text.as_bytes()).map_err(io_err)
}

/// The read-only parts of the folder that only the program fills: the
/// corpus copy, the skill, the researcher's context attachment (kept
/// outside `corpus/` so the skill never takes it for data) and the
/// program's own working files. The model reads them and never writes them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ProgramArea {
    Corpus,
    Skill,
    Context,
    Program,
}

impl ProgramArea {
    fn folder(self) -> &'static str {
        match self {
            ProgramArea::Corpus => "corpus",
            ProgramArea::Skill => "skill",
            ProgramArea::Context => "contexto",
            ProgramArea::Program => "programa",
        }
    }
}

/// Writes a file of `corpus/`, `skill/`, `contexto/` or `programa/` of the analysis folder `dir`
/// (one being built under its temporary name), which the model's gate
/// refuses. The name follows the same rule as every other file of the
/// folder, and the real location must stay inside that part of the folder.
pub(crate) fn write_program_file_at(dir: &Path, area: ProgramArea, rel: &str, bytes: &[u8]) -> Result<(), String> {
    // Larger than what the model could read back whole.
    if bytes.len() as u64 > MAX_READ_ALL_BYTES {
        return Err("too-large".into());
    }
    let parts = parts_of(rel)?;
    let base = dir.join(area.folder());
    let base_real = std::fs::canonicalize(&base).map_err(|_| "not-found".to_string())?;
    let mut target = base.clone();
    for part in &parts {
        target.push(part);
    }
    let inside = |target: &Path| -> Result<(), String> {
        let real = real_location(target)?;
        let parent_inside = real.parent().is_some_and(|p| p.starts_with(&base_real));
        if real == base_real || !real.starts_with(&base_real) || !parent_inside {
            return Err("outside".into());
        }
        Ok(())
    };
    inside(&target)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(io_err)?;
    }
    // The folders now exist: check again.
    inside(&target)?;
    std::fs::write(&target, bytes).map_err(io_err)
}

/// The records the program keeps up to date in `programa/` while an analysis
/// runs: which corpus blocks each conversation closed, how many verified
/// quotations fall in each block, the trail that shows the rival and the
/// main analyst did not see each other's map early, and the figures the
/// dossier cites. The model reads them and cannot write them, so they stay a
/// record of what happened rather than of what the model says happened.
const PROGRAM_RECORDS: [&str; 4] = [
    "blocos-estado.jsonl",
    "cobertura.md",
    "trilha-independencia.md",
    "dados-do-dossie.md",
];

/// Writes one of the [`PROGRAM_RECORDS`] of analysis `id`, given as
/// `programa/<name>`; any other path is refused.
pub(crate) fn write_program_record_in(data_dir: &Path, id: &str, path: &str, text: &str) -> Result<(), String> {
    let name = path.strip_prefix("programa/").ok_or("not-a-program-record")?;
    if !PROGRAM_RECORDS.contains(&name) {
        return Err("not-a-program-record".into());
    }
    let dir = dir_in(data_dir, id)?;
    if !dir.is_dir() {
        return Err("not-found".into());
    }
    write_program_file_at(&dir, ProgramArea::Program, name, text.as_bytes())
}

pub(crate) fn create_in(
    data_dir: &Path,
    id: &str,
    kind: AnalysisKind,
    manifest: &Value,
) -> Result<PathBuf, String> {
    let dir = dir_in(data_dir, id)?;
    build_at(&dir, id, kind, manifest)?;
    Ok(dir)
}

/// Where a new analysis is built before it gets its own name: a name no
/// analysis id can have (it starts with a dot), so a half-built folder is
/// never listed or saved as an analysis.
pub(crate) fn staging_dir_in(data_dir: &Path, id: &str) -> Result<PathBuf, String> {
    dir_in(data_dir, id)?;
    Ok(root_of(data_dir).join(format!(".preparando-{id}")))
}

/// Builds the folder of analysis `id` at `dir`, which must not exist yet.
pub(crate) fn build_at(dir: &Path, id: &str, kind: AnalysisKind, manifest: &Value) -> Result<(), String> {
    let dir = dir.to_path_buf();
    let Value::Object(fields) = manifest else {
        return Err("invalid-manifest".into());
    };
    // The project an analysis belongs to decides whether its folder is saved
    // with a project and whether a restored copy is already here.
    if !fields.get("projectId").and_then(Value::as_str).is_some_and(|p| !p.is_empty()) {
        return Err("invalid-manifest".into());
    }
    if dir.exists() {
        return Err("already-exists".into());
    }
    std::fs::create_dir_all(&dir).map_err(io_err)?;
    // A failure part-way removes the half-built folder, so a retry with the
    // same id is not stuck on `already-exists`.
    let build = || -> Result<(), String> {
        // The protected entries exist from the start, so the real-location
        // check always applies to them, even on file systems that fold
        // look-alike letters.
        for folder in PROTECTED_DIRS {
            std::fs::create_dir_all(dir.join(folder)).map_err(io_err)?;
        }
        std::fs::write(dir.join(SUBAGENTS), b"").map_err(io_err)?;
        let mut manifest = fields.clone();
        manifest.insert("id".into(), Value::String(id.to_string()));
        manifest.insert("kind".into(), serde_json::to_value(kind).map_err(io_err)?);
        let bytes = serde_json::to_vec_pretty(&Value::Object(manifest)).map_err(io_err)?;
        std::fs::write(dir.join(MANIFEST), bytes).map_err(io_err)
    };
    if let Err(error) = build() {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(error);
    }
    Ok(())
}

pub(crate) fn save_state_in(data_dir: &Path, id: &str, state: &Value) -> Result<(), String> {
    let dir = dir_in(data_dir, id)?;
    if !dir.is_dir() {
        return Err("not-found".into());
    }
    let bytes = serde_json::to_vec(state).map_err(io_err)?;
    let seq = STATE_TEMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let temporary = dir.join(format!("{STATE_TEMP_PREFIX}{}-{seq}.tmp", std::process::id()));
    let write = || -> Result<(), String> {
        let mut file = std::fs::File::create(&temporary).map_err(io_err)?;
        file.write_all(&bytes).map_err(io_err)?;
        file.sync_all().map_err(io_err)?;
        drop(file);
        std::fs::rename(&temporary, dir.join(STATE)).map_err(io_err)
    };
    // Whatever failed, no temporary file is left behind.
    write().inspect_err(|_| {
        let _ = std::fs::remove_file(&temporary);
    })
}

/// The process that wrote a temporary state file, from its name
/// `estado.json.<pid>-<seq>.tmp`; `None` for any other name.
pub(crate) fn state_temp_pid(name: &str) -> Option<u32> {
    let rest = name.strip_prefix(STATE_TEMP_PREFIX)?.strip_suffix(".tmp")?;
    rest.split_once('-')?.0.parse().ok()
}

/// Whether `name` is a temporary state file, of any process or of the
/// earlier single-name form.
pub(crate) fn is_state_temp(name: &str) -> bool {
    name == STATE_TEMP || state_temp_pid(name).is_some()
}

pub(crate) fn load_state_in(data_dir: &Path, id: &str) -> Option<Value> {
    let dir = dir_in(data_dir, id).ok()?;
    serde_json::from_slice(&std::fs::read(dir.join(STATE)).ok()?).ok()
}

fn append_subagent_in(data_dir: &Path, id: &str, line: &Value) -> Result<(), String> {
    append_line_in(data_dir, id, SUBAGENTS, line)
}

/// Adds one JSON line to a file the program owns at the root of the folder.
fn append_line_in(data_dir: &Path, id: &str, file: &str, line: &Value) -> Result<(), String> {
    let dir = dir_in(data_dir, id)?;
    if !dir.is_dir() {
        return Err("not-found".into());
    }
    let mut text = serde_json::to_string(line).map_err(io_err)?;
    text.push('\n');
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(file))
        .map_err(io_err)?;
    file.write_all(text.as_bytes()).map_err(io_err)
}

pub(crate) fn delete_in(data_dir: &Path, id: &str) -> Result<(), String> {
    let dir = dir_in(data_dir, id)?;
    if !dir.exists() {
        return Ok(());
    }
    std::fs::remove_dir_all(&dir).map_err(io_err)
}

/// Deletes an analysis for the window, refused with `running` while its run
/// is live: the helper would keep writing into a folder that is going away.
/// `asked` says whether this session asked a helper to run anything; a
/// `running` state left by an earlier session is not a live run.
pub(crate) fn delete_unless_running_in(data_dir: &Path, id: &str, asked: bool) -> Result<(), String> {
    let live = asked
        && load_state_in(data_dir, id).is_some_and(|s| s.get("status").and_then(Value::as_str) == Some("running"));
    if live {
        return Err("running".to_string());
    }
    delete_in(data_dir, id)
}

// The program's own data folder is the root in the public functions below;
// the `_in` functions above take it as an argument so tests use a temporary one.

fn data_dir() -> &'static Path {
    crate::storage::user_data_dir()
}

#[allow(dead_code)] // the analysis runner and the window use these
pub fn create(id: &str, kind: AnalysisKind, manifest: &Value) -> Result<PathBuf, String> {
    create_in(data_dir(), id, kind, manifest)
}

#[allow(dead_code)] // the analysis runner and the window use these
pub fn dir(id: &str) -> Result<PathBuf, String> {
    dir_in(data_dir(), id)
}

/// The only way in for a path that comes from the model or the window.
#[allow(dead_code)] // the analysis runner and the window use these
pub fn resolve(id: &str, rel: &str, access: Access) -> Result<PathBuf, String> {
    resolve_in(data_dir(), id, rel, access)
}

#[allow(dead_code)] // the analysis runner and the window use these
pub fn list_files(id: &str) -> Vec<FileEntry> {
    list_files_in(data_dir(), id).unwrap_or_default()
}

#[allow(dead_code)] // the analysis runner and the window use these
pub fn read_file(id: &str, path: &str, offset: usize) -> Result<ReadChunk, String> {
    read_file_in(data_dir(), id, path, offset)
}

#[allow(dead_code)] // the analysis runner and the window use these
pub fn write_file(id: &str, path: &str, text: &str) -> Result<(), String> {
    write_file_in(data_dir(), id, path, text)
}

#[allow(dead_code)] // the analysis runner and the window use these
pub fn save_state(id: &str, state: &Value) -> Result<(), String> {
    save_state_in(data_dir(), id, state)
}

#[allow(dead_code)] // the analysis runner and the window use these
pub fn load_state(id: &str) -> Option<Value> {
    load_state_in(data_dir(), id)
}

/// Routes for the helper, over a given data folder.
pub mod routes {
    use super::*;
    use serde_json::json;

    fn text<'a>(params: &'a Value, key: &str) -> Result<&'a str, String> {
        params
            .get(key)
            .and_then(Value::as_str)
            .ok_or_else(|| "invalid-params".to_string())
    }

    pub fn call(data_dir: &Path, method: &str, params: &Value) -> Result<Value, String> {
        let id = text(params, "id")?;
        match method {
            "ai.workspace.list" => {
                Ok(serde_json::to_value(list_files_in(data_dir, id)?).map_err(io_err)?)
            }
            "ai.workspace.read" => {
                let offset = params.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize;
                let chunk = read_chunk_at(data_dir, id, text(params, "path")?, offset, Access::ModelRead)?;
                Ok(serde_json::to_value(chunk).map_err(io_err)?)
            }
            "ai.workspace.write" => {
                write_file_in(data_dir, id, text(params, "path")?, text(params, "text")?)?;
                Ok(json!({}))
            }
            // The program's own reads from the helper; the model's tool
            // reads through `ai.workspace.read`.
            "ai.workspace.readAll" => {
                Ok(json!({ "text": read_all_at(data_dir, id, text(params, "path")?, Access::HelperRead)? }))
            }
            "ai.state.save" => {
                let state = params.get("state").ok_or("invalid-params")?;
                save_state_in(data_dir, id, state)?;
                Ok(json!({}))
            }
            "ai.state.load" => Ok(json!({ "state": load_state_in(data_dir, id) })),
            "ai.subagents.append" => {
                let line = params.get("line").ok_or("invalid-params")?;
                append_subagent_in(data_dir, id, line)?;
                Ok(json!({}))
            }
            "ai.calls.append" => {
                let line = params.get("line").ok_or("invalid-params")?;
                append_line_in(data_dir, id, CALLS, line)?;
                Ok(json!({}))
            }
            "ai.program.write" => {
                write_program_record_in(data_dir, id, text(params, "path")?, text(params, "text")?)?;
                Ok(json!({}))
            }
            _ => Err(format!("unknown-method: {method}")),
        }
    }
}

// labiia_quali: commands for the window (file list, reading, deleting).
#[tauri::command]
pub fn ai_analysis_files(id: String) -> Result<Vec<FileEntry>, String> {
    list_files_in(data_dir(), &id)
}

#[tauri::command]
pub fn ai_analysis_read(id: String, path: String, offset: usize) -> Result<ReadChunk, String> {
    read_file_in(data_dir(), &id, &path, offset)
}

/// The whole file, up to 20 MB: for tables and for bringing results back.
#[tauri::command]
pub fn ai_analysis_read_all(id: String, path: String) -> Result<String, String> {
    read_all_in(data_dir(), &id, &path)
}

#[tauri::command]
pub fn ai_analysis_delete(id: String) -> Result<(), String> {
    delete_unless_running_in(data_dir(), &id, super::runs::run_asked())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn new_analysis() -> (tempfile::TempDir, String) {
        let root = tempfile::tempdir().unwrap();
        let id = "a1".to_string();
        create_in(root.path(), &id, AnalysisKind::Atr, &json!({ "projectId": "p" })).unwrap();
        (root, id)
    }

    #[test]
    fn create_writes_the_manifest_with_id_and_kind_and_refuses_a_second_time() {
        let (root, id) = new_analysis();
        let manifest: Value = serde_json::from_slice(
            &std::fs::read(root.path().join("ia-analises/a1/labiia-manifesto.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(manifest["id"], "a1");
        assert_eq!(manifest["kind"], "atr");
        assert_eq!(manifest["projectId"], "p");
        let p = json!({ "projectId": "p" });
        assert!(create_in(root.path(), &id, AnalysisKind::Ac, &p).is_err());
        assert!(create_in(root.path(), "../x", AnalysisKind::Ac, &p).is_err());
        assert!(create_in(root.path(), &"a".repeat(65), AnalysisKind::Ac, &p).is_err());
        assert!(create_in(root.path(), "", AnalysisKind::Ac, &p).is_err());
        // Without the project's id the analysis is refused, and nothing is left behind.
        for manifest in [json!({}), json!({ "projectId": "" }), json!({ "projectId": 3 }), json!([])] {
            assert_eq!(create_in(root.path(), "b1", AnalysisKind::Ac, &manifest).unwrap_err(), "invalid-manifest");
        }
        assert!(!root.path().join("ia-analises/b1").exists());
    }

    #[test]
    fn write_refuses_paths_outside_and_readonly_folders() {
        let (root, id) = new_analysis();
        let bad = [
            "../x",
            "C:\\x",
            "C:/x",
            "/x",
            "a\\b",
            "skill/a.md",
            "SKILL/a.md",
            "Corpus/d1.txt",
            "corpus/d1.txt",
            "corpus-anonimizado/d1.txt",
            "estado.json",
            "ESTADO.JSON",
            "estado.json/x",
            "estado.json.tmp",
            "estado.json.tmp/x",
            "subagentes.jsonl/x",
            "anonimizacao.json/x",
            "labiia-manifesto.json/x",
            "corpu\u{17f}-anonimizado/x",
            "\u{17f}kill/x",
            "s\u{212a}ill/x",
            "COM\u{b9}",
            "lpt\u{b3}.txt",
            "CONIN$",
            "clock$.txt",
            "a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/q",
            "labiia-manifesto.json",
            "subagentes.jsonl",
            "anonimizacao.json",
            "NUL.md",
            "com1",
            "Lpt9.txt.bak",
            "a./b",
            "a /b",
            "a//b",
            "a/./b",
            "a/../b",
            "",
            "a/",
            "x\u{0}y",
            "x\ty",
            "a<b.md",
            "a>b.md",
            "a\"b.md",
            "a|b.md",
            "a?b.md",
            "a*b.md",
            "saida/n?o.md",
            &"n".repeat(121),
        ];
        for rel in bad {
            assert!(
                write_file_in(root.path(), &id, rel, "x").is_err(),
                "should refuse {rel:?}"
            );
            assert!(
                resolve_in(root.path(), &id, rel, Access::Write).is_err(),
                "resolve should refuse {rel:?}"
            );
        }
        assert!(write_file_in(root.path(), &id, "saida/a.md", "ok").is_ok());
        assert!(write_file_in(root.path(), &id, "nested/anonimizacao.json", "ok").is_ok());
        assert!(write_file_in(root.path(), &id, &"n".repeat(120), "ok").is_ok());
        assert!(write_file_in(root.path(), &id, "an\u{e1}lise/resumo.md", "ok").is_ok());
        assert!(write_file_in(root.path(), &id, "a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p", "ok").is_ok());
        let join = |n: usize| vec!["b".repeat(n); 4].join("/");
        assert_eq!(join(100).chars().count(), 403);
        assert!(write_file_in(root.path(), &id, &join(100), "x").is_err());
        assert_eq!(join(99).chars().count(), 399);
        assert!(write_file_in(root.path(), &id, &join(99), "x").is_ok());
        // Reading a read-only folder is allowed.
        std::fs::create_dir_all(root.path().join("ia-analises/a1/corpus")).unwrap();
        std::fs::write(root.path().join("ia-analises/a1/corpus/d1.txt"), "doc").unwrap();
        assert_eq!(read_all_in(root.path(), &id, "corpus/d1.txt").unwrap(), "doc");
        assert!(read_all_in(root.path(), &id, "../x").is_err());
        assert!(read_all_in(root.path(), "no-such", "a").is_err());
    }

    #[test]
    fn read_returns_chunks_with_total_and_next_offset() {
        let (root, id) = new_analysis();
        let text: String = "aé😀z".chars().cycle().take(150_000).collect();
        write_file_in(root.path(), &id, "saida/grande.txt", &text).unwrap();
        let mut joined = String::new();
        let mut offset = 0;
        let mut parts = 0;
        loop {
            let chunk = read_file_in(root.path(), &id, "saida/grande.txt", offset).unwrap();
            assert_eq!(chunk.total_chars, 150_000);
            assert!(chunk.text.chars().count() <= AI_READ_CHUNK);
            joined.push_str(&chunk.text);
            parts += 1;
            match chunk.next_offset {
                Some(next) => offset = next,
                None => break,
            }
        }
        assert_eq!(parts, 3);
        assert_eq!(joined, text);
        let past = read_file_in(root.path(), &id, "saida/grande.txt", 150_000).unwrap();
        assert!(past.text.is_empty() && past.next_offset.is_none());
    }

    #[test]
    fn the_model_never_reads_the_run_state_or_the_anonymisation_table() {
        let (root, id) = new_analysis();
        let dir = root.path().join("ia-analises/a1");
        for name in ["estado.json", "estado.json.tmp", "anonimizacao.json", "anonimizacao.json.tmp"] {
            std::fs::write(dir.join(name), "{\"segredo\": 1}").unwrap();
        }
        let call = |method: &str, path: &str| {
            routes::call(root.path(), method, &json!({ "id": id, "path": path }))
        };
        for path in [
            "estado.json",
            "estado.json.tmp",
            "anonimizacao.json",
            "anonimizacao.json.tmp",
            "ANONIMIZACAO.JSON",
            "Estado.Json",
        ] {
            assert_eq!(call("ai.workspace.read", path).unwrap_err(), "not-allowed", "{path}");
            assert_eq!(call("ai.workspace.readAll", path).unwrap_err(), "not-allowed", "{path}");
            assert_eq!(resolve_in(root.path(), &id, path, Access::ModelRead).unwrap_err(), "not-allowed");
        }
        // The program and the window still read them (bringing results back
        // undoes the substitutions with the table).
        assert!(read_all_in(root.path(), &id, "anonimizacao.json").is_ok());
        assert!(resolve_in(root.path(), &id, "estado.json", Access::Read).is_ok());
        // The program's own state routes keep working.
        routes::call(root.path(), "ai.state.save", &json!({ "id": id, "state": { "k": 2 } })).unwrap();
        assert_eq!(
            routes::call(root.path(), "ai.state.load", &json!({ "id": id })).unwrap(),
            json!({ "state": { "k": 2 } })
        );
        // Other program files stay readable for the model: the skill asks for the delegation table.
        assert!(call("ai.workspace.readAll", "subagentes.jsonl").is_ok());
    }

    #[test]
    fn an_anonymised_analysis_refuses_the_original_corpus_to_the_model_only() {
        let root = tempfile::tempdir().unwrap();
        create_in(root.path(), "a1", AnalysisKind::Atr, &json!({ "projectId": "p", "anonymize": true })).unwrap();
        create_in(root.path(), "a2", AnalysisKind::Atr, &json!({ "projectId": "p" })).unwrap();
        for id in ["a1", "a2"] {
            let dir = root.path().join("ia-analises").join(id);
            std::fs::write(dir.join("corpus/x.txt"), "Fala da Ana.").unwrap();
            std::fs::write(dir.join("corpus-anonimizado/x.txt"), "Fala da [PESSOA_1].").unwrap();
        }
        let call = |method: &str, id: &str, path: &str| routes::call(root.path(), method, &json!({ "id": id, "path": path }));
        for path in ["corpus/x.txt", "Corpus/x.txt", "CORPUS/x.txt"] {
            assert_eq!(call("ai.workspace.read", "a1", path).unwrap_err(), "not-allowed", "{path}");
        }
        assert_eq!(
            super::super::atr::verificar_citacoes_in(
                root.path(),
                &json!({ "id": "a1", "modo": "inventario", "dir": "corpus", "output": "m.jsonl" })
            )
            .unwrap_err(),
            "not-allowed em dir"
        );
        // The anonymised copy is the model's corpus.
        assert_eq!(call("ai.workspace.read", "a1", "corpus-anonimizado/x.txt").unwrap()["text"], "Fala da [PESSOA_1].");
        // The program's own steps still read the original, to anonymise it.
        assert_eq!(call("ai.workspace.readAll", "a1", "corpus/x.txt").unwrap()["text"], "Fala da Ana.");
        assert!(call("ai.workspace.readAll", "a1", "anonimizacao.json").is_err());
        // Without anonymisation the model reads the corpus as before.
        assert_eq!(call("ai.workspace.read", "a2", "corpus/x.txt").unwrap()["text"], "Fala da Ana.");
    }

    #[test]
    fn citation_scripts_cannot_read_the_anonymisation_table() {
        let (root, id) = new_analysis();
        std::fs::write(root.path().join("ia-analises/a1/anonimizacao.json"), "[]").unwrap();
        let refused = super::super::atr::verificar_citacoes_in(
            root.path(),
            &json!({ "id": id, "modo": "verificar", "input": "anonimizacao.json", "base": "corpus", "output": "v.jsonl" }),
        );
        assert_eq!(refused.unwrap_err(), "not-allowed em input");
    }

    fn make_link(link: &Path, target: &Path) -> bool {
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(target, link).is_ok()
        }
        #[cfg(windows)]
        {
            if std::os::windows::fs::symlink_dir(target, link).is_ok() {
                return true;
            }
            // A junction needs no privilege.
            // mklink wants backslashes only.
            let plain = |p: &Path| p.components().collect::<PathBuf>();
            std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(plain(link))
                .arg(plain(target))
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false)
        }
    }

    #[test]
    fn a_symlink_out_of_the_folder_is_refused() {
        let (root, id) = new_analysis();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.txt"), "secret").unwrap();
        let link = root.path().join("ia-analises/a1/saida-link");
        if !make_link(&link, outside.path()) {
            eprintln!("the system refused to create a link: symlink test skipped");
            return;
        }
        assert!(write_file_in(root.path(), &id, "saida-link/x.txt", "x").is_err());
        assert!(write_file_in(root.path(), &id, "saida-link/deep/x.txt", "x").is_err());
        assert!(read_all_in(root.path(), &id, "saida-link/secret.txt").is_err());
        assert!(read_file_in(root.path(), &id, "saida-link/secret.txt", 0).is_err());
        assert!(!outside.path().join("x.txt").exists());
        assert!(!outside.path().join("deep").exists());
        // The link is not listed, and its content is not walked.
        assert!(list_files_in(root.path(), &id)
            .unwrap()
            .iter()
            .all(|f| !f.path.contains("secret")));
    }

    #[test]
    fn state_is_replaced_atomically() {
        let (root, id) = new_analysis();
        assert_eq!(load_state_in(root.path(), &id), None);
        save_state_in(root.path(), &id, &json!({ "step": 1 })).unwrap();
        // A temporary file left behind by an interrupted save is not the state.
        std::fs::write(
            root.path().join("ia-analises/a1/estado.json.tmp"),
            "{\"step\": 2, broken",
        )
        .unwrap();
        assert_eq!(load_state_in(root.path(), &id), Some(json!({ "step": 1 })));
        save_state_in(root.path(), &id, &json!({ "step": 3 })).unwrap();
        assert_eq!(load_state_in(root.path(), &id), Some(json!({ "step": 3 })));
        // Each save has its own temporary file, and none is left behind.
        let temps: Vec<String> = std::fs::read_dir(root.path().join("ia-analises/a1"))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with("estado.json."))
            .collect();
        assert_eq!(temps, ["estado.json.tmp"]);
        // The model cannot write the state or any temporary name, nor read one.
        assert!(write_file_in(root.path(), &id, "estado.json", "{}").is_err());
        for temp in ["estado.json.7-1.tmp", "Estado.Json.x", "estado.json.tmp"] {
            assert_eq!(write_file_in(root.path(), &id, temp, "{}").unwrap_err(), "read-only", "{temp}");
            std::fs::write(root.path().join("ia-analises/a1").join(temp.to_lowercase()), "{}").unwrap();
            assert_eq!(read_chunk_at(root.path(), &id, temp, 0, Access::ModelRead).unwrap_err(), "not-allowed", "{temp}");
        }
    }

    #[test]
    fn file_count_and_size_limits_are_enforced() {
        let (root, id) = new_analysis();
        let exact = "a".repeat(MAX_FILE_BYTES);
        write_file_in(root.path(), &id, "saida/limite.txt", &exact).unwrap();
        let over = "a".repeat(MAX_FILE_BYTES + 1);
        assert_eq!(
            write_file_in(root.path(), &id, "saida/acima.txt", &over).unwrap_err(),
            "too-large"
        );
        for n in 1..MAX_FILES {
            write_file_in(root.path(), &id, &format!("saida/f{n}.txt"), "x").unwrap();
        }
        assert_eq!(list_files_in(root.path(), &id).unwrap().len(), MAX_FILES + 2); // + manifest and subagent log
        assert_eq!(
            write_file_in(root.path(), &id, "saida/extra.txt", "x").unwrap_err(),
            "too-many-files"
        );
        // Replacing an existing file is not a new file.
        write_file_in(root.path(), &id, "saida/f1.txt", "y").unwrap();
        // Program-owned corpus files do not use the model's allowance.
        std::fs::create_dir_all(root.path().join("ia-analises/a1/corpus")).unwrap();
        std::fs::write(root.path().join("ia-analises/a1/corpus/d1.txt"), "doc").unwrap();
        assert_eq!(
            write_file_in(root.path(), &id, "saida/extra.txt", "x").unwrap_err(),
            "too-many-files"
        );
    }

    #[test]
    fn subagent_lines_are_appended_one_per_call() {
        let (root, id) = new_analysis();
        append_subagent_in(root.path(), &id, &json!({ "n": 1, "note": "a\nb" })).unwrap();
        append_subagent_in(root.path(), &id, &json!({ "n": 2 })).unwrap();
        let text =
            std::fs::read_to_string(root.path().join("ia-analises/a1/subagentes.jsonl")).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(serde_json::from_str::<Value>(lines[0]).unwrap()["note"], "a\nb");
        assert_eq!(serde_json::from_str::<Value>(lines[1]).unwrap()["n"], 2);
    }

    // The researcher's context attachment and the program's own files are
    // read by the model, never rewritten by it, whatever the letter case.
    #[test]
    fn context_and_program_folders_are_read_only_for_the_model() {
        let (root, id) = new_analysis();
        assert!(root.path().join("ia-analises/a1/contexto").is_dir());
        let dir = dir_in(root.path(), &id).unwrap();
        write_program_file_at(&dir, ProgramArea::Context, "roteiro.txt", b"P1").unwrap();
        write_program_file_at(&dir, ProgramArea::Program, "unidades.jsonl", b"{}").unwrap();
        for path in [
            "contexto/x.txt",
            "CONTEXTO/x.txt",
            "contexto/roteiro.txt",
            "programa/x.txt",
            "PROGRAMA/x.txt",
            "programa/unidades.jsonl",
        ] {
            assert_eq!(write_file_in(root.path(), &id, path, "x").unwrap_err(), "read-only", "{path}");
        }
        assert!(resolve_in(root.path(), &id, "contexto/roteiro.txt", Access::ModelRead).is_ok());
        assert!(resolve_in(root.path(), &id, "programa/unidades.jsonl", Access::ModelRead).is_ok());
        assert_eq!(
            std::fs::read_to_string(root.path().join("ia-analises/a1/contexto/roteiro.txt")).unwrap(),
            "P1"
        );
    }

    #[test]
    fn list_and_delete_work_on_the_analysis_folder_only() {
        let (root, id) = new_analysis();
        write_file_in(root.path(), &id, "saida/b.md", "bb").unwrap();
        write_file_in(root.path(), &id, "a.txt", "a").unwrap();
        let files = list_files_in(root.path(), &id).unwrap();
        let names: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(names, ["a.txt", "labiia-manifesto.json", "saida/b.md", "subagentes.jsonl"]);
        assert_eq!(files[2].size, 2);
        for folder in PROTECTED_DIRS {
            assert!(root.path().join("ia-analises/a1").join(folder).is_dir());
        }
        assert!(delete_in(root.path(), "../a1").is_err());
        delete_in(root.path(), &id).unwrap();
        assert!(!root.path().join("ia-analises/a1").exists());
        assert!(root.path().join("ia-analises").exists());
    }

    #[test]
    fn an_analysis_whose_run_is_live_is_not_deleted() {
        let (root, id) = new_analysis();
        save_state_in(root.path(), &id, &json!({ "status": "running" })).unwrap();
        assert_eq!(delete_unless_running_in(root.path(), &id, true).unwrap_err(), "running");
        assert!(root.path().join("ia-analises/a1").exists());
        // Left running by an earlier session, with no run asked in this one: not live.
        delete_unless_running_in(root.path(), &id, false).unwrap();
        assert!(!root.path().join("ia-analises/a1").exists());
        // A paused run is deleted.
        create_in(root.path(), &id, AnalysisKind::Atr, &json!({ "projectId": "p" })).unwrap();
        save_state_in(root.path(), &id, &json!({ "status": "paused" })).unwrap();
        delete_unless_running_in(root.path(), &id, true).unwrap();
        assert!(!root.path().join("ia-analises/a1").exists());
    }

    #[test]
    fn routes_answer_with_short_codes() {
        let (root, id) = new_analysis();
        let call = |m: &str, p: Value| routes::call(root.path(), m, &p);
        call("ai.workspace.write", json!({ "id": id, "path": "saida/a.md", "text": "olá" })).unwrap();
        assert_eq!(
            call("ai.workspace.read", json!({ "id": id, "path": "saida/a.md" })).unwrap(),
            json!({ "text": "olá", "totalChars": 3, "nextOffset": null })
        );
        assert_eq!(
            call("ai.workspace.readAll", json!({ "id": id, "path": "saida/a.md" })).unwrap(),
            json!({ "text": "olá" })
        );
        assert_eq!(
            call("ai.workspace.write", json!({ "id": id, "path": "../a.md", "text": "x" }))
                .unwrap_err(),
            "invalid-path"
        );
        assert_eq!(
            call("ai.workspace.write", json!({ "id": id, "path": "skill/a.md", "text": "x" }))
                .unwrap_err(),
            "read-only"
        );
        assert_eq!(call("ai.workspace.list", json!({ "id": id })).unwrap().as_array().unwrap().len(), 3);
        call("ai.state.save", json!({ "id": id, "state": { "k": 1 } })).unwrap();
        assert_eq!(call("ai.state.load", json!({ "id": id })).unwrap(), json!({ "state": { "k": 1 } }));
        call("ai.subagents.append", json!({ "id": id, "line": { "n": 1 } })).unwrap();
        assert_eq!(call("ai.workspace.list", json!({})).unwrap_err(), "invalid-params");
        assert_eq!(call("ai.workspace.nope", json!({ "id": id })).unwrap_err(), "unknown-method: ai.workspace.nope");
    }

    #[test]
    fn the_call_log_is_written_by_the_program_and_never_read_or_written_by_the_model() {
        let (root, id) = new_analysis();
        let call = |m: &str, p: Value| routes::call(root.path(), m, &p);
        call("ai.calls.append", json!({ "id": id, "line": { "duracao_ms": 5 } })).unwrap();
        call("ai.calls.append", json!({ "id": id, "line": { "duracao_ms": 7 } })).unwrap();
        let log = std::fs::read_to_string(root.path().join("ia-analises/a1/chamadas.jsonl")).unwrap();
        assert_eq!(log, "{\"duracao_ms\":5}\n{\"duracao_ms\":7}\n");
        for path in ["chamadas.jsonl", "Chamadas.JSONL"] {
            assert_eq!(call("ai.workspace.read", json!({ "id": id, "path": path })).unwrap_err(), "not-allowed");
            assert_eq!(
                call("ai.workspace.write", json!({ "id": id, "path": path, "text": "x" })).unwrap_err(),
                "read-only"
            );
        }
        // The window still reads it, to show the measurement.
        assert!(resolve_in(root.path(), &id, "chamadas.jsonl", Access::Read).is_ok());
    }

    #[test]
    fn the_program_writes_only_its_listed_records_in_programa_and_the_model_still_cannot() {
        let (root, id) = new_analysis();
        let call = |m: &str, p: Value| routes::call(root.path(), m, &p);
        let write = |path: &str| call("ai.program.write", json!({ "id": id, "path": path, "text": "B01 F1 lido\n" }));
        write("programa/blocos-estado.jsonl").unwrap();
        write("programa/trilha-independencia.md").unwrap();
        // Rewriting replaces the record.
        write("programa/blocos-estado.jsonl").unwrap();
        let saved = std::fs::read_to_string(root.path().join("ia-analises/a1/programa/blocos-estado.jsonl")).unwrap();
        assert_eq!(saved, "B01 F1 lido\n");
        // The model reads the record and cannot write it.
        assert_eq!(
            call("ai.workspace.read", json!({ "id": id, "path": "programa/blocos-estado.jsonl" })).unwrap()["text"],
            "B01 F1 lido\n"
        );
        assert_eq!(
            call("ai.workspace.write", json!({ "id": id, "path": "programa/blocos-estado.jsonl", "text": "x" }))
                .unwrap_err(),
            "read-only"
        );
        // Names off the list, other folders and escapes are refused.
        for path in [
            "programa/blocos.jsonl",
            "programa/outro.md",
            "programa/sub/cobertura.md",
            "saida/cobertura.md",
            "cobertura.md",
            "programa/../saida/cobertura.md",
        ] {
            assert_eq!(write(path).unwrap_err(), "not-a-program-record", "{path}");
        }
        assert!(!root.path().join("ia-analises/a1/saida/cobertura.md").exists());
        assert_eq!(
            call("ai.program.write", json!({ "id": "nada", "path": "programa/cobertura.md", "text": "x" })).unwrap_err(),
            "not-found"
        );
    }
}
