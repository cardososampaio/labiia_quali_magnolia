//! Spreadsheets and IRaMuTeQ corpora for the tabular import. The file's bytes
//! stay here while the import assistant is open, which reads them again each
//! time a reading option changes.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use labiia_sheets::{Error, Options, Table};
use magnolia_core::message::tr;

type Files = HashMap<String, (String, Arc<Vec<u8>>)>;

static FILES: LazyLock<Mutex<Files>> = LazyLock::new(Mutex::default);

/// Extensions the assistant reads. A `.txt` goes to it only when it is a
/// corpus.
pub const EXTENSIONS: [&str; 5] = ["csv", "tsv", "xlsx", "xls", "ods"];

pub fn is_tabular(extension: &str, bytes: &[u8]) -> bool {
    EXTENSIONS.contains(&extension) || (extension == "txt" && labiia_sheets::is_iramuteq(bytes))
}

/// Keeps a file for the assistant and returns what to ask for it by.
pub fn keep(extension: &str, bytes: Vec<u8>) -> String {
    let token = magnolia_core::util::new_guid();
    FILES.lock().unwrap().insert(token.clone(), (extension.to_string(), Arc::new(bytes)));
    token
}

/// What the file holds as text, for whoever takes a file without the
/// assistant: a text as it was written, a workbook as its first sheet in CSV.
pub fn as_text(extension: &str, bytes: &[u8]) -> Result<String, String> {
    if matches!(extension, "csv" | "tsv" | "txt") {
        return Ok(crate::labiia::text_encoding::decode_text(bytes));
    }
    labiia_sheets::read(bytes, extension, &Options::default())
        .map(|t| labiia_sheets::to_csv(&t.rows))
        .map_err(message)
}

fn message(e: Error) -> String {
    match e {
        Error::Workbook(detail) => tr(
            "readSpreadsheet",
            "This spreadsheet is damaged or isn’t really an Excel file. Try opening it in Excel and saving it again as .xlsx.",
            &[("detail", &detail)],
        ),
        Error::NoSheets => tr("xlsxNoWorksheets", "This spreadsheet has no sheets to import.", &[]),
    }
}

#[tauri::command]
pub async fn labiia_sheet_read(token: String, options: Options) -> Result<Table, String> {
    let (extension, bytes) = FILES
        .lock()
        .unwrap()
        .get(&token)
        .cloned()
        .ok_or_else(|| crate::i18n::t("import.unreadable"))?;
    tauri::async_runtime::spawn_blocking(move || labiia_sheets::read(&bytes, &extension, &options).map_err(message))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn labiia_sheet_release(token: String) {
    FILES.lock().unwrap().remove(&token);
}
