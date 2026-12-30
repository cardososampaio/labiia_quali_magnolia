//! Text recognition: the language data, downloaded the first time a language
//! is used (after the researcher agrees), and the requests to the helper,
//! which reads the pages with Tesseract on this computer.
//!
//! The data comes from one fixed commit of Tesseract's `tessdata_fast`, and a
//! file is only kept when its size and SHA-256 are the ones written here. It
//! is downloaded to a `.part` file, continued from where it stopped if the
//! connection dropped, and renamed once it has been checked.

use super::helper::request;
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const BASE_URL: &str = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd/";

struct Language {
    code: &'static str,
    size: u64,
    sha256: &'static str,
}

const LANGUAGES: [Language; 3] = [
    Language { code: "por", size: 1_982_756, sha256: "c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb" },
    Language { code: "spa", size: 2_294_433, sha256: "6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464" },
    Language { code: "eng", size: 4_113_088, sha256: "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2" },
];

/// Raised by Cancel; a download stops when it changes.
pub(super) static CANCELLED: AtomicU64 = AtomicU64::new(0);
/// One download at a time: two would write the same `.part` file.
pub(super) static DOWNLOADING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn data_dir() -> PathBuf {
    crate::storage::user_data_dir().join("ocr").join("tessdata")
}

/// A piece at a time: the example project with videos is too large to hold in memory.
fn file_sha256(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut context = ring::digest::Context::new(&ring::digest::SHA256);
    let mut piece = vec![0u8; 1 << 20];
    loop {
        match file.read(&mut piece)? {
            0 => break,
            n => context.update(&piece[..n]),
        }
    }
    Ok(context.finish().as_ref().iter().map(|b| format!("{b:02x}")).collect())
}

pub(super) fn is_whole(path: &Path, size: u64, sha256: &str) -> bool {
    std::fs::metadata(path).is_ok_and(|m| m.len() == size) && file_sha256(path).is_ok_and(|h| h == sha256)
}

/// What went wrong writing to the disk, as the interface explains it: an
/// antivirus or folder protection in the way, a full disk, or anything else.
pub(super) fn disk_error(e: std::io::Error) -> String {
    let code = if cfg!(windows) { e.raw_os_error() } else { None };
    let kind = if matches!(e.kind(), std::io::ErrorKind::PermissionDenied) || matches!(code, Some(5 | 32 | 225)) {
        "ocr-blocked"
    } else if matches!(e.kind(), std::io::ErrorKind::StorageFull) || matches!(code, Some(39 | 112)) {
        "ocr-space"
    } else {
        "ocr-disk"
    };
    format!("{kind}: {e}")
}

fn network_error(e: impl std::fmt::Display) -> String {
    format!("ocr-network: {e}")
}

/// Brings `url` to `dir/name`, keeping it only if it has `size` bytes and the
/// SHA-256 given. A download that stops keeps what arrived for the next try.
pub(super) async fn download(
    client: &reqwest::Client,
    url: &str,
    dir: &Path,
    name: &str,
    size: u64,
    sha256: &str,
    cancelled: impl Fn() -> bool,
    mut progress: impl FnMut(u64),
) -> Result<(), String> {
    let target = dir.join(name);
    if is_whole(&target, size, sha256) {
        return Ok(());
    }
    std::fs::create_dir_all(dir).map_err(disk_error)?;
    let part = dir.join(format!("{name}.part"));
    let mut have = std::fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
    // All there but not renamed, or longer than the file ever is.
    if have >= size && !is_whole(&part, size, sha256) {
        std::fs::remove_file(&part).map_err(disk_error)?;
        have = 0;
    }
    if have < size {
        let mut ask = client.get(url);
        if have > 0 {
            ask = ask.header("Range", format!("bytes={have}-"));
        }
        let mut reply = ask.send().await.map_err(network_error)?;
        let status = reply.status().as_u16();
        let continues = have > 0
            && status == 206
            && reply
                .headers()
                .get("content-range")
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.starts_with(&format!("bytes {have}-")));
        if !continues {
            if status != 200 {
                // What is there can't be continued: the next try starts over.
                let _ = std::fs::remove_file(&part);
                return Err(network_error(format!("HTTP {status}")));
            }
            have = 0;
        }
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .append(continues)
            .truncate(!continues)
            .open(&part)
            .map_err(disk_error)?;
        progress(have);
        loop {
            if cancelled() {
                return Err("ocr-cancelled".into());
            }
            // A short wait at a time, so Cancel is heard on a stalled connection.
            let Ok(chunk) = tokio::time::timeout(Duration::from_millis(250), reply.chunk()).await else { continue };
            let Some(chunk) = chunk.map_err(network_error)? else { break };
            have += chunk.len() as u64;
            if have > size {
                drop(file);
                let _ = std::fs::remove_file(&part);
                return Err("ocr-hash".into());
            }
            file.write_all(&chunk).map_err(disk_error)?;
            progress(have);
        }
        file.flush().map_err(disk_error)?;
        if have < size {
            return Err(network_error("the download stopped before the end"));
        }
    }
    if !is_whole(&part, size, sha256) {
        // Nothing to continue from: it is not the file that was asked for.
        let unreadable = file_sha256(&part).err();
        if let Some(e) = unreadable {
            return Err(disk_error(e));
        }
        let _ = std::fs::remove_file(&part);
        return Err("ocr-hash".into());
    }
    std::fs::rename(&part, &target).map_err(disk_error)
}

pub(super) fn client() -> Result<reqwest::Client, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .user_agent(concat!("labiia_quali/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(network_error)
}

/// The languages the program can read, with their data's size and whether it
/// is already on this computer.
#[tauri::command]
pub async fn labiia_ocr_status() -> Result<Value, String> {
    let dir = data_dir();
    Ok(LANGUAGES
        .iter()
        .map(|l| json!({ "code": l.code, "size": l.size, "installed": is_whole(&dir.join(format!("{}.traineddata", l.code)), l.size, l.sha256) }))
        .collect())
}

/// Downloads one language's data; `labiia-ocr-download-progress` events say how far it is.
#[tauri::command]
pub async fn labiia_ocr_download(app: AppHandle, language: String) -> Result<(), String> {
    let l = LANGUAGES.iter().find(|l| l.code == language).ok_or("ocr-unknown-language")?;
    let started = CANCELLED.load(Ordering::SeqCst);
    let _one = DOWNLOADING.lock().await;
    let file = format!("{}.traineddata", l.code);
    let mut said = 0;
    download(
        &client()?,
        &format!("{BASE_URL}{file}"),
        &data_dir(),
        &file,
        l.size,
        l.sha256,
        || CANCELLED.load(Ordering::SeqCst) != started,
        |received| {
            // Every few per cent is enough for a progress bar.
            if received - said >= l.size / 50 || received == l.size {
                said = received;
                let _ = app.emit("labiia-ocr-download-progress", json!({ "language": l.code, "received": received, "total": l.size }));
            }
        },
    )
    .await
}

#[tauri::command]
pub fn labiia_ocr_cancel_download() {
    CANCELLED.fetch_add(1, Ordering::SeqCst);
}

/// Reads one page: `{ jobId, image (PNG, base64), languages, dpi }`.
/// `ocr-progress` events say how far the page is.
#[tauri::command]
pub async fn labiia_ocr_recognize(app: AppHandle, page: Value) -> Result<Value, String> {
    request(&app, "ocr.recognize", page).await
}

#[tauri::command]
pub async fn labiia_ocr_cancel(app: AppHandle, job_id: String) -> Result<Value, String> {
    super::ocr_extra::cancel(&job_id);
    request(&app, "ocr.cancel", json!({ "jobId": job_id })).await
}

/// Ends the recognition thread, which gives its memory back, as the second reader does.
#[tauri::command]
pub async fn labiia_ocr_release(app: AppHandle) -> Result<Value, String> {
    super::ocr_extra::release();
    request(&app, "ocr.release", Value::Null).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex_sha256(bytes: &[u8]) -> String {
        ring::digest::digest(&ring::digest::SHA256, bytes).as_ref().iter().map(|b| format!("{b:02x}")).collect()
    }

    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    const CONTENT: &[u8] = b"language data, long enough to be sent in two halves";

    /// How the next request is answered.
    #[derive(Clone, Copy)]
    enum Answer {
        /// The whole file, or the part asked for.
        Honest,
        /// The whole file, whatever was asked for.
        IgnoresRange,
        /// Announces the whole file and hangs up half way.
        HangsUp,
    }

    /// A server of CONTENT on this computer; `ranges` keeps the Range header of each request.
    fn server(answers: Vec<Answer>) -> (String, Arc<Mutex<Vec<Option<String>>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/por.traineddata", listener.local_addr().unwrap());
        let ranges = Arc::new(Mutex::new(Vec::new()));
        let seen = ranges.clone();
        std::thread::spawn(move || {
            for answer in answers {
                let Ok((mut stream, _)) = listener.accept() else { return };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut range = None;
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("range:") {
                        range = Some(v.trim().to_string());
                    }
                }
                seen.lock().unwrap().push(range.clone());
                let from = match answer {
                    Answer::Honest => range.and_then(|r| r.strip_prefix("bytes=")?.trim_end_matches('-').parse::<usize>().ok()),
                    _ => None,
                };
                let body = &CONTENT[from.unwrap_or(0)..];
                let head = match from {
                    Some(n) => format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {n}-{}/{}\r\n", CONTENT.len() - 1, CONTENT.len()),
                    None => "HTTP/1.1 200 OK\r\n".into(),
                };
                let _ = write!(stream, "{head}Content-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let sent = if matches!(answer, Answer::HangsUp) { &body[..body.len() / 2] } else { body };
                let _ = stream.write_all(sent);
                let _ = stream.flush();
            }
        });
        (url, ranges)
    }

    fn fetch(url: &str, dir: &Path, sha256: &str, cancelled: bool) -> Result<(), String> {
        let client = reqwest::Client::builder().no_proxy().connect_timeout(Duration::from_secs(5)).build().unwrap();
        tauri::async_runtime::block_on(download(&client, url, dir, "por.traineddata", CONTENT.len() as u64, sha256, || cancelled, |_| {}))
    }

    fn client_ready() {
        let _ = client();
    }

    fn files(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    #[test]
    fn a_file_with_another_hash_is_refused_and_not_kept() {
        client_ready();
        let dir = tempfile::tempdir().unwrap();
        let (url, _) = server(vec![Answer::Honest]);
        assert_eq!(fetch(&url, dir.path(), &hex_sha256(b"something else"), false), Err("ocr-hash".into()));
        assert!(files(dir.path()).is_empty());
    }

    #[test]
    fn a_download_that_stopped_is_continued_and_renamed_once_checked() {
        client_ready();
        let dir = tempfile::tempdir().unwrap();
        let (url, ranges) = server(vec![Answer::HangsUp, Answer::Honest]);
        let sha = hex_sha256(CONTENT);
        assert!(fetch(&url, dir.path(), &sha, false).unwrap_err().starts_with("ocr-network"));
        assert_eq!(files(dir.path()), ["por.traineddata.part"]);
        fetch(&url, dir.path(), &sha, false).unwrap();
        assert_eq!(files(dir.path()), ["por.traineddata"]);
        assert_eq!(std::fs::read(dir.path().join("por.traineddata")).unwrap(), CONTENT);
        assert_eq!(*ranges.lock().unwrap(), [None, Some(format!("bytes={}-", CONTENT.len() / 2))]);
    }

    #[test]
    fn a_server_that_sends_everything_again_does_not_get_it_appended() {
        client_ready();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("por.traineddata.part"), &CONTENT[..10]).unwrap();
        let (url, _) = server(vec![Answer::IgnoresRange]);
        fetch(&url, dir.path(), &hex_sha256(CONTENT), false).unwrap();
        assert_eq!(std::fs::read(dir.path().join("por.traineddata")).unwrap(), CONTENT);
    }

    #[test]
    fn a_file_already_whole_is_not_asked_for_again_so_it_works_without_a_network() {
        client_ready();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("por.traineddata"), CONTENT).unwrap();
        fetch("http://127.0.0.1:9/por.traineddata", dir.path(), &hex_sha256(CONTENT), false).unwrap();
    }

    #[test]
    fn without_a_network_it_says_so_and_keeps_what_had_arrived() {
        client_ready();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("por.traineddata.part"), &CONTENT[..10]).unwrap();
        // A port nothing listens on.
        let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let result = fetch(&format!("http://{free}/por.traineddata"), dir.path(), &hex_sha256(CONTENT), false);
        assert!(result.unwrap_err().starts_with("ocr-network"));
        assert_eq!(files(dir.path()), ["por.traineddata.part"]);
    }

    #[test]
    fn cancel_stops_the_download() {
        client_ready();
        let dir = tempfile::tempdir().unwrap();
        let (url, _) = server(vec![Answer::Honest]);
        assert_eq!(fetch(&url, dir.path(), &hex_sha256(CONTENT), true), Err("ocr-cancelled".into()));
        assert!(!dir.path().join("por.traineddata").exists());
    }

    #[test]
    fn a_folder_the_system_refuses_and_a_full_disk_are_told_apart() {
        use std::io::{Error, ErrorKind};
        assert!(disk_error(Error::from(ErrorKind::PermissionDenied)).starts_with("ocr-blocked"));
        assert!(disk_error(Error::from(ErrorKind::StorageFull)).starts_with("ocr-space"));
        if cfg!(windows) {
            assert!(disk_error(Error::from_raw_os_error(5)).starts_with("ocr-blocked"));
            assert!(disk_error(Error::from_raw_os_error(112)).starts_with("ocr-space"));
        }
    }
}
