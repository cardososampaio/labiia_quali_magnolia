//! Saving a table as Excel, Word or CSV: the Save dialog, and the file written
//! off the interface's thread. The files themselves are built in
//! `crates/labiia-tables`; the CSV text comes ready from the interface.

use crate::i18n::{self, t, t_with};
use labiia_tables::{Table, Warning, WriteProblem};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::{AppHandle, WebviewWindow};

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum TableFormat {
    Xlsx,
    Docx,
    Csv,
}

#[derive(Serialize)]
pub struct Exported {
    path: String,
    warnings: Vec<String>,
}

fn worded(warning: &Warning) -> String {
    let text = |key: &str, vars: &[(&str, &str)]| t_with(&format!("labiia.tables.{key}"), vars);
    match warning {
        Warning::CellsCut { count, row, column } => {
            text("cellsCut", &[("count", &count.to_string()), ("row", &row.to_string()), ("column", column)])
        }
        Warning::RowsLeftOut { count } => text("rowsLeftOut", &[("count", &count.to_string())]),
        Warning::ColumnsLeftOut { count, max } => {
            text("columnsLeftOut", &[("count", &count.to_string()), ("max", &max.to_string())])
        }
        Warning::LargeForWord { count } => text("largeForWord", &[("count", &count.to_string())]),
    }
}

fn write_error(path: &Path, problem: WriteProblem) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    match problem {
        WriteProblem::FileInUse => t_with("labiia.tables.fileInUse", &[("name", &name)]),
        WriteProblem::NoAccess => t_with("labiia.tables.noAccess", &[("name", &name)]),
        WriteProblem::Other(detail) => t_with("labiia.tables.writeFailed", &[("name", &name), ("detail", &detail)]),
    }
}

fn build(format: TableFormat, table: Option<Table>, csv: Option<String>) -> Result<(Vec<u8>, Vec<Warning>), String> {
    match (format, table, csv) {
        (TableFormat::Xlsx, Some(table), _) => labiia_tables::to_xlsx(&table).map_err(|e| e.to_string()),
        (TableFormat::Docx, Some(table), _) => {
            Ok(labiia_docx::in_language(&i18n::language(), || labiia_tables::to_docx(&table)))
        }
        (TableFormat::Csv, _, Some(csv)) => Ok((csv.into_bytes(), Vec::new())),
        _ => Err("nothing to export".to_string()),
    }
}

/// Asks where to save, then writes the table there. None if the person
/// cancels; the file is only built once there is somewhere to put it.
#[tauri::command]
pub async fn labiia_export_table(
    app: AppHandle,
    window: WebviewWindow,
    format: TableFormat,
    table: Option<Table>,
    csv: Option<String>,
    default_name: String,
) -> Result<Option<Exported>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (label, extension) = match format {
            TableFormat::Xlsx => ("Excel", "xlsx"),
            TableFormat::Docx => ("Word", "docx"),
            TableFormat::Csv => ("CSV", "csv"),
        };
        let name = labiia_tables::file_name(&default_name, extension);
        let Some(path) = crate::automation::export_path(&name).or_else(|| {
            crate::commands::save_dialog(&app, &window, &t("dialog.export"), &name, (label, &[extension]))
        }) else {
            return Ok(None);
        };
        let (bytes, warnings) = build(format, table, csv)?;
        labiia_tables::write(&path, &bytes).map_err(|problem| write_error(&path, problem))?;
        Ok(Some(Exported {
            path: path.to_string_lossy().into_owned(),
            warnings: warnings.iter().map(worded).collect(),
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}
