//! Saving a corpus in IRaMuTeQ's format. The text comes ready from the
//! interface and is written as UTF-8 without a byte-order mark: IRaMuTeQ
//! would not see the first `****` behind one.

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
