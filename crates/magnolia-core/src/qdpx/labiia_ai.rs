//! AI analyses (labiia_quali) inside the project file.
//!
//! The project keeps an index of its AI analyses in `labiiaAi`
//! (`{ projectId, analyses: [...] }`), saved as `labiia-ia/analises.json`.
//! Each analysis's working files are saved as `labiia-ia/<id>/<path>`, so the
//! analysis can be read again on another machine.
//!
//! - Saving reads the files from the analysis's working folder, whose
//!   absolute path the program (never the window) puts in `dir`. Without the
//!   folder on this machine, the entries of the previous file are carried
//!   forward. The program's running state (`estado.json`), the skill and the
//!   corpus are not saved: the state belongs to one machine's run, and the
//!   skill and corpus are rebuilt from the program and the project.
//! - What a save leaves out (`Packed::skipped`) is kept per project file
//!   (`record_skipped`, `skipped_for`), so the program can log it and tell
//!   the person that those files stay only on this machine.
//! - Opening returns only the validated index. Nothing is written to disk
//!   then, because the reader also runs to compare and merge projects.
//! - `extract` writes one analysis's files on request, within fixed limits
//!   and only through names checked part by part, so a tampered file cannot
//!   write outside the destination or fill the disk.

use super::archive::Archive;
use super::archive_write::AtomicZip;
use super::labiia_lexical::safe_guid;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use unicode_normalization::UnicodeNormalization as _;

pub const FOLDER: &str = "labiia-ia";
/// The index of the project's AI analyses.
pub const INDEX_ENTRY: &str = "labiia-ia/analises.json";
/// Where the window keeps the index in the project it saves and opens.
pub const FIELD: &str = "labiiaAi";
/// Most files saved or extracted for one analysis.
pub const MAX_FILES: usize = 2000;
/// Largest file saved or extracted, in bytes.
pub const MAX_FILE_BYTES: u64 = 5 * 1024 * 1024;
/// Largest total extracted for one analysis, in bytes.
pub const MAX_TOTAL_BYTES: u64 = 200 * 1024 * 1024;

const MAX_INDEX_BYTES: u64 = 16 * 1024 * 1024;
const MAX_PARTS: usize = 16;
const MAX_PART_CHARS: usize = 120;
/// Most entries of one analysis looked at when extracting or carrying
/// forward, refused ones included, so a crafted file cannot keep it busy.
pub const MAX_ENTRIES_EXAMINED: usize = 4 * MAX_FILES;
const MAX_REL_CHARS: usize = 400;
const MAX_PROJECT_ID_CHARS: usize = 128;
/// Thematic, content, grounded theory and discourse analyses.
const KINDS: [&str; 4] = ["atr", "ac", "tf", "ad"];
/// Root entries of a working folder that are never saved (compared folded).
/// The anonymisation's own temporary and previous copies are working files
/// of one run, like the state.
const NOT_PACKED: [&str; 8] = [
    "estado.json",
    "estado.json.tmp",
    "skill",
    "corpus",
    "corpus-anonimizado",
    "corpus-anonimizado.tmp",
    "corpus-anonimizado.old",
    "anonimizacao.json.tmp",
];

/// Analysis ids become folder names: 1 to 64 ASCII letters, digits, `_`, `-`.
pub fn valid_id(id: &str) -> bool {
    id.len() <= 64 && id.is_ascii() && safe_guid(id)
}

/// Device names Windows reserves in every folder, with any extension.
fn is_reserved_name(part: &str) -> bool {
    let stem = part.split('.').next().unwrap_or("").trim_end_matches(' ');
    let upper = stem.to_ascii_uppercase();
    if matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$") {
        return true;
    }
    ["COM", "LPT"].iter().any(|prefix| {
        upper.strip_prefix(prefix).is_some_and(|rest| {
            let mut chars = rest.chars();
            matches!((chars.next(), chars.next()), (Some('1'..='9' | '\u{b9}' | '\u{b2}' | '\u{b3}'), None))
        })
    })
}

/// One part of a path: any name that Windows and macOS both keep as written.
/// Refused: empty, `.` and `..`, separators and `:`, characters Windows does
/// not allow in names (`<>"|?*`), control characters, a final dot or space
/// (Windows drops them), reserved device names, and more than 120 characters.
fn safe_part(part: &str) -> bool {
    !part.is_empty()
        && part != "."
        && part != ".."
        && !part.ends_with('.')
        && !part.ends_with(' ')
        && part.chars().count() <= MAX_PART_CHARS
        && !part
            .chars()
            .any(|c| c.is_control() || matches!(c, '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*'))
        && !is_reserved_name(part)
}

/// The parts of a relative path inside an analysis folder, in Unicode NFC
/// (macOS and Windows may hand the same name over in different forms), when
/// every part is safe: at most 16 parts and 400 characters. This one rule
/// guards the working folder, the files saved in the project and the files
/// extracted from it, so a name is either kept everywhere or refused up front.
pub fn path_parts(rel: &str) -> Option<Vec<String>> {
    let rel: String = rel.nfc().collect();
    if rel.is_empty() || rel.chars().count() > MAX_REL_CHARS {
        return None;
    }
    let parts: Vec<String> = rel.split('/').map(str::to_string).collect();
    (parts.len() <= MAX_PARTS && parts.iter().all(|p| safe_part(p))).then_some(parts)
}

/// Whether a first path part is something that is not saved. Case-insensitive
/// file systems also fold the long s and the Kelvin sign to s and k.
fn not_packed(first: &str) -> bool {
    let folded: String = first
        .to_lowercase()
        .chars()
        .map(|c| match c {
            '\u{17f}' => 's',
            '\u{212a}' => 'k',
            other => other,
        })
        .collect();
    // Each state save writes its own temporary `estado.json.<n>.tmp`.
    NOT_PACKED.contains(&folded.as_str()) || folded.starts_with("estado.json.")
}

/// The index as it may be stored or returned: an object with a project id
/// and a list of analyses, each an object with a valid id (once) and a known
/// kind, without any `dir`. `None` when the index itself is unusable.
fn clean_index(ai: &Value) -> Option<Value> {
    let o = ai.as_object()?;
    let project_id = o
        .get("projectId")
        .and_then(Value::as_str)
        .filter(|p| (1..=MAX_PROJECT_ID_CHARS).contains(&p.chars().count()))?;
    let mut seen = HashSet::new();
    let analyses: Vec<Value> = o
        .get("analyses")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|a| {
            let mut a = a.as_object()?.clone();
            let id = a.get("id").and_then(Value::as_str).filter(|id| valid_id(id))?.to_string();
            a.get("kind").and_then(Value::as_str).filter(|k| KINDS.contains(k))?;
            if !seen.insert(id) {
                return None;
            }
            a.remove("dir");
            Some(Value::Object(a))
        })
        .collect();
    let mut out = o.clone();
    out.insert("projectId".into(), project_id.into());
    out.insert("analyses".into(), analyses.into());
    Some(Value::Object(out))
}

/// Files of a working folder, as (path inside the folder, location, size),
/// sorted. Links and junctions are never followed.
fn folder_files(folder: &Path, rel: &str, out: &mut Vec<(String, PathBuf, u64)>) {
    let Ok(entries) = std::fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_symlink() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else { continue };
        let path = format!("{rel}{name}");
        if kind.is_dir() {
            folder_files(&entry.path(), &format!("{path}/"), out);
        } else if kind.is_file() {
            let Ok(meta) = entry.metadata() else { continue };
            out.push((path, entry.path(), meta.len()));
        }
    }
}

/// The NFC name of a file of an analysis inside the folder, when it goes
/// into the project file.
fn packable(rel: &str) -> Option<String> {
    path_parts(rel).filter(|parts| !not_packed(&parts[0])).map(|parts| parts.join("/"))
}

/// What one save left out, as `<id>/<path>`: refused names, files over
/// `MAX_FILE_BYTES`, files past `MAX_FILES` or `MAX_TOTAL_BYTES`, and names
/// that repeat another once normalised. The program's own excluded parts
/// (state, skill, corpus) are not listed: leaving them out is the rule.
#[derive(Default)]
struct Budget {
    count: usize,
    total: u64,
    names: HashSet<String>,
    skipped: Vec<String>,
}

impl Budget {
    /// Whether a file of `size` bytes named `rel` (NFC) fits; records it if not.
    fn admit(&mut self, id: &str, rel: &str, size: u64) -> bool {
        let fits = self.count < MAX_FILES
            && size <= MAX_FILE_BYTES
            && self.total + size <= MAX_TOTAL_BYTES
            && !self.names.contains(rel);
        if fits {
            self.count += 1;
            self.total += size;
            self.names.insert(rel.to_string());
        } else {
            self.skip(id, rel);
        }
        fits
    }

    fn skip(&mut self, id: &str, rel: &str) {
        self.skipped.push(format!("{id}/{rel}"));
    }
}

fn excluded_by_rule(rel: &str) -> bool {
    not_packed(rel.split('/').next().unwrap_or(""))
}

fn pack_folder(dir: &Path, id: &str, zip: &mut AtomicZip, skipped: &mut Vec<String>) -> io::Result<()> {
    let mut files = Vec::new();
    folder_files(dir, "", &mut files);
    files.sort_by(|a, b| a.0.cmp(&b.0));
    let mut budget = Budget::default();
    for (rel, path, size) in files {
        let Some(name) = packable(&rel) else {
            if !excluded_by_rule(&rel) {
                budget.skip(id, &rel);
            }
            continue;
        };
        // A smaller file after a large one still fits, so nothing stops here.
        if !budget.admit(id, &name, size) {
            continue;
        }
        // A file that vanished or cannot be read is left out, not the save.
        let Ok(bytes) = std::fs::read(&path) else {
            budget.skip(id, &name);
            continue;
        };
        zip.add(&format!("{FOLDER}/{id}/{name}"), &bytes)?;
    }
    skipped.append(&mut budget.skipped);
    Ok(())
}

fn carry_forward(prev: &mut Archive, id: &str, zip: &mut AtomicZip, skipped: &mut Vec<String>) -> io::Result<()> {
    let prefix = format!("{FOLDER}/{id}/");
    let names: Vec<String> = prev
        .names()
        .iter()
        .filter(|n| n.starts_with(&prefix))
        .take(MAX_ENTRIES_EXAMINED)
        .cloned()
        .collect();
    let mut budget = Budget::default();
    for name in names {
        let rel = &name[prefix.len()..];
        // Entries are copied as stored: only names already in NFC qualify.
        match packable(rel) {
            Some(clean) if clean == rel => {}
            _ => {
                if !excluded_by_rule(rel) {
                    budget.skip(id, rel);
                }
                continue;
            }
        }
        let Ok(size) = prev.inner().by_name(&name).map(|f| f.size()) else { continue };
        if !budget.admit(id, rel, size) {
            continue;
        }
        zip.copy_from(prev.inner(), &name, &name)?;
    }
    skipped.append(&mut budget.skipped);
    Ok(())
}

/// The index as saved and what was left out.
pub struct Packed {
    /// The index without `dir` (`Null` when the index was unusable).
    pub index: Value,
    /// Files left out, as `<id>/<path>` (see `Budget`).
    pub skipped: Vec<String>,
}

/// Writes the AI analyses: each analysis's files from its working folder
/// (`dir`), or from the previous file when the folder is not on this
/// machine, then the index. Nothing is written when the index is unusable.
pub fn pack(ai: &Value, zip: &mut AtomicZip, previous: &Path) -> io::Result<Packed> {
    let Some(index) = clean_index(ai) else { return Ok(Packed { index: Value::Null, skipped: Vec::new() }) };
    let dirs: HashMap<String, PathBuf> = ai
        .get("analyses")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|a| {
            let id = a.get("id")?.as_str()?;
            let dir = a.get("dir")?.as_str()?;
            Some((id.to_string(), PathBuf::from(dir)))
        })
        .collect();
    let mut skipped = Vec::new();
    let mut prev: Option<Option<Archive>> = None;
    for a in index["analyses"].as_array().map(Vec::as_slice).unwrap_or_default() {
        let Some(id) = a.get("id").and_then(Value::as_str) else { continue };
        match dirs.get(id).filter(|d| d.is_absolute() && d.is_dir()) {
            Some(dir) => pack_folder(dir, id, zip, &mut skipped)?,
            None => {
                if let Some(p) = prev.get_or_insert_with(|| Archive::open(previous).ok()) {
                    carry_forward(p, id, zip, &mut skipped)?;
                }
            }
        }
    }
    zip.add(INDEX_ENTRY, index.to_string().as_bytes())?;
    Ok(Packed { index, skipped })
}

/// What the last save of each project file left out (an empty list is not kept).
static SKIPPED: Mutex<Vec<(PathBuf, Vec<String>)>> = Mutex::new(Vec::new());

/// Records what the save of `file` left out, replacing the previous save's list.
pub fn record_skipped(file: &Path, skipped: Vec<String>) {
    let mut all = SKIPPED.lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|(f, _)| f != file);
    if !skipped.is_empty() {
        all.push((file.to_path_buf(), skipped));
    }
}

/// What the last save of `file` left out, as `<id>/<path>`; empty when nothing.
pub fn skipped_for(file: &Path) -> Vec<String> {
    let all = SKIPPED.lock().unwrap_or_else(|e| e.into_inner());
    all.iter().find(|(f, _)| f == file).map(|(_, s)| s.clone()).unwrap_or_default()
}

/// The project's AI index, validated. Writes nothing to disk.
pub fn unpack(zip: &mut Archive) -> Option<Value> {
    let bytes = zip.read_limited(INDEX_ENTRY, MAX_INDEX_BYTES)?;
    clean_index(&serde_json::from_slice::<Value>(&bytes).ok()?)
}

/// Writes one analysis's saved files into `dest` (which must exist) and
/// returns how many were written. Entries with an unsafe name, or that are
/// not saved files, are skipped; so is a file over `MAX_FILE_BYTES`. It stops
/// after `MAX_FILES` files, `MAX_ENTRIES_EXAMINED` entries, before passing
/// `MAX_TOTAL_BYTES`, or once the bytes decompressed (failed reads counted at
/// their limit) pass `MAX_TOTAL_BYTES + MAX_FILE_BYTES`: the file comes from
/// outside, and a small crafted zip must not make opening a project unpack
/// gigabytes. Names are written in NFC. An existing file is never replaced.
pub fn extract(zip: &mut Archive, id: &str, dest: &Path) -> io::Result<usize> {
    if !valid_id(id) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "invalid-id"));
    }
    let prefix = format!("{FOLDER}/{id}/");
    let names: Vec<String> = zip
        .names()
        .iter()
        .filter(|n| n.starts_with(&prefix))
        .take(MAX_ENTRIES_EXAMINED)
        .cloned()
        .collect();
    let (mut count, mut total, mut decompressed) = (0usize, 0u64, 0u64);
    for name in names {
        if count >= MAX_FILES || decompressed > MAX_TOTAL_BYTES + MAX_FILE_BYTES {
            break;
        }
        let Some(parts) = path_parts(&name[prefix.len()..]) else { continue };
        if not_packed(&parts[0]) {
            continue;
        }
        // The declared size is checked before anything is decompressed.
        let Ok(declared) = zip.inner().by_name(&name).map(|f| f.size()) else { continue };
        if declared > MAX_FILE_BYTES {
            continue;
        }
        if total + declared > MAX_TOTAL_BYTES {
            break;
        }
        let read = zip.read_limited(&name, MAX_FILE_BYTES);
        decompressed += read.as_ref().map_or(MAX_FILE_BYTES, |b| b.len() as u64);
        let Some(bytes) = read else { continue };
        let size = bytes.len() as u64;
        if total + size > MAX_TOTAL_BYTES {
            break;
        }
        let target = parts.iter().fold(dest.to_path_buf(), |p, part| p.join(part));
        if let Some(parent) = target.parent() {
            if std::fs::create_dir_all(parent).is_err() {
                continue;
            }
        }
        // `create_new` never replaces a file nor follows a link; a name that
        // collides with another (case-insensitive disks) is skipped.
        let Ok(mut file) = std::fs::OpenOptions::new().write(true).create_new(true).open(&target) else {
            continue;
        };
        file.write_all(&bytes)?;
        count += 1;
        total += size;
    }
    Ok(count)
}
