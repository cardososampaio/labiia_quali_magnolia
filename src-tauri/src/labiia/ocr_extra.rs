//! The second text reader, for difficult pages: its two models, which the
//! researcher downloads only if they want it and can delete, and the reading
//! itself (crates/labiia-ocr), on this computer.
//!
//! The models are PP-OCRv5's (PaddleOCR, Apache-2.0): one finds the lines of a
//! page, the other reads letters of the Latin alphabet. Each file comes from
//! one of the addresses written here and is only kept when its size and
//! SHA-256 are the ones expected, whichever address answered.

use super::ocr::{CANCELLED, DOWNLOADING, client, disk_error, download, is_whole};
use base64::Engine as _;
use labiia_ocr::{Page, Paragraphs, Reader, merge};
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

struct File {
    name: &'static str,
    size: u64,
    sha256: &'static str,
    urls: &'static [&'static str],
}

const FIND: File = File {
    name: "find.onnx",
    size: 4_826_518,
    sha256: "a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d",
    urls: &["https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d/inference.onnx"],
};
/// RapidOCR's conversion, from its own address; the second is a copy of the same file.
const READ: File = File {
    name: "read.onnx",
    size: 7_904_513,
    sha256: "b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a",
    urls: &[
        "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/rec/latin_PP-OCRv5_rec_mobile.onnx",
        "https://huggingface.co/ml-resources/RapidOCR/resolve/9e3e86b140e395f7cc8fd546e809def4c7a45ff4/onnx/PP-OCRv5/rec/latin_PP-OCRv5_rec_mobile.onnx",
    ],
};
const FILES: [&File; 2] = [&FIND, &READ];
const SIZE: u64 = FIND.size + READ.size;

/// Kept open between the pages of one recognition; the interface releases it at the end.
static READER: Mutex<Option<Arc<Reader>>> = Mutex::new(None);
/// The recognition the person last cancelled.
static STOPPED: Mutex<String> = Mutex::new(String::new());

fn dir() -> PathBuf {
    crate::storage::user_data_dir().join("ocr").join("paddle")
}

fn installed() -> bool {
    let dir = dir();
    FILES.iter().all(|f| is_whole(&dir.join(f.name), f.size, f.sha256))
}

fn status() -> Value {
    json!({ "size": SIZE, "installed": installed() })
}

fn drop_reader() {
    if let Ok(mut reader) = READER.lock() {
        *reader = None;
    }
}

/// Cancel, for this reader: called with the recognition's id.
pub(super) fn cancel(job_id: &str) {
    if let Ok(mut stopped) = STOPPED.lock() {
        *stopped = job_id.to_string();
    }
}

/// Gives the models' memory back.
pub(super) fn release() {
    drop_reader();
}

/// What the reader takes to download, and whether it is on this computer.
#[tauri::command]
pub async fn labiia_ocr_extra_status() -> Value {
    status()
}

/// Downloads the reader; `labiia-ocr-extra-download-progress` events say how far it is.
#[tauri::command]
pub async fn labiia_ocr_extra_download(app: AppHandle) -> Result<Value, String> {
    let started = CANCELLED.load(Ordering::SeqCst);
    let _one = DOWNLOADING.lock().await;
    let client = client()?;
    let mut before = 0;
    let mut said = 0;
    for file in FILES {
        let mut result = Ok(());
        for url in file.urls {
            result = download(
                &client,
                url,
                &dir(),
                file.name,
                file.size,
                file.sha256,
                || CANCELLED.load(Ordering::SeqCst) != started,
                |received| {
                    let received = before + received;
                    if received.abs_diff(said) >= SIZE / 50 || received == SIZE {
                        said = received;
                        let _ = app.emit("labiia-ocr-extra-download-progress", json!({ "received": received, "total": SIZE }));
                    }
                },
            )
            .await;
            // Another address helps when this one doesn't answer or sends something else.
            match &result {
                Err(e) if e.starts_with("ocr-network") || e.starts_with("ocr-hash") => {}
                _ => break,
            }
        }
        result?;
        before += file.size;
    }
    Ok(status())
}

/// Deletes the reader from this computer. Texts already recognised stay as they are.
#[tauri::command]
pub async fn labiia_ocr_extra_remove() -> Result<Value, String> {
    let _one = DOWNLOADING.lock().await;
    drop_reader();
    match std::fs::remove_dir_all(dir()) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(disk_error(e)),
        _ => Ok(status()),
    }
}

fn reader() -> Result<Arc<Reader>, String> {
    let mut open = READER.lock().map_err(|_| "ocr-engine")?;
    if let Some(reader) = &*open {
        return Ok(reader.clone());
    }
    if !installed() {
        return Err("ocr-extra-missing".into());
    }
    // Two threads are left for the rest of the computer.
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get().saturating_sub(2).clamp(1, 6));
    let reader = Arc::new(Reader::open(&dir().join(FIND.name), &dir().join(READ.name), threads).map_err(|e| e.code())?);
    *open = Some(reader.clone());
    Ok(reader)
}

/// Runs `work` on a page, away from the threads that keep the window alive.
async fn on_page<T: Send + 'static>(
    job_id: String,
    image: String,
    work: impl FnOnce(&Reader, &Page, &(dyn Fn() -> bool + Sync)) -> Result<T, labiia_ocr::Error> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cancelled = || STOPPED.lock().is_ok_and(|stopped| *stopped == job_id);
        if cancelled() {
            return Err("ocr-cancelled".into());
        }
        let png = base64::engine::general_purpose::STANDARD.decode(image).map_err(|_| "ocr-image")?;
        let page = Page::from_png(&png).map_err(|e| e.code())?;
        work(&*reader()?, &page, &cancelled).map_err(|e| e.code().to_string())
    })
    .await
    .map_err(|e| format!("ocr-engine: {e}"))?
}

/// How to turn a page for its lines to run level from left to right:
/// `{ quarters, degrees }`, both clockwise.
#[tauri::command]
pub async fn labiia_ocr_extra_turn(job_id: String, image: String) -> Result<Value, String> {
    on_page(job_id, image, |reader, page, cancelled| reader.turn(page, cancelled)).await.map(|turn| json!(turn))
}

/// Reads an upright page and joins what Tesseract read of it.
#[tauri::command]
pub async fn labiia_ocr_extra_read(job_id: String, image: String, paragraphs: Paragraphs) -> Result<Value, String> {
    on_page(job_id, image, |reader, page, cancelled| reader.read(page, cancelled))
        .await
        .map(|words| json!({ "paragraphs": merge(paragraphs, words) }))
}
