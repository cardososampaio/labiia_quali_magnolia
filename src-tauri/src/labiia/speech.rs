//! Automatic transcription: the speech models, downloaded when the researcher
//! chooses one, the recording handed over by the window, and the requests to
//! the helper, which reads it on this computer (src/helper/transcription).
//!
//! Every file comes from one fixed address and is only kept when its size and
//! SHA-256 are the ones written in `speech_models.rs`. A model counts as
//! installed when a mark says all of it was checked; hashing hundreds of
//! megabytes each time the window opens would make it wait.
//!
//! The recording is written as plain samples to a temporary file, because it
//! may be hours long, and is deleted as soon as it has been read.

use super::helper::request;
use super::ocr::{client, disk_error, download};
use super::speech_models::{COMMON, MODELS, Model, RETIRED};
use serde_json::{Value, json};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter};

/// Raised by Cancel; a download stops when it changes.
static CANCELLED: AtomicU64 = AtomicU64::new(0);
/// One download at a time: two would write the same `.part` file.
static DOWNLOADING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const MARK: &str = "complete.txt";

fn speech_dir() -> PathBuf {
    crate::storage::user_data_dir().join("transcription")
}

fn models_dir() -> PathBuf {
    speech_dir().join("models")
}

fn recordings_dir() -> PathBuf {
    speech_dir().join("recordings")
}

fn find(id: &str) -> Result<&'static Model, String> {
    MODELS.iter().find(|m| m.id == id).ok_or_else(|| "speech-unknown-model".into())
}

/// What the mark of a whole model says: another version of it doesn't count.
fn fingerprint(model: &Model) -> String {
    model.sources.iter().map(|s| s.sha256).collect::<Vec<_>>().join("\n")
}

fn is_installed(dir: &Path, model: &Model) -> bool {
    let folder = dir.join(model.id);
    std::fs::read_to_string(folder.join(MARK)).is_ok_and(|mark| mark == fingerprint(model))
        && model.sources.iter().flat_map(|s| s.files).all(|(_, name)| folder.join(name).is_file())
}

/// Takes the wanted files out of a download, which is only ever written under
/// the names in the catalogue.
fn unpack_any(url: &str, archive: &Path, folder: &Path, files: &[(&str, &str)]) -> Result<(), String> {
    if url.ends_with(".tar.bz2") { unpack(archive, folder, files) } else { ungzip(archive, &folder.join(files[0].1)) }
}

/// A `.gz` holds one file.
fn ungzip(archive: &Path, to: &Path) -> Result<(), String> {
    let part = to.with_extension("part");
    let mut from = flate2::read::GzDecoder::new(std::io::BufReader::new(std::fs::File::open(archive).map_err(disk_error)?));
    let mut out = std::fs::File::create(&part).map_err(disk_error)?;
    std::io::copy(&mut from, &mut out).map_err(disk_error)?;
    out.flush().map_err(disk_error)?;
    drop(out);
    std::fs::rename(&part, to).map_err(disk_error)
}

/// The files of a `.tar.bz2`.
fn unpack(archive: &Path, folder: &Path, files: &[(&str, &str)]) -> Result<(), String> {
    let file = std::fs::File::open(archive).map_err(disk_error)?;
    let mut tar = tar::Archive::new(bzip2::read::BzDecoder::new(std::io::BufReader::new(file)));
    let mut found = 0;
    for entry in tar.entries().map_err(disk_error)? {
        let mut entry = entry.map_err(disk_error)?;
        let inside = entry.path().map_err(disk_error)?.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let Some((_, name)) = files.iter().find(|(from, _)| *from == inside) else { continue };
        let part = folder.join(format!("{name}.part"));
        let mut out = std::fs::File::create(&part).map_err(disk_error)?;
        std::io::copy(&mut entry, &mut out).map_err(disk_error)?;
        out.flush().map_err(disk_error)?;
        drop(out);
        std::fs::rename(&part, folder.join(name)).map_err(disk_error)?;
        found += 1;
    }
    if found == files.len() { Ok(()) } else { Err("ocr-hash".into()) }
}

/// Brings all of a model, going on from what is already there.
async fn install(client: &reqwest::Client, dir: &Path, model: &Model, cancelled: impl Fn() -> bool + Copy, mut progress: impl FnMut(u64)) -> Result<(), String> {
    if is_installed(dir, model) {
        return Ok(());
    }
    let folder = dir.join(model.id);
    std::fs::create_dir_all(&folder).map_err(disk_error)?;
    let mut before = 0;
    for source in model.sources {
        // A single file is saved under its own name; an archive, under one that says so.
        let name = if source.archive { "download.archive" } else { source.files[0].1 };
        download(client, source.url, &folder, name, source.size, source.sha256, cancelled, |received| progress(before + received)).await?;
        if source.archive {
            let (url, archive, into, files) = (source.url, folder.join(name), folder.clone(), source.files);
            tauri::async_runtime::spawn_blocking(move || {
                unpack_any(url, &archive, &into, files)?;
                std::fs::remove_file(&archive).map_err(disk_error)
            })
            .await
            .map_err(|e| e.to_string())??;
        }
        before += source.size;
        progress(before);
    }
    std::fs::write(folder.join(MARK), fingerprint(model)).map_err(disk_error)
}

fn size_of(model: &Model) -> u64 {
    model.sources.iter().map(|s| s.size).sum()
}

/// The models, whether each is on this computer and how much is left to
/// download for it, and what this computer has to run them.
#[tauri::command]
pub async fn labiia_speech_status(app: AppHandle) -> Result<Value, String> {
    let dir = models_dir();
    let common = if is_installed(&dir, &COMMON) { 0 } else { size_of(&COMMON) };
    let models: Vec<Value> = MODELS
        .iter()
        .map(|m| {
            let installed = common == 0 && is_installed(&dir, m);
            let missing = common + if is_installed(&dir, m) { 0 } else { size_of(m) };
            json!({ "id": m.id, "size": size_of(m), "download": missing, "installed": installed })
        })
        .collect();
    let _ = std::fs::create_dir_all(&dir);
    let computer = request(&app, "transcription.computer", json!({ "folder": dir.to_string_lossy() })).await.unwrap_or(Value::Null);
    Ok(json!({ "models": models, "computer": computer }))
}

/// Downloads a model and what every model needs; `labiia-speech-download-progress` events say how far it is.
#[tauri::command]
pub async fn labiia_speech_download(app: AppHandle, model: String) -> Result<(), String> {
    let model = find(&model)?;
    let started = CANCELLED.load(Ordering::SeqCst);
    let _one = DOWNLOADING.lock().await;
    let dir = models_dir();
    let wanted: Vec<&Model> = [&COMMON, model].into_iter().filter(|m| !is_installed(&dir, m)).collect();
    let total: u64 = wanted.iter().map(|m| size_of(m)).sum();
    let client = client()?;
    let mut before = 0;
    let mut said = 0;
    for part in wanted {
        install(&client, &dir, part, || CANCELLED.load(Ordering::SeqCst) != started, |received| {
            let received = before + received;
            if received >= said + total / 200 || received == total {
                said = received;
                let _ = app.emit("labiia-speech-download-progress", json!({ "model": model.id, "received": received, "total": total }));
            }
        })
        .await?;
        before += size_of(part);
    }
    if model.kind == "tinyasr" {
        remove_retired(&dir);
    }
    Ok(())
}

/// The small models of earlier versions, which nothing opens any more: up to
/// 290 MB nobody could remove from the window. One that stays does no harm.
fn remove_retired(dir: &Path) {
    for id in RETIRED {
        let _ = std::fs::remove_dir_all(dir.join(id));
    }
}

#[tauri::command]
pub fn labiia_speech_cancel_download() {
    CANCELLED.fetch_add(1, Ordering::SeqCst);
}

/// Deletes a model from this computer; it can be downloaded again.
#[tauri::command]
pub async fn labiia_speech_remove(model: String) -> Result<(), String> {
    let model = find(&model)?;
    let _one = DOWNLOADING.lock().await;
    match std::fs::remove_dir_all(models_dir().join(model.id)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(disk_error(e)),
        _ => Ok(()),
    }
}

/// The recording's file. The id comes from the window and becomes a file name.
fn recording(dir: &Path, job_id: &str) -> Result<PathBuf, String> {
    let plain = !job_id.is_empty() && job_id.len() <= 64 && job_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if plain { Ok(dir.join(format!("{job_id}.pcm"))) } else { Err("speech-job".into()) }
}

/// Adds samples to a recording. `start` begins it, which also deletes any
/// recording left behind by a program that was closed in the middle.
fn append(dir: &Path, job_id: &str, start: bool, samples: &[u8]) -> Result<(), String> {
    let path = recording(dir, job_id)?;
    if start {
        clear(dir)?;
        std::fs::create_dir_all(dir).map_err(disk_error)?;
    }
    let mut file = std::fs::OpenOptions::new().create(start).append(true).open(path).map_err(disk_error)?;
    file.write_all(samples).map_err(disk_error)
}

fn clear(dir: &Path) -> Result<(), String> {
    match std::fs::remove_dir_all(dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(disk_error(e)),
        _ => Ok(()),
    }
}

/// The next stretch of the recording, 16-bit mono at 16 kHz, as the raw body;
/// `x-job` says whose it is and `x-start: 1` marks the first.
#[tauri::command]
pub async fn labiia_speech_audio(request: Request<'_>) -> Result<(), String> {
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
    let (job, start) = (header("x-job"), header("x-start") == "1");
    let InvokeBody::Raw(samples) = request.body() else { return Err("speech-job".into()) };
    let samples = samples.clone();
    tauri::async_runtime::spawn_blocking(move || append(&recordings_dir(), &job, start, &samples)).await.map_err(|e| e.to_string())?
}

/// Reads the recording sent with `labiia_speech_audio`:
/// `{ jobId, model, language, speakers }`. `labiia-transcription-progress`
/// events say how far it is. The recording is deleted whatever happens.
#[tauri::command]
pub async fn labiia_speech_run(app: AppHandle, job: Value) -> Result<Value, String> {
    let text = |key: &str| job.get(key).and_then(Value::as_str).unwrap_or_default();
    let audio = recording(&recordings_dir(), text("jobId"))?;
    let run = async {
        let model = find(text("model"))?;
        let dir = models_dir();
        if !is_installed(&dir, model) || !is_installed(&dir, &COMMON) {
            return Err("speech-no-model".to_string());
        }
        if !["pt", "es", "en"].contains(&text("language")) {
            return Err("speech-language".into());
        }
        let speakers = match job.get("speakers") {
            Some(v) if v.as_u64().is_some_and(|n| (1..=20).contains(&n)) || v == "auto" => v.clone(),
            _ => json!("none"),
        };
        let _awake = super::awake::Awake::hold("labiia_quali: transcription");
        request(
            &app,
            "transcription.run",
            json!({
                "jobId": text("jobId"), "modelsDir": dir.to_string_lossy(), "audio": audio.to_string_lossy(),
                "folder": model.id, "kind": model.kind, "language": text("language"), "speakers": speakers,
            }),
        )
        .await
    };
    let result = run.await;
    let _ = std::fs::remove_file(&audio);
    // The window explains the failure in general; what exactly happened goes to the diagnostics report.
    if let Err(e) = &result {
        if !e.contains("speech-cancelled") {
            log::error!("transcription with {} failed: {e}", text("model"));
        }
    }
    result
}

/// Stops a transcription and deletes its recording.
#[tauri::command]
pub async fn labiia_speech_cancel(app: AppHandle, job_id: String) -> Result<(), String> {
    let audio = recording(&recordings_dir(), &job_id)?;
    let stopped = if super::helper::is_running() {
        request(&app, "transcription.cancel", json!({ "jobId": job_id })).await.map(|_| ())
    } else {
        Ok(())
    };
    // Even when the helper doesn't answer: nobody's interview stays behind.
    let _ = std::fs::remove_file(audio);
    stopped
}

/// Deletes recordings left by a program that ended in the middle of a transcription.
pub fn clear_recordings() {
    let _ = clear(&recordings_dir());
}

#[cfg(test)]
mod tests {
    use super::super::speech_models::Source;
    use super::*;

    #[test]
    fn a_recording_grows_piece_by_piece_and_starting_clears_what_was_left() {
        let dir = tempfile::tempdir().unwrap();
        let dir = dir.path().join("recordings");
        append(&dir, "old", true, &[9, 9]).unwrap();
        append(&dir, "new", true, &[1, 2]).unwrap();
        append(&dir, "new", false, &[3, 4]).unwrap();
        assert!(!dir.join("old.pcm").exists());
        assert_eq!(std::fs::read(dir.join("new.pcm")).unwrap(), [1, 2, 3, 4]);
        // A stretch of a recording that never started, or was cancelled, makes no file.
        assert!(append(&dir, "gone", false, &[1]).is_err());
        assert!(!dir.join("gone.pcm").exists());
    }

    #[test]
    fn a_job_id_never_leaves_the_folder() {
        for bad in ["", "../x", "a/b", "a\\b", "C:x", "ç"] {
            assert!(recording(Path::new("r"), bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_model_counts_only_when_all_of_it_was_checked() {
        static SOURCES: [Source; 1] = [Source { url: "", size: 1, sha256: "abc", archive: false, files: &[("a", "tokens.txt")] }];
        let model = Model { id: "m", kind: "nemo-ctc", sources: &SOURCES };
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("m")).unwrap();
        std::fs::write(dir.path().join("m/tokens.txt"), "x").unwrap();
        assert!(!is_installed(dir.path(), &model));
        std::fs::write(dir.path().join("m").join(MARK), "another version").unwrap();
        assert!(!is_installed(dir.path(), &model));
        std::fs::write(dir.path().join("m").join(MARK), fingerprint(&model)).unwrap();
        assert!(is_installed(dir.path(), &model));
        std::fs::remove_file(dir.path().join("m/tokens.txt")).unwrap();
        assert!(!is_installed(dir.path(), &model));
    }

    #[test]
    fn an_archive_gives_only_the_wanted_files_under_the_names_in_the_catalogue() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("a.tar.bz2");
        let mut tar = tar::Builder::new(bzip2::write::BzEncoder::new(std::fs::File::create(&archive).unwrap(), bzip2::Compression::fast()));
        for (path, content) in [("model/encoder.int8.onnx", "E"), ("model/tokens.txt", "T"), ("model/test_wavs/a.wav", "W")] {
            let mut header = tar::Header::new_gnu();
            header.set_size(content.len() as u64);
            header.set_mode(0o644);
            tar.append_data(&mut header, path, content.as_bytes()).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap();
        let out = tempfile::tempdir().unwrap();
        unpack(&archive, out.path(), &[("encoder.int8.onnx", "encoder.onnx"), ("tokens.txt", "tokens.txt")]).unwrap();
        assert_eq!(std::fs::read_to_string(out.path().join("encoder.onnx")).unwrap(), "E");
        assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), 2);
        assert!(unpack(&archive, out.path(), &[("missing.onnx", "x.onnx")]).is_err());
    }

    #[test]
    fn a_gzipped_model_is_saved_under_the_name_in_the_catalogue() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("download.archive");
        let mut gz = flate2::write::GzEncoder::new(std::fs::File::create(&archive).unwrap(), flate2::Compression::fast());
        gz.write_all(b"model").unwrap();
        gz.finish().unwrap();
        let files = [("a.tzf", "model.tzf")];
        unpack_any("https://x/a.tzf.gz", &archive, dir.path(), &files).unwrap();
        assert_eq!(std::fs::read(dir.path().join("model.tzf")).unwrap(), b"model");
        std::fs::write(&archive, "not gzip").unwrap();
        assert!(unpack_any("https://x/a.tzf.gz", &archive, dir.path(), &files).is_err());
        assert_eq!(std::fs::read(dir.path().join("model.tzf")).unwrap(), b"model", "a bad download never replaces the model");
    }

    #[test]
    fn the_replaced_small_models_go_and_the_others_stay() {
        let dir = tempfile::tempdir().unwrap();
        for id in ["pt-small", "es-small", "en-small", "pt-large", "multi-small", "common"] {
            std::fs::create_dir(dir.path().join(id)).unwrap();
        }
        remove_retired(dir.path());
        let mut left: Vec<_> = std::fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["common", "multi-small", "pt-large"]);
        assert!(MODELS.iter().all(|m| !RETIRED.contains(&m.id)));
    }

    #[test]
    fn the_catalogue_is_whole() {
        let mut ids = std::collections::HashSet::new();
        for m in MODELS.iter().chain([&COMMON]) {
            // Ids are folder names the speech library must be able to open.
            assert!(ids.insert(m.id) && m.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'), "{}", m.id);
            for s in m.sources {
                assert!(s.url.starts_with("https://") && s.size > 0 && s.sha256.len() == 64 && !s.files.is_empty(), "{}", s.url);
                assert!(s.archive || s.files.len() == 1, "{}", s.url);
            }
        }
    }
}
