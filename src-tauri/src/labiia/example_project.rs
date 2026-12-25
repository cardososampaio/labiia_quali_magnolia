//! The example project: a whole research project, coded and analysed, for a
//! person to look at and try things on.
//!
//! The one that comes with the program is never opened itself: it is copied to
//! Documents and the copy is opened, so whatever the person does there, a new
//! copy is as it was made. A larger edition, with the videos and audio, is
//! downloaded only when the person asks, and is a project of its own: it does
//! not touch the copy already in use.

use super::helper::resource_folder;
use super::ocr::{client, download};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, Manager};

/// What each edition is, written when the example is made
/// (scripts/example-project). The build checks the packaged file against it.
const MANIFEST: &str = include_str!("../../../resources/example/manifest.json");

#[derive(Deserialize)]
struct Edition {
    /// The file's name in the package or at `url`.
    file: String,
    /// The name of the copy in Documents, without the extension.
    copy: String,
    size: u64,
    sha256: String,
    /// Empty until the edition is published.
    url: String,
}

#[derive(Deserialize)]
struct Manifest {
    base: Edition,
    /// The same texts as two other coders left them, packaged with the
    /// example: the person compares them with the project, or merges one.
    coders: Vec<Coder>,
    media: Edition,
}

fn manifest() -> Manifest {
    serde_json::from_str(MANIFEST).expect("resources/example/manifest.json")
}

#[derive(Deserialize)]
struct Coder {
    file: String,
}

/// Raised by Cancel; a download stops when it changes.
static CANCELLED: AtomicU64 = AtomicU64::new(0);
/// One download at a time: two would write the same `.part` file.
static DOWNLOADING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let documents = app.path().document_dir().or_else(|_| app.path().home_dir()).map_err(|e| format!("ocr-disk: {e}"))?;
    Ok(documents.join("labiia_quali"))
}

fn packaged(app: &AppHandle, edition: &Edition) -> Option<PathBuf> {
    Some(resource_folder(app, "example")?.join(&edition.file)).filter(|p| p.is_file())
}

/// "Name.qdpx", then "Name (2).qdpx", "Name (3).qdpx"…
fn copy_path(dir: &Path, name: &str, n: usize) -> PathBuf {
    dir.join(if n < 2 { format!("{name}.qdpx") } else { format!("{name} ({n}).qdpx") })
}

/// The copy the person worked on last, of those still under the name given to them.
fn latest_copy(dir: &Path, name: &str) -> Option<PathBuf> {
    let mine = std::fs::read_dir(dir).ok()?.flatten().filter(|e| {
        let file = e.file_name();
        let Some(rest) = file.to_str().and_then(|f| f.strip_suffix(".qdpx")).and_then(|f| f.strip_prefix(name)) else { return false };
        rest.is_empty() || rest.strip_prefix(" (").and_then(|r| r.strip_suffix(')')).is_some_and(|n| n.parse::<usize>().is_ok())
    });
    mine.filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).max().map(|(_, p)| p)
}

/// Copies `from` under the first free name; a file already there is never replaced.
fn new_copy(from: &Path, dir: &Path, name: &str) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let mut n = 1;
    loop {
        let to = copy_path(dir, name, n);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&to) {
            Ok(mut file) => {
                // The packaged file may be read-only; the copy must not be, so
                // only its contents are copied.
                let copied = std::fs::File::open(from).and_then(|mut f| std::io::copy(&mut f, &mut file)).and_then(|_| file.sync_all());
                if let Err(e) = copied {
                    drop(file);
                    let _ = std::fs::remove_file(&to);
                    return Err(e);
                }
                return Ok(to);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(e),
        }
    }
}

/// Leaves the other coders' files beside the copy. One already there stays as
/// it is, and one that can't be copied doesn't keep the example from opening.
fn coders_beside(files: &[PathBuf], dir: &Path) {
    for from in files {
        let Some(name) = from.file_name() else { continue };
        let to = dir.join(name);
        if to.exists() {
            continue;
        }
        if let Err(e) = std::fs::read(from).and_then(|bytes| std::fs::write(&to, bytes)) {
            log::warn!("example: {} was not copied: {e}", name.to_string_lossy());
        }
    }
}

/// Puts the project on the recent list, which is what lets the interface open it.
fn ready(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    let name = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    crate::storage::track_recent_project(&name, &text);
    text
}

/// What there is to open: whether the example came with this program, the
/// copies already in Documents, and the size of the larger edition.
#[tauri::command]
pub fn labiia_example_status(app: AppHandle) -> Result<Value, String> {
    let m = manifest();
    let dir = folder(&app)?;
    Ok(json!({
        "packaged": packaged(&app, &m.base).is_some(),
        "folder": dir.to_string_lossy(),
        "copy": latest_copy(&dir, &m.base.copy),
        "media": { "published": !m.media.url.is_empty(), "size": m.media.size, "copy": latest_copy(&dir, &m.media.copy) }
    }))
}

/// The path to open. `edition` is "base" or "media"; `fresh` asks for a new
/// copy of the packaged one even when there already is one.
#[tauri::command]
pub async fn labiia_example_prepare(app: AppHandle, edition: String, fresh: bool) -> Result<String, String> {
    let m = manifest();
    let dir = folder(&app)?;
    let coders: Vec<PathBuf> = resource_folder(&app, "example").map(|at| m.coders.iter().map(|c| at.join(&c.file)).filter(|p| p.is_file()).collect()).unwrap_or_default();
    if edition == "media" {
        let copy = latest_copy(&dir, &m.media.copy).ok_or("example-missing")?;
        coders_beside(&coders, &dir);
        return Ok(ready(&copy));
    }
    if let Some(copy) = latest_copy(&dir, &m.base.copy).filter(|_| !fresh) {
        return Ok(ready(&copy));
    }
    let from = packaged(&app, &m.base).ok_or("example-missing")?;
    let copy = tauri::async_runtime::spawn_blocking(move || {
        let copy = new_copy(&from, &dir, &m.base.copy)?;
        coders_beside(&coders, &dir);
        Ok(copy)
    })
    .await.map_err(|e| format!("ocr-disk: {e}"))?;
    copy.map(|p| ready(&p)).map_err(super::ocr::disk_error)
}

/// Downloads the edition with videos and audio to Documents;
/// `labiia-example-progress` events say how far it is. One already there is
/// kept: the person may have worked on it.
#[tauri::command]
pub async fn labiia_example_download(app: AppHandle) -> Result<(), String> {
    let media = manifest().media;
    if media.url.is_empty() {
        return Err("example-unpublished".into());
    }
    let started = CANCELLED.load(Ordering::SeqCst);
    let _one = DOWNLOADING.lock().await;
    let dir = folder(&app)?;
    if latest_copy(&dir, &media.copy).is_some() {
        return Ok(());
    }
    let mut said = 0;
    download(
        &client()?,
        &media.url,
        &dir,
        &format!("{}.qdpx", media.copy),
        media.size,
        &media.sha256,
        || CANCELLED.load(Ordering::SeqCst) != started,
        |received| {
            if received - said >= media.size / 200 || received == media.size {
                said = received;
                let _ = app.emit("labiia-example-progress", json!({ "received": received, "total": media.size }));
            }
        },
    )
    .await
}

#[tauri::command]
pub fn labiia_example_cancel_download() {
    CANCELLED.fetch_add(1, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_copy_never_replaces_one_the_person_has() {
        let tmp = tempfile::tempdir().unwrap();
        let from = tmp.path().join("packaged.qdpx");
        std::fs::write(&from, b"as it was made").unwrap();
        let dir = tmp.path().join("Documentos é");

        assert_eq!(latest_copy(&dir, "Exemplo"), None);
        let first = new_copy(&from, &dir, "Exemplo").unwrap();
        std::fs::write(&first, b"with the person's work").unwrap();
        let second = new_copy(&from, &dir, "Exemplo").unwrap();

        assert_eq!(second, dir.join("Exemplo (2).qdpx"));
        assert_eq!(std::fs::read(&first).unwrap(), b"with the person's work");
        assert_eq!(std::fs::read(&second).unwrap(), b"as it was made");
    }

    #[test]
    fn the_other_coders_files_come_along_and_never_replace_one() {
        let tmp = tempfile::tempdir().unwrap();
        let (from, dir) = (tmp.path().join("pacote"), tmp.path().join("Documentos"));
        std::fs::create_dir_all(&from).unwrap();
        std::fs::create_dir_all(&dir).unwrap();
        let files: Vec<_> = ["Codificadora B.qdpx", "Codificadora C.qdpx"].map(|n| from.join(n)).into();
        for f in &files {
            std::fs::write(f, b"as it was made").unwrap();
        }
        std::fs::write(dir.join("Codificadora C.qdpx"), b"with the person's work").unwrap();
        coders_beside(&files, &dir);
        assert_eq!(std::fs::read(dir.join("Codificadora B.qdpx")).unwrap(), b"as it was made");
        assert_eq!(std::fs::read(dir.join("Codificadora C.qdpx")).unwrap(), b"with the person's work");
    }

    #[test]
    fn the_copy_worked_on_last_is_the_one_continued() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        for (name, age) in [("Exemplo.qdpx", 10), ("Exemplo (2).qdpx", 500), ("Exemplo com vídeos.qdpx", 0), ("Exemplo (minha).qdpx", 0), ("Outro.qdpx", 0)] {
            let file = std::fs::File::create(dir.join(name)).unwrap();
            file.set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(age)).unwrap();
        }
        assert_eq!(latest_copy(dir, "Exemplo"), Some(dir.join("Exemplo.qdpx")));
    }

    #[test]
    fn the_manifest_says_what_each_edition_is() {
        let m = manifest();
        for e in [&m.base, &m.media] {
            assert!(e.file.ends_with(".qdpx") && !e.copy.is_empty());
            assert!(e.url.is_empty() || (e.url.starts_with("https://") && e.size > 0 && e.sha256.len() == 64));
        }
        assert_eq!(m.coders.len(), 2);
        // The copies are told apart by name.
        assert_ne!(m.base.copy, m.media.copy);
    }
}
