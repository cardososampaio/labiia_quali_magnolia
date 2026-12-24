//! Saving files whose text comes ready from the interface: a corpus in
//! IRaMuTeQ's format, and a transparency report (a page or its annotations).
//! Written as UTF-8 without a byte-order mark: IRaMuTeQ would not see the
//! first `****` behind one.

use crate::i18n::t;
use tauri::{AppHandle, WebviewWindow};

/// Asks where to save and writes the file. `None` when the person cancels.
#[tauri::command]
pub async fn labiia_export_corpus(
    app: AppHandle,
    window: WebviewWindow,
    content: String,
    default_name: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let name = labiia_tables::file_name(&default_name, "txt");
        let Some(path) = crate::automation::export_path(&name).or_else(|| {
            crate::commands::save_dialog(&app, &window, &t("dialog.export"), &name, ("TXT", &["txt"]))
        }) else {
            return Ok(None);
        };
        std::fs::write(&path, content).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Asks where to save a transparency report. `format` is "html" for the page
/// or "jsonld" for its W3C annotations. `None` when the person cancels.
#[tauri::command]
pub async fn labiia_export_document(
    app: AppHandle,
    window: WebviewWindow,
    content: String,
    default_name: String,
    format: String,
) -> Result<Option<String>, String> {
    let (extension, label): (&'static str, &'static str) = match format.as_str() {
        "html" => ("html", "HTML"),
        "jsonld" => ("jsonld", "JSON-LD"),
        _ => return Err(format!("unknown format: {format}")),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let name = labiia_tables::file_name(&default_name, extension);
        let Some(path) = crate::automation::export_path(&name).or_else(|| {
            crate::commands::save_dialog(&app, &window, &t("dialog.export"), &name, (label, &[extension]))
        }) else {
            return Ok(None);
        };
        std::fs::write(&path, content).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}
