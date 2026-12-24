//! Spreadsheets as a grid of texts, for the tabular import: CSV and TSV with
//! the delimiter and the encoding found from the file, XLSX, XLS and ODS with
//! the choice of sheet, and IRaMuTeQ corpora.
//!
//! Every cell is what a person would read: dates in ISO form with the whole
//! year, numbers with all their decimals and no ".0" added, percentages with
//! the sign. Empty rows and columns at the end are dropped and every row has
//! the same width.

mod delimited;
mod iramuteq;
mod workbook;

use serde::{Deserialize, Serialize};

pub use delimited::{decode, to_csv};
pub use iramuteq::is_iramuteq;

/// What the researcher chose; anything left out is found from the file.
#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Options {
    /// ",", ";", "\t" or "|".
    pub delimiter: Option<String>,
    /// "utf-8", "utf-16le", "utf-16be" or "windows-1252".
    pub encoding: Option<String>,
    /// The position of the sheet in the workbook.
    pub sheet: Option<usize>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Table {
    /// "delimited", "workbook" or "iramuteq".
    pub kind: &'static str,
    /// The header rows included: how many there are is the reader's choice.
    pub rows: Vec<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delimiter: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoding: Option<String>,
    pub sheets: Vec<String>,
    pub sheet: usize,
    /// IRaMuTeQ only: the column with the texts, whose header is left empty
    /// for the interface to name.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_column: Option<usize>,
    /// IRaMuTeQ only, when the corpus has thematics: the column with them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theme_column: Option<usize>,
}

#[derive(Debug)]
pub enum Error {
    /// The workbook is damaged or isn't one.
    Workbook(String),
    NoSheets,
}

/// Reads a file by its extension (without the dot). A `.txt` is a corpus when
/// it starts like one, and delimited text otherwise.
pub fn read(bytes: &[u8], extension: &str, options: &Options) -> Result<Table, Error> {
    let extension = extension.to_ascii_lowercase();
    let mut table = match extension.as_str() {
        "xlsx" | "xlsm" | "xls" | "ods" => workbook::read(bytes, options)?,
        "txt" if is_iramuteq(bytes) => iramuteq::read(bytes, options),
        _ => delimited::read(bytes, &extension, options),
    };
    square(&mut table.rows);
    Ok(table)
}

fn blank(cell: &str) -> bool {
    cell.trim().is_empty()
}

/// Drops the empty rows and columns at the end and gives every row the same
/// width.
fn square(rows: &mut Vec<Vec<String>>) {
    while rows.last().is_some_and(|r| r.iter().all(|c| blank(c))) {
        rows.pop();
    }
    let width = rows
        .iter()
        .map(|r| r.iter().rposition(|c| !blank(c)).map_or(0, |i| i + 1))
        .max()
        .unwrap_or(0);
    for row in rows {
        row.resize(width, String::new());
    }
}
