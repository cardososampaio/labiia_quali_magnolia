//! Exporting the files of an AI analysis: one file (the original, `.txt` or
//! `.docx`) or every file at once, in a new folder or a zip, each file as the
//! original, a `.txt` and a `.docx`, keeping the analysis's folders.
//!
//! - `exportable` is the one list of what never leaves the analysis folder:
//!   the anonymisation table (it maps substitutes back to real names), the
//!   run state, the skill, the corpus copies and the program's own files
//!   (with original passages), the researcher's context attachment (they
//!   already have it), and the temporary names of all of these.
//! - The destination is the one the person picks in the system dialog, and
//!   Rust writes it. A destination inside the program's analysis folders is
//!   refused. Exporting everything to a folder creates a new subfolder named
//!   after the analysis, with a free name; no existing file is overwritten.
//! - Errors are short codes; `access-denied` (Windows' "os error 5", usually
//!   an antivirus shield) gets the same explanation as a blocked import.

use super::workspace::{self, Access};
use std::collections::HashSet;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

/// Any path part with one of these names (compared folded, in lower case) is never exported.
const NEVER_EXPORTED: [&str; 11] = [
    "anonimizacao.json",
    "anonimizacao.json.tmp",
    "estado.json",
    "skill",
    "corpus",
    "corpus-anonimizado",
    "corpus-anonimizado.tmp",
    "corpus-anonimizado.old",
    "programa",
    "contexto",
    // The first form of the state's temporary file; every `estado.json.*` is covered below.
    "estado.json.tmp",
];
/// Every temporary state file starts with this.
const STATE_TEMP_PREFIX: &str = "estado.json.";

/// Whether a file of the analysis folder may be exported.
pub(crate) fn exportable(rel: &str) -> bool {
    !rel.is_empty()
        && rel.split(['/', '\\']).all(|part| {
            let lower = workspace::folded(part);
            !NEVER_EXPORTED.contains(&lower.as_str()) && !lower.starts_with(STATE_TEMP_PREFIX)
        })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Markdown,
    Jsonl,
    Csv,
    Text,
}

fn extension(name: &str) -> String {
    name.rsplit_once('.').map(|(stem, ext)| if stem.is_empty() { String::new() } else { ext.to_lowercase() }).unwrap_or_default()
}

fn kind_of(name: &str) -> Kind {
    match extension(name).as_str() {
        "md" | "markdown" => Kind::Markdown,
        "jsonl" => Kind::Jsonl,
        "csv" => Kind::Csv,
        _ => Kind::Text,
    }
}

fn file_name(rel: &str) -> &str {
    rel.rsplit('/').next().unwrap_or(rel)
}

/// `name` with its extension replaced by `ext`.
fn with_extension(name: &str, ext: &str) -> String {
    match name.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => format!("{stem}.{ext}"),
        _ => format!("{name}.{ext}"),
    }
}

/// The file's text, when it is UTF-8 (a byte order mark is dropped).
fn text_of(bytes: &[u8]) -> Option<&str> {
    let text = std::str::from_utf8(bytes).ok()?;
    Some(text.strip_prefix('\u{feff}').unwrap_or(text))
}

/// A `.jsonl` as a table: the keys of the objects in the order they first
/// appear; a line that is not an object goes in a `valor` column.
fn jsonl_table(text: &str) -> (Vec<String>, Vec<Vec<String>>) {
    use serde_json::Value;
    let mut header: Vec<String> = Vec::new();
    let mut lines: Vec<Result<serde_json::Map<String, Value>, String>> = Vec::new();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        match serde_json::from_str::<Value>(line) {
            Ok(Value::Object(o)) => {
                for k in o.keys() {
                    if !header.contains(k) {
                        header.push(k.clone());
                    }
                }
                lines.push(Ok(o));
            }
            Ok(other) => lines.push(Err(cell(&other))),
            Err(_) => lines.push(Err(line.to_string())),
        }
    }
    let other = "valor".to_string();
    if lines.iter().any(Result::is_err) && !header.contains(&other) {
        header.push(other.clone());
    }
    let rows = lines
        .into_iter()
        .map(|line| match line {
            Ok(o) => header.iter().map(|k| o.get(k).map(cell).unwrap_or_default()).collect(),
            Err(raw) => header.iter().map(|k| if *k == other { raw.clone() } else { String::new() }).collect(),
        })
        .collect();
    (header, rows)
}

fn cell(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// A `.csv` (comma separated, double quotes, as the programs write it) as a table.
fn csv_table(text: &str) -> (Vec<String>, Vec<Vec<String>>) {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    let mut any = false;
    while let Some(c) = chars.next() {
        any = true;
        if quoted {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    chars.next();
                    field.push('"');
                }
                '"' => quoted = false,
                _ => field.push(c),
            }
            continue;
        }
        match c {
            '"' => quoted = true,
            ',' => row.push(std::mem::take(&mut field)),
            '\r' if chars.peek() == Some(&'\n') => {}
            '\n' | '\r' => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
                any = false;
            }
            _ => field.push(c),
        }
    }
    if any {
        row.push(field);
        rows.push(row);
    }
    rows.retain(|r| !(r.len() == 1 && r[0].is_empty()));
    let header = if rows.is_empty() { Vec::new() } else { rows.remove(0) };
    (header, rows)
}

fn docx_of(rel: &str, text: &str) -> Vec<u8> {
    labiia_docx::in_language(&crate::i18n::language(), || docx_body(rel, text))
}

fn docx_body(rel: &str, text: &str) -> Vec<u8> {
    let name = file_name(rel);
    match kind_of(name) {
        Kind::Markdown => labiia_docx::markdown_to_docx(text, name),
        Kind::Jsonl | Kind::Csv => {
            let (header, rows) = if kind_of(name) == Kind::Jsonl { jsonl_table(text) } else { csv_table(text) };
            let note = crate::i18n::t_with(
                "labiia.ai.export.truncated",
                &[
                    ("shown", &labiia_docx::MAX_TABLE_ROWS.to_string()),
                    ("total", &rows.len().to_string()),
                    ("file", name),
                ],
            );
            labiia_docx::table_to_docx_with_note(&header, &rows, name, &note)
        }
        Kind::Text => labiia_docx::text_to_docx(text, name),
    }
}

fn write_err(e: std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(5) {
        "access-denied".into()
    } else {
        "io-error".into()
    }
}

/// The real location of an exportable file of the analysis.
fn source_path(data_dir: &Path, id: &str, rel: &str) -> Result<PathBuf, String> {
    if !exportable(rel) {
        return Err("not-exportable".into());
    }
    let path = workspace::resolve_in(data_dir, id, rel, Access::Read)?;
    if !path.is_file() {
        return Err("not-found".into());
    }
    // The same check on the real location: a Windows short name
    // (`ANONIM~1.JSO`) or a link reaches a file under its real name.
    let dir = std::fs::canonicalize(workspace::dir_in(data_dir, id)?).map_err(|_| "not-found".to_string())?;
    let real = std::fs::canonicalize(&path).map_err(|_| "not-found".to_string())?;
    let inside = real.strip_prefix(&dir).map_err(|_| "not-exportable".to_string())?;
    let real_rel = inside
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/");
    if !exportable(&real_rel) {
        return Err("not-exportable".into());
    }
    Ok(real)
}

fn read_source(data_dir: &Path, id: &str, rel: &str) -> Result<Vec<u8>, String> {
    std::fs::read(source_path(data_dir, id, rel)?).map_err(write_err)
}

/// One file in the chosen format, with the name it is offered under.
fn single_output(data_dir: &Path, id: &str, rel: &str, format: &str) -> Result<(Vec<u8>, String), String> {
    let bytes = read_source(data_dir, id, rel)?;
    let name = file_name(rel);
    match format {
        "original" => Ok((bytes, name.to_string())),
        "txt" => {
            let text = text_of(&bytes).ok_or("not-text")?;
            Ok((text.as_bytes().to_vec(), with_extension(name, "txt")))
        }
        "docx" => {
            let text = text_of(&bytes).ok_or("not-text")?;
            Ok((docx_of(rel, text), with_extension(name, "docx")))
        }
        _ => Err("invalid-format".into()),
    }
}

/// Refuses a destination inside the program's analysis folders (the
/// analysis's own folder included), after following links.
fn check_destination(data_dir: &Path, dest: &Path) -> Result<(), String> {
    let Ok(root) = std::fs::canonicalize(workspace::root_of(data_dir)) else {
        return Ok(());
    };
    let real = workspace::real_location(dest).map_err(|_| "io-error".to_string())?;
    if real.starts_with(&root) {
        return Err("inside-analysis".into());
    }
    Ok(())
}

/// A name not yet taken (compared in lower case, as Windows and macOS do).
fn claim(taken: &mut HashSet<String>, candidates: &[String]) -> String {
    for c in candidates {
        if taken.insert(c.to_lowercase()) {
            return c.clone();
        }
    }
    let base = candidates.last().cloned().unwrap_or_default();
    let (stem, ext) = match base.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
        _ => (base.clone(), String::new()),
    };
    (2..)
        .map(|n| format!("{stem} ({n}){ext}"))
        .find(|c| taken.insert(c.to_lowercase()))
        .expect("a free name")
}

/// Calls `out` with every exported file of the analysis, by its relative
/// path: for each file the original, its `.txt` (unless it is a `.txt`
/// already or not text) and its `.docx` (when it is text). The converted
/// files are named like the original with the new extension; when that name
/// is taken, the original name with the extension added. Returns how many
/// files of the analysis were exported.
fn each_output(data_dir: &Path, id: &str, mut out: impl FnMut(&str, &[u8]) -> Result<(), String>) -> Result<usize, String> {
    let files: Vec<String> = workspace::list_files_in(data_dir, id)?
        .into_iter()
        .map(|f| f.path)
        .filter(|p| exportable(p))
        .collect();
    let mut taken: HashSet<String> = files.iter().map(|p| p.to_lowercase()).collect();
    for rel in &files {
        let bytes = read_source(data_dir, id, rel)?;
        out(rel, &bytes)?;
        let Some(text) = text_of(&bytes) else { continue };
        let folder = rel.rsplit_once('/').map(|(f, _)| format!("{f}/")).unwrap_or_default();
        let name = file_name(rel);
        if extension(name) != "txt" {
            let txt = claim(&mut taken, &[format!("{folder}{}", with_extension(name, "txt")), format!("{rel}.txt")]);
            out(&txt, text.as_bytes())?;
        }
        let docx = claim(&mut taken, &[format!("{folder}{}", with_extension(name, "docx")), format!("{rel}.docx")]);
        out(&docx, &docx_of(rel, text))?;
    }
    Ok(files.len())
}

/// Exports everything into a new subfolder of `parent` named after the
/// analysis (with ` (2)`, ` (3)`... when taken). Returns the new folder.
pub(crate) fn export_all_to_folder(data_dir: &Path, id: &str, parent: &Path) -> Result<PathBuf, String> {
    workspace::list_files_in(data_dir, id)?;
    check_destination(data_dir, &parent.join(id))?;
    let mut target = None;
    for n in 1..1000 {
        let name = if n == 1 { id.to_string() } else { format!("{id} ({n})") };
        let candidate = parent.join(&name);
        match std::fs::create_dir(&candidate) {
            Ok(()) => {
                target = Some(candidate);
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(write_err(e)),
        }
    }
    let target = target.ok_or("io-error")?;
    let written = each_output(data_dir, id, |rel, bytes| {
        let mut path = target.clone();
        for part in rel.split('/') {
            path.push(part);
        }
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder).map_err(write_err)?;
        }
        let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(write_err)?;
        file.write_all(bytes).map_err(write_err)
    });
    // A failure part-way leaves nothing behind: the folder is this export's own.
    if let Err(error) = written {
        let _ = std::fs::remove_dir_all(&target);
        return Err(error);
    }
    Ok(target)
}

/// Exports everything into the zip `dest`, under a folder named after the analysis.
pub(crate) fn export_all_to_zip(data_dir: &Path, id: &str, dest: &Path) -> Result<(), String> {
    workspace::list_files_in(data_dir, id)?;
    check_destination(data_dir, dest)?;
    let file = std::fs::File::create(dest).map_err(write_err)?;
    let mut zip = zip::ZipWriter::new(std::io::BufWriter::new(file));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let written = each_output(data_dir, id, |rel, bytes| {
        zip.start_file(format!("{id}/{rel}"), options).map_err(|_| "io-error".to_string())?;
        zip.write_all(bytes).map_err(write_err)
    })
    .and_then(|_| zip.finish().map(|_| ()).map_err(|_| "io-error".to_string()));
    if written.is_err() {
        let _ = std::fs::remove_file(dest);
    }
    written
}

fn write_single(data_dir: &Path, dest: &Path, bytes: &[u8]) -> Result<(), String> {
    check_destination(data_dir, dest)?;
    std::fs::write(dest, bytes).map_err(write_err)
}

fn data_dir() -> &'static Path {
    crate::storage::user_data_dir()
}

// labiia_quali: commands for the window (export of an AI analysis's files).

/// Saves one file of an analysis where the researcher chooses, as the
/// original, `.txt` or `.docx`. Returns where it went, or nothing when the
/// dialog is cancelled.
#[tauri::command]
pub async fn ai_export_file(app: AppHandle, window: WebviewWindow, id: String, path: String, format: String) -> Result<Option<String>, String> {
    let (bytes, name) = single_output(data_dir(), &id, &path, &format)?;
    let ext = extension(&name);
    let mut dialog = app
        .dialog()
        .file()
        .set_title(crate::i18n::t("labiia.ai.export.saveTitle"))
        .set_file_name(&name)
        .set_parent(&window);
    if !ext.is_empty() {
        let label = match ext.as_str() {
            "docx" => crate::i18n::t("labiia.ai.export.filterDocx"),
            "txt" => crate::i18n::t("labiia.ai.export.filterText"),
            other => other.to_uppercase(),
        };
        dialog = dialog.add_filter(label, &[ext.as_str()]);
    }
    let Some(dest) = dialog.blocking_save_file().and_then(|p| p.into_path().ok()) else {
        return Ok(None);
    };
    write_single(data_dir(), &dest, &bytes)?;
    Ok(Some(dest.to_string_lossy().into_owned()))
}

/// Whether a file of the analysis may be exported, by the same checks as
/// the export itself, so the window offers the action only where it works.
#[tauri::command]
pub fn ai_export_allowed(id: String, path: String) -> bool {
    source_path(data_dir(), &id, &path).is_ok()
}

/// Saves every exportable file of an analysis, in a new folder inside the
/// one the researcher picks (`folder`) or in one zip (`zip`). Returns the
/// new folder or the zip, or nothing when the dialog is cancelled.
#[tauri::command]
pub async fn ai_export_all(app: AppHandle, window: WebviewWindow, id: String, format: String) -> Result<Option<String>, String> {
    workspace::list_files_in(data_dir(), &id)?;
    match format.as_str() {
        "folder" => {
            let picked = app
                .dialog()
                .file()
                .set_title(crate::i18n::t("labiia.ai.export.folderTitle"))
                .set_parent(&window)
                .blocking_pick_folder()
                .and_then(|p| p.into_path().ok());
            let Some(parent) = picked else { return Ok(None) };
            let folder = export_all_to_folder(data_dir(), &id, &parent)?;
            Ok(Some(folder.to_string_lossy().into_owned()))
        }
        "zip" => {
            let picked = app
                .dialog()
                .file()
                .set_title(crate::i18n::t("labiia.ai.export.saveTitle"))
                .set_file_name(format!("{id}.zip"))
                .add_filter(crate::i18n::t("labiia.ai.export.filterZip"), &["zip"])
                .set_parent(&window)
                .blocking_save_file()
                .and_then(|p| p.into_path().ok());
            let Some(dest) = picked else { return Ok(None) };
            export_all_to_zip(data_dir(), &id, &dest)?;
            Ok(Some(dest.to_string_lossy().into_owned()))
        }
        _ => Err("invalid-format".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::workspace::{create_in, write_file_in, AnalysisKind};
    use serde_json::json;
    use std::io::Read as _;

    fn new_analysis() -> (tempfile::TempDir, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        create_in(root.path(), "a1", AnalysisKind::Ac, &json!({ "projectId": "p" })).unwrap();
        let dir = root.path().join("ia-analises/a1");
        (root, dir)
    }

    fn relative_files(base: &Path) -> Vec<String> {
        fn walk(base: &Path, dir: &Path, out: &mut Vec<String>) {
            for e in std::fs::read_dir(dir).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(base, &p, out);
                } else {
                    out.push(p.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/"));
                }
            }
        }
        let mut out = Vec::new();
        walk(base, base, &mut out);
        out.sort();
        out
    }

    fn docx_document(bytes: &[u8]) -> String {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut text = String::new();
        zip.by_name("word/document.xml").unwrap().read_to_string(&mut text).unwrap();
        text
    }

    /// Puts a file where only the program writes (the model's gate refuses those).
    fn program_file(dir: &Path, rel: &str, text: &str) {
        let path = dir.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn export_all_keeps_the_folders_and_writes_three_formats() {
        let (root, _dir) = new_analysis();
        write_file_in(root.path(), "a1", "relatorio.md", "# Relatório\n\n| a | b |\n|---|---|\n| 1 | 2 |\n").unwrap();
        write_file_in(root.path(), "a1", "casos/a/05-relatorio.md", "## Caso A\n\ntexto").unwrap();
        write_file_in(root.path(), "a1", "classificacoes.csv", "documento,categoria\n\"Ana, a\",Saúde\n").unwrap();
        write_file_in(root.path(), "a1", "notas.txt", "uma nota").unwrap();
        // Two files with the same stem: the converted names do not collide.
        write_file_in(root.path(), "a1", "dados.jsonl", "{\"x\":1}\n").unwrap();
        write_file_in(root.path(), "a1", "dados.csv", "x\n1\n").unwrap();
        let dest = tempfile::tempdir().unwrap();
        let out = export_all_to_folder(root.path(), "a1", dest.path()).unwrap();
        assert_eq!(out, dest.path().join("a1"));
        assert_eq!(
            relative_files(&out),
            [
                "casos/a/05-relatorio.docx",
                "casos/a/05-relatorio.md",
                "casos/a/05-relatorio.txt",
                "classificacoes.csv",
                "classificacoes.docx",
                "classificacoes.txt",
                "dados.csv",
                "dados.docx",
                "dados.jsonl",
                "dados.jsonl.docx",
                "dados.jsonl.txt",
                "dados.txt",
                "labiia-manifesto.docx",
                "labiia-manifesto.json",
                "labiia-manifesto.txt",
                "notas.docx",
                "notas.txt",
                "relatorio.docx",
                "relatorio.md",
                "relatorio.txt",
                "subagentes.docx",
                "subagentes.jsonl",
                "subagentes.txt",
            ]
        );
        // The .txt of Markdown is the text as it is; the .docx has the table.
        assert_eq!(std::fs::read_to_string(out.join("relatorio.txt")).unwrap(), std::fs::read_to_string(out.join("relatorio.md")).unwrap());
        assert!(docx_document(&std::fs::read(out.join("relatorio.docx")).unwrap()).contains("<w:tbl>"));
        let csv = docx_document(&std::fs::read(out.join("classificacoes.docx")).unwrap());
        assert!(csv.contains("Ana, a") && csv.contains("Saúde"));
        // A second export goes to a new folder; nothing is overwritten.
        std::fs::write(out.join("relatorio.md"), "minha edição").unwrap();
        let second = export_all_to_folder(root.path(), "a1", dest.path()).unwrap();
        assert_eq!(second, dest.path().join("a1 (2)"));
        assert_eq!(std::fs::read_to_string(out.join("relatorio.md")).unwrap(), "minha edição");
        // The zip holds the same files under the analysis's name.
        let zip_path = dest.path().join("a1.zip");
        export_all_to_zip(root.path(), "a1", &zip_path).unwrap();
        let zip = zip::ZipArchive::new(std::fs::File::open(&zip_path).unwrap()).unwrap();
        let mut names: Vec<String> = zip.file_names().map(|n| n.unwrap().into_owned()).collect();
        names.sort();
        let expected: Vec<String> = relative_files(&out).iter().map(|p| format!("a1/{p}")).collect();
        assert_eq!(names, expected);
    }

    #[test]
    fn anonymization_table_state_skill_and_corpus_are_never_exported() {
        for rel in [
            "anonimizacao.json",
            "ANONIMIZACAO.JSON",
            "anonimizacao.json.tmp",
            "estado.json",
            "Estado.Json",
            "estado.json.tmp",
            "estado.json.123-4.tmp",
            "skill/SKILL.md",
            "SKILL/x.md",
            "\u{17f}kill/x.md",
            "corpus/d1.txt",
            "Corpus/d1.txt",
            "corpus-anonimizado/d1.txt",
            "corpus-anonimizado.tmp/d1.txt",
            "corpus-anonimizado.old/d1.txt",
            "programa/unidades.jsonl",
            "programa/livro-de-categorias.json",
            "contexto/roteiro.txt",
            "saida/corpus/d1.txt",
            "saida/anonimizacao.json",
            "",
        ] {
            assert!(!exportable(rel), "{rel:?} must not be exported");
        }
        for rel in ["relatorio.md", "saida/corpus.md", "corpus.md", "estado.md", "livro-de-categorias.md", "subagentes.jsonl"] {
            assert!(exportable(rel), "{rel:?} is a result");
        }
        let (root, dir) = new_analysis();
        write_file_in(root.path(), "a1", "relatorio.md", "ok").unwrap();
        for rel in [
            "anonimizacao.json",
            "anonimizacao.json.tmp",
            "estado.json",
            "estado.json.9-1.tmp",
            "skill/SKILL.md",
            "corpus/d1.txt",
            "corpus-anonimizado/d1.txt",
            "corpus-anonimizado.old/d1.txt",
            "programa/unidades.jsonl",
            "contexto/roteiro.txt",
        ] {
            program_file(&dir, rel, "Ana Souza");
            assert_eq!(single_output(root.path(), "a1", rel, "original").unwrap_err(), "not-exportable", "{rel}");
        }
        let dest = tempfile::tempdir().unwrap();
        let out = export_all_to_folder(root.path(), "a1", dest.path()).unwrap();
        let files = relative_files(&out);
        assert!(files.iter().all(|f| !f.contains('/')), "{files:?}");
        for f in &files {
            assert!(!std::fs::read_to_string(out.join(f)).unwrap_or_default().contains("Ana Souza"), "{f}");
            assert!(!f.starts_with("anonimizacao") && !f.starts_with("estado"), "{f}");
        }
        let zip_path = dest.path().join("x.zip");
        export_all_to_zip(root.path(), "a1", &zip_path).unwrap();
        let zip = zip::ZipArchive::new(std::fs::File::open(&zip_path).unwrap()).unwrap();
        assert!(zip.file_names().all(|n| exportable(n.unwrap().strip_prefix("a1/").unwrap())));
    }

    #[test]
    fn a_long_jsonl_is_truncated_with_a_note() {
        let (root, _dir) = new_analysis();
        let total = labiia_docx::MAX_TABLE_ROWS + 3;
        let text: String = (0..total).map(|i| format!("{{\"n\":{i},\"texto\":\"linha {i}\"}}\n")).collect();
        write_file_in(root.path(), "a1", "evidencias.jsonl", &text).unwrap();
        let (bytes, name) = single_output(root.path(), "a1", "evidencias.jsonl", "docx").unwrap();
        assert_eq!(name, "evidencias.docx");
        let xml = docx_document(&bytes);
        // The header and the first rows.
        assert_eq!(xml.matches("<w:tr>").count(), labiia_docx::MAX_TABLE_ROWS + 1);
        assert!(xml.contains("linha 4999") && !xml.contains("linha 5000"));
        let note = crate::i18n::t_with(
            "labiia.ai.export.truncated",
            &[("shown", "5000"), ("total", &total.to_string()), ("file", "evidencias.jsonl")],
        );
        assert!(!note.starts_with("labiia."), "the note text is in the catalogue");
        assert!(xml.contains(&labiia_docx::xml_escape(&note)));
        // The original goes whole.
        let (original, _) = single_output(root.path(), "a1", "evidencias.jsonl", "original").unwrap();
        assert_eq!(original, text.as_bytes());
    }

    #[test]
    fn single_file_formats_and_names() {
        let (root, _dir) = new_analysis();
        write_file_in(root.path(), "a1", "saida/relatorio.md", "# T\n\n<b>x</b>").unwrap();
        let (txt, name) = single_output(root.path(), "a1", "saida/relatorio.md", "txt").unwrap();
        assert_eq!((txt.as_slice(), name.as_str()), (b"# T\n\n<b>x</b>".as_slice(), "relatorio.txt"));
        let (_, name) = single_output(root.path(), "a1", "saida/relatorio.md", "original").unwrap();
        assert_eq!(name, "relatorio.md");
        assert_eq!(single_output(root.path(), "a1", "saida/relatorio.md", "pdf").unwrap_err(), "invalid-format");
        assert_eq!(single_output(root.path(), "a1", "../x.md", "txt").unwrap_err(), "invalid-path");
        assert_eq!(single_output(root.path(), "a1", "nada.md", "txt").unwrap_err(), "not-found");
        std::fs::write(root.path().join("ia-analises/a1/bin.dat"), [0xff, 0xfe, 0x00, 0x81]).unwrap();
        assert_eq!(single_output(root.path(), "a1", "bin.dat", "docx").unwrap_err(), "not-text");
        assert!(single_output(root.path(), "a1", "bin.dat", "original").is_ok());
    }

    #[test]
    fn a_destination_inside_the_analysis_folders_is_refused() {
        let (root, dir) = new_analysis();
        write_file_in(root.path(), "a1", "relatorio.md", "ok").unwrap();
        assert_eq!(write_single(root.path(), &dir.join("copia.docx"), b"x").unwrap_err(), "inside-analysis");
        assert_eq!(write_single(root.path(), &dir.join("saida/novo/copia.docx"), b"x").unwrap_err(), "inside-analysis");
        assert_eq!(export_all_to_folder(root.path(), "a1", &dir).unwrap_err(), "inside-analysis");
        assert_eq!(export_all_to_folder(root.path(), "a1", &root.path().join("ia-analises")).unwrap_err(), "inside-analysis");
        assert_eq!(export_all_to_zip(root.path(), "a1", &dir.join("tudo.zip")).unwrap_err(), "inside-analysis");
        assert!(!dir.join("a1").exists() && !dir.join("tudo.zip").exists() && !dir.join("copia.docx").exists());
        // Next to the analysis folders is fine.
        let elsewhere = root.path().join("exportado");
        std::fs::create_dir(&elsewhere).unwrap();
        write_single(root.path(), &elsewhere.join("copia.docx"), b"x").unwrap();
        assert!(export_all_to_folder(root.path(), "a1", &elsewhere).is_ok());
        assert_eq!(export_all_to_folder(root.path(), "nao-existe", &elsewhere).unwrap_err(), "not-found");
    }

    /// The 8.3 short name Windows gives `name` inside `dir`, when the volume keeps them.
    #[cfg(windows)]
    fn short_name(dir: &Path, name: &str) -> Option<String> {
        use std::os::windows::process::CommandExt as _;
        let out = std::process::Command::new("cmd")
            .current_dir(dir)
            .raw_arg(format!("/C for %I in ({name}) do @echo %~snxI"))
            .output()
            .ok()?;
        let short = String::from_utf8_lossy(&out.stdout).trim().to_string();
        (!short.is_empty() && !short.eq_ignore_ascii_case(name)).then_some(short)
    }

    // A short name reaches the same file as the long one, so the rule is
    // checked again on the file's real name.
    #[cfg(windows)]
    #[test]
    fn a_windows_short_name_does_not_get_past_the_export_rule() {
        let (root, dir) = new_analysis();
        program_file(&dir, "anonimizacao.json", "Ana Souza");
        program_file(&dir, "corpus-anonimizado/x.txt", "Ana Souza");
        write_file_in(root.path(), "a1", "relatorio.md", "ok").unwrap();
        let (Some(table), Some(copy)) = (short_name(&dir, "anonimizacao.json"), short_name(&dir, "corpus-anonimizado")) else {
            eprintln!("this volume keeps no 8.3 short names: short name test skipped");
            return;
        };
        assert!(exportable(&table) && exportable(&format!("{copy}/x.txt")), "the short names look harmless as text");
        for rel in [table, format!("{copy}/x.txt")] {
            for format in ["original", "txt", "docx"] {
                assert_eq!(single_output(root.path(), "a1", &rel, format).unwrap_err(), "not-exportable", "{rel} {format}");
            }
        }
        // Exporting everything walks the long names and is not affected.
        let dest = tempfile::tempdir().unwrap();
        let out = export_all_to_folder(root.path(), "a1", dest.path()).unwrap();
        assert!(out.join("relatorio.md").is_file());
        assert!(!out.join("anonimizacao.json").exists() && !out.join("corpus-anonimizado").exists());
    }

    #[test]
    fn a_folder_export_that_fails_part_way_leaves_nothing_behind() {
        let (root, dir) = new_analysis();
        write_file_in(root.path(), "a1", "a.md", "primeiro").unwrap();
        write_file_in(root.path(), "a1", "zz.md", "último").unwrap();
        let dest = tempfile::tempdir().unwrap();
        // The last file cannot be read while the export runs.
        #[cfg(windows)]
        let _lock = {
            use std::os::windows::fs::OpenOptionsExt as _;
            std::fs::OpenOptions::new().read(true).share_mode(0).open(dir.join("zz.md")).unwrap()
        };
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            std::fs::set_permissions(dir.join("zz.md"), std::fs::Permissions::from_mode(0o000)).unwrap();
            if std::fs::read(dir.join("zz.md")).is_ok() {
                eprintln!("running with rights that read any file: test skipped");
                return;
            }
        }
        assert!(export_all_to_folder(root.path(), "a1", dest.path()).is_err());
        assert_eq!(std::fs::read_dir(dest.path()).unwrap().count(), 0);
    }

    // The window asks before offering Export, with the export's own checks.
    #[test]
    fn the_export_check_agrees_with_the_export() {
        let (root, dir) = new_analysis();
        write_file_in(root.path(), "a1", "relatorio.md", "ok").unwrap();
        program_file(&dir, "anonimizacao.json", "{}");
        assert!(source_path(root.path(), "a1", "relatorio.md").is_ok());
        for rel in ["anonimizacao.json", "nada.md", "../x.md"] {
            assert!(source_path(root.path(), "a1", rel).is_err(), "{rel}");
        }
    }

    #[test]
    fn csv_and_jsonl_tables_are_read_as_the_programs_write_them() {
        let (h, rows) = csv_table("a,b\r\n\"x, \"\"y\"\"\",\"linha\nquebrada\"\n3,\n");
        assert_eq!(h, ["a", "b"]);
        assert_eq!(rows, [vec!["x, \"y\"".to_string(), "linha\nquebrada".into()], vec!["3".into(), String::new()]]);
        let (h, rows) = jsonl_table("{\"a\":1,\"b\":\"t\"}\n\n{\"c\":null,\"a\":[1]}\nnão json\n");
        assert_eq!(h, ["a", "b", "c", "valor"]);
        assert_eq!(rows[0], ["1", "t", "", ""]);
        assert_eq!(rows[1], ["[1]", "", "", ""]);
        assert_eq!(rows[2], ["", "", "", "não json"]);
    }
}
