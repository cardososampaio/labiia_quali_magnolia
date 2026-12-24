//! A table saved as an Excel workbook or a Word document, from the columns and
//! rows the interface describes.
//!
//! Every text goes into Excel as text, never as a formula or a link: what
//! people wrote may start with `=`, `+`, `-` or `@`. What a format cannot
//! hold is cut, and reported back as a [`Warning`] rather than lost silently.
//! Characters XML does not allow are left out, so the file always opens.

use chrono::{DateTime, Local, NaiveDate, NaiveDateTime, Timelike, Datelike};
use rust_xlsxwriter::{DocProperties, ExcelDateTime, Format, FormatAlign, Workbook, XlsxError};
use serde::Deserialize;
use std::io;
use std::path::Path;

/// Most UTF-16 units one Excel cell holds.
pub const MAX_CELL_UNITS: usize = 32_767;
/// Most rows of an Excel sheet, the header included.
pub const MAX_EXCEL_ROWS: usize = 1_048_576;
/// Most columns of an Excel sheet.
pub const MAX_EXCEL_COLUMNS: usize = 16_384;
/// Word still opens longer tables, only slowly.
pub const LARGE_WORD_ROWS: usize = 5_000;

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Text,
    Number,
    Date,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Column {
    pub header: String,
    pub kind: Kind,
    /// Long text, wrapped in the cell.
    #[serde(default)]
    pub long: Option<bool>,
    /// Width on screen, in pixels.
    #[serde(default)]
    pub width: Option<f64>,
}

impl Column {
    fn is_long(&self) -> bool {
        self.long.unwrap_or(false)
    }
}

#[derive(Deserialize, Clone, Debug)]
#[serde(untagged)]
pub enum Cell {
    Number(f64),
    Text(String),
}

#[derive(Deserialize, Clone, Debug)]
pub struct Table {
    pub title: String,
    pub columns: Vec<Column>,
    /// One value per column; `None` is an empty cell.
    pub rows: Vec<Vec<Option<Cell>>>,
}

/// What did not fit; the interface words it for the person.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Warning {
    /// Cells longer than Excel allows, cut. `row` and `column` locate the
    /// first one, as Excel numbers and names them.
    CellsCut { count: usize, row: usize, column: String },
    RowsLeftOut { count: usize },
    ColumnsLeftOut { count: usize, max: usize },
    /// Nothing is lost, but Word will be slow with it.
    LargeForWord { count: usize },
}

/// A text without the characters XML 1.0 does not allow, with `\n` line breaks.
fn clean(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\r' => {
                if chars.peek() != Some(&'\n') {
                    out.push('\n');
                }
            }
            '\t' | '\n' => out.push(c),
            '\u{20}'..='\u{D7FF}' | '\u{E000}'..='\u{FFFD}' | '\u{10000}'.. => out.push(c),
            _ => {}
        }
    }
    out
}

/// Cuts `text` to what fits a cell, never inside a character. True if it cut.
fn cut_to_cell(text: &mut String) -> bool {
    // UTF-16 never needs more units than UTF-8 needs bytes.
    if text.len() <= MAX_CELL_UNITS {
        return false;
    }
    let mut units = 0;
    for (at, c) in text.char_indices() {
        units += c.len_utf16();
        if units > MAX_CELL_UNITS {
            text.truncate(at);
            return true;
        }
    }
    false
}

/// The title as a sheet name Excel accepts.
pub fn sheet_name(title: &str) -> String {
    let spaced: String = clean(title)
        .chars()
        .map(|c| if c.is_control() || "[]:*?/\\".contains(c) { ' ' } else { c })
        .collect();
    let joined = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut units = 0;
    let short: String = joined
        .chars()
        .take_while(|c| {
            units += c.len_utf16();
            units <= 31
        })
        .collect();
    let name = short.trim_matches(|c: char| c == '\'' || c.is_whitespace());
    if name.is_empty() {
        "Sheet1".to_string()
    } else if name.eq_ignore_ascii_case("history") {
        // Excel keeps this one for itself.
        format!("{name}_")
    } else {
        name.to_string()
    }
}

/// A file name from a title or a suggestion, ending in `.extension`.
pub fn file_name(suggested: &str, extension: &str) -> String {
    let spaced: String = suggested
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c })
        .collect();
    let joined = spaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let suffix = format!(".{extension}");
    let stem = match joined.len().checked_sub(suffix.len()) {
        Some(at) if joined.is_char_boundary(at) && joined[at..].eq_ignore_ascii_case(&suffix) => &joined[..at],
        _ => &joined,
    };
    let short: String = stem.chars().take(120).collect();
    let stem = short.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let stem = if stem.is_empty() { "labiia_quali" } else { stem };
    format!("{stem}{suffix}")
}

/// A complete ISO date, or date and time, that Excel can hold; the flag says
/// whether it has a time. "2026-03" and "2026" are not days, so they stay
/// text. A time with a zone is shown in this computer's time, as on screen.
fn date(text: &str) -> Option<(NaiveDateTime, bool)> {
    let bytes = text.as_bytes();
    let shaped = bytes.len() >= 10
        && bytes[..10].iter().enumerate().all(|(i, b)| if i == 4 || i == 7 { *b == b'-' } else { b.is_ascii_digit() });
    if !shaped {
        return None;
    }
    let (at, timed) = if bytes.len() == 10 {
        (NaiveDate::parse_from_str(text, "%Y-%m-%d").ok()?.and_hms_opt(0, 0, 0)?, false)
    } else if let Ok(zoned) = DateTime::parse_from_rfc3339(text) {
        (zoned.with_timezone(&Local).naive_local(), true)
    } else {
        let plain = ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%d %H:%M:%S%.f", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M"];
        (plain.iter().find_map(|f| NaiveDateTime::parse_from_str(text, f).ok())?, true)
    };
    (1900..=9999).contains(&at.year()).then_some((at, timed))
}

fn excel_date(at: NaiveDateTime) -> Result<ExcelDateTime, XlsxError> {
    ExcelDateTime::from_ymd(at.year() as u16, at.month() as u8, at.day() as u8)?
        .and_hms(at.hour() as u16, at.minute() as u8, f64::from(at.second()))
}

/// Width in characters for a column the interface gave no width.
fn guessed_width(table: &Table, index: usize) -> f64 {
    let column = &table.columns[index];
    if column.is_long() {
        return 60.0;
    }
    let header = column.header.chars().count() + 4; // room for the filter arrow
    let content = match column.kind {
        Kind::Date => 12,
        _ => table
            .rows
            .iter()
            .take(200)
            .filter_map(|r| match r.get(index) {
                Some(Some(Cell::Text(t))) => Some(t.chars().take(40).count() + 1),
                _ => None,
            })
            .max()
            .unwrap_or(0),
    };
    header.max(content).clamp(10, 40) as f64
}

/// The table as an Excel workbook: typed cells, a bold header that stays in
/// view, and a filter on every column.
pub fn to_xlsx(table: &Table) -> Result<(Vec<u8>, Vec<Warning>), XlsxError> {
    let mut warnings = Vec::new();
    let columns = table.columns.len().min(MAX_EXCEL_COLUMNS);
    let rows = table.rows.len().min(MAX_EXCEL_ROWS - 1);
    if table.columns.len() > columns {
        warnings.push(Warning::ColumnsLeftOut { count: table.columns.len() - columns, max: MAX_EXCEL_COLUMNS });
    }
    if table.rows.len() > rows {
        warnings.push(Warning::RowsLeftOut { count: table.rows.len() - rows });
    }

    let top = Format::new().set_align(FormatAlign::Top);
    let header = Format::new().set_bold().set_align(FormatAlign::Top);
    let wrapped = top.clone().set_text_wrap();
    // Keeps such a text as text even when the cell is edited in Excel.
    let quoted = top.clone().set_quote_prefix();
    let quoted_wrapped = wrapped.clone().set_quote_prefix();
    // Excel's built-in date formats, written the way the computer writes dates.
    let day = top.clone().set_num_format_index(14);
    let day_and_time = top.clone().set_num_format_index(22);

    let mut workbook = Workbook::new();
    workbook.set_properties(&DocProperties::new().set_title(clean(&table.title)).set_author("labiia_quali"));
    let sheet = workbook.add_worksheet();
    sheet.set_name(sheet_name(&table.title))?;

    let mut cut = 0;
    let mut first_cut = None;
    let mut fit = |text: &str, row: usize, column: usize| {
        let mut text = clean(text);
        if cut_to_cell(&mut text) {
            cut += 1;
            first_cut.get_or_insert((row + 1, column));
        }
        text
    };

    for (c, column) in table.columns.iter().take(columns).enumerate() {
        let col = c as u16;
        sheet.write_string_with_format(0, col, fit(&column.header, 0, c), &header)?;
        match column.width {
            Some(pixels) => sheet.set_column_width_pixels(col, pixels.clamp(40.0, 600.0) as u32)?,
            None => sheet.set_column_width(col, guessed_width(table, c))?,
        };
    }

    for (r, values) in table.rows.iter().take(rows).enumerate() {
        let row = r as u32 + 1;
        for (c, (column, value)) in table.columns.iter().take(columns).zip(values).enumerate() {
            let col = c as u16;
            match value {
                None => {}
                Some(Cell::Number(n)) => {
                    sheet.write_number_with_format(row, col, *n, &top)?;
                }
                Some(Cell::Text(text)) => {
                    if column.kind == Kind::Date
                        && let Some((at, timed)) = date(text)
                    {
                        let format = if timed { &day_and_time } else { &day };
                        sheet.write_datetime_with_format(row, col, excel_date(at)?, format)?;
                        continue;
                    }
                    let text = fit(text, r + 1, c);
                    if text.is_empty() {
                        continue;
                    }
                    let format = match (text.starts_with(['=', '+', '-', '@']), column.is_long()) {
                        (false, false) => &top,
                        (false, true) => &wrapped,
                        (true, false) => &quoted,
                        (true, true) => &quoted_wrapped,
                    };
                    sheet.write_string_with_format(row, col, text, format)?;
                }
            }
        }
    }

    if columns > 0 {
        sheet.set_freeze_panes(1, 0)?;
        sheet.autofilter(0, 0, rows as u32, columns as u16 - 1)?;
    }
    if let Some((row, column)) = first_cut {
        warnings.push(Warning::CellsCut { count: cut, row, column: clean(&table.columns[column].header) });
    }
    Ok((workbook.save_to_buffer()?, warnings))
}

/// The table as a Word document. Word is for reading: values go in as text.
pub fn to_docx(table: &Table) -> (Vec<u8>, Vec<Warning>) {
    let mut warnings = Vec::new();
    let max = labiia_docx::MAX_WORD_COLUMNS;
    let columns = table.columns.len().min(max);
    if table.columns.len() > columns {
        warnings.push(Warning::ColumnsLeftOut { count: table.columns.len() - columns, max });
    }
    if table.rows.len() > LARGE_WORD_ROWS {
        warnings.push(Warning::LargeForWord { count: table.rows.len() });
    }
    let header: Vec<String> = table.columns.iter().take(columns).map(|c| c.header.clone()).collect();
    let weights: Vec<u32> = table
        .columns
        .iter()
        .take(columns)
        .map(|c| c.width.unwrap_or(if c.is_long() { 360.0 } else { 120.0 }).clamp(40.0, 600.0) as u32)
        .collect();
    let rows = table.rows.iter().map(|r| {
        r.iter()
            .take(columns)
            .map(|v| match v {
                None => String::new(),
                Some(Cell::Number(n)) => n.to_string(),
                Some(Cell::Text(t)) => t.clone(),
            })
            .collect::<Vec<_>>()
    });
    (labiia_docx::export_table_to_docx(&table.title, &header, rows, &weights), warnings)
}

/// Why a file could not be written.
#[derive(Debug, PartialEq, Eq)]
pub enum WriteProblem {
    /// Another program, usually Excel or Word, has the file open.
    FileInUse,
    /// The folder or file refuses writing (read-only, or an antivirus).
    NoAccess,
    Other(String),
}

/// Writes the finished file, saying in which way it failed.
pub fn write(path: &Path, bytes: &[u8]) -> Result<(), WriteProblem> {
    std::fs::write(path, bytes).map_err(|e| {
        // ERROR_SHARING_VIOLATION and ERROR_LOCK_VIOLATION on Windows.
        if cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33)) {
            WriteProblem::FileInUse
        } else if e.kind() == io::ErrorKind::PermissionDenied {
            WriteProblem::NoAccess
        } else {
            WriteProblem::Other(e.to_string())
        }
    })
}
