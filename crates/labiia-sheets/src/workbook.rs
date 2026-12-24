//! XLSX, XLS and ODS.
//!
//! A merged area keeps its text in the first cell and the others are empty,
//! as in the file.

use std::collections::HashMap;
use std::rc::Rc;
use std::io::{Cursor, Read};

use calamine::{Data, ExcelDateTime, Reader, SheetVisible, open_workbook_auto_from_rs};
use chrono::{Duration, NaiveDate};

use crate::{Error, Options, Table};

pub(crate) fn read(bytes: &[u8], options: &Options) -> Result<Table, Error> {
    let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes)).map_err(|e| Error::Workbook(e.to_string()))?;
    let sheets = workbook.sheet_names();
    let visible = workbook.sheets_metadata().iter().position(|s| s.visible == SheetVisible::Visible);
    let sheet = options.sheet.filter(|i| *i < sheets.len()).or(visible).unwrap_or(0);
    let name = sheets.get(sheet).ok_or(Error::NoSheets)?;
    let range = workbook.worksheet_range(name).map_err(|e| Error::Workbook(e.to_string()))?;
    let shown = shown_cells(bytes, name).unwrap_or_default();
    let (first_row, first_column) = range.start().unwrap_or((0, 0));
    let rows = range
        .rows()
        .enumerate()
        .map(|(r, cells)| {
            cells
                .iter()
                .enumerate()
                .map(|(c, data)| {
                    let at = (first_row + r as u32, first_column + c as u32);
                    cell_text(data, if shown.is_empty() { None } else { shown.get(&at) })
                })
                .collect::<Vec<_>>()
        })
        .skip_while(|row| row.iter().all(|c| crate::blank(c)))
        .collect();
    Ok(Table { kind: "workbook", rows, sheets, sheet, ..Table::default() })
}

/// How a number is shown, when that changes what a person reads in it.
#[derive(Clone)]
enum Shown {
    Percent,
    /// Digits among marks, as identifiers are shown: None is a digit.
    Mask(Rc<[Option<char>]>),
}

/// A whole number as its mask shows it: "00123", "012.345.678-90".
fn masked(value: f64, mask: &[Option<char>]) -> Option<String> {
    if value < 0.0 || value.fract() != 0.0 || value >= 1e16 {
        return None;
    }
    let slots = mask.iter().filter(|m| m.is_none()).count();
    let digits = format!("{:0>slots$}", format!("{value:.0}"));
    // Digits beyond the slots come before the first one.
    let mut extra = digits.len() - slots;
    let mut digits = digits.chars();
    let mut out = String::new();
    for m in mask {
        match m {
            Some(c) => out.push(*c),
            None => {
                out.extend(digits.by_ref().take(extra + 1));
                extra = 0;
            }
        }
    }
    Some(out)
}

fn cell_text(data: &Data, shown: Option<&Shown>) -> String {
    let percent = matches!(shown, Some(Shown::Percent));
    if let Some(Shown::Mask(mask)) = shown {
        let value = match data {
            Data::Int(i) => Some(*i as f64),
            Data::Float(f) => Some(*f),
            _ => None,
        };
        if let Some(text) = value.and_then(|v| masked(v, mask)) {
            return text;
        }
    }
    match data {
        Data::Empty => String::new(),
        Data::String(s) => s.replace("\r\n", "\n"),
        Data::Int(i) if percent => format!("{}%", i * 100),
        Data::Int(i) => i.to_string(),
        Data::Float(f) if percent => format!("{}%", number(f * 100.0)),
        Data::Float(f) => number(*f),
        Data::Bool(b) => if *b { "TRUE" } else { "FALSE" }.into(),
        Data::Error(e) => e.to_string(),
        Data::DateTime(dt) => date_time(dt),
        Data::DateTimeIso(s) => iso_date_time(s),
        Data::DurationIso(s) => iso_duration(s),
    }
}

/// The number with all the digits a spreadsheet keeps (15), no more and no
/// ".0" after a whole one.
fn number(f: f64) -> String {
    let shortest = format!("{f}");
    let digits = shortest.trim_start_matches(['-', '0', '.']).chars().filter(char::is_ascii_digit).count();
    if digits <= 15 {
        return shortest;
    }
    format!("{:.14e}", f).parse::<f64>().map_or(shortest, |r| format!("{r}"))
}

fn clock(hours: u64, minutes: u64, seconds: u64) -> String {
    if seconds == 0 { format!("{hours:02}:{minutes:02}") } else { format!("{hours:02}:{minutes:02}:{seconds:02}") }
}

fn date_time(dt: &ExcelDateTime) -> String {
    let serial = dt.as_f64();
    if dt.is_duration() || (0.0..1.0).contains(&serial) {
        let total = (serial * 86400.0).round().max(0.0) as u64;
        return clock(total / 3600, total / 60 % 60, total % 60);
    }
    let (year, month, day, hour, minute, second, milli) = dt.to_ymd_hms_milli();
    let Some(at) = NaiveDate::from_ymd_opt(year.into(), month.into(), day.into())
        .and_then(|d| d.and_hms_opt(hour.into(), minute.into(), second.into()))
    else {
        return format!("{year:04}-{month:02}-{day:02}");
    };
    // A time typed as 08:30 is stored a hair before or after it.
    let at = at + Duration::seconds(i64::from(milli >= 500));
    let text = at.format("%Y-%m-%d %H:%M:%S").to_string();
    trim_time(&text)
}

/// "2026-03-09 00:00:00" is a date; a time with no seconds goes without them.
fn trim_time(text: &str) -> String {
    match text.strip_suffix(" 00:00:00") {
        Some(date) => date.to_string(),
        None => text.strip_suffix(":00").filter(|t| t.len() == 16).unwrap_or(text).to_string(),
    }
}

fn iso_date_time(s: &str) -> String {
    let s = s.trim_end_matches('Z').replace('T', " ");
    trim_time(s.split('.').next().unwrap_or(&s))
}

/// "PT08H30M00S", how ODS keeps a time.
fn iso_duration(s: &str) -> String {
    let Some(rest) = s.strip_prefix("PT") else { return s.to_string() };
    let (mut parts, mut digits) = ([0_u64; 3], String::new());
    for c in rest.chars() {
        let slot = match c {
            'H' => 0,
            'M' => 1,
            'S' => 2,
            _ => {
                digits.push(c);
                continue;
            }
        };
        parts[slot] = digits.parse::<f64>().map_or(0, |v| v as u64);
        digits.clear();
    }
    clock(parts[0], parts[1], parts[2])
}

// ── How numbers are shown ────────────────────────────────────────────

/// Whether a number format shows a percentage: a % outside quotes and escapes.
fn is_percent_format(code: &str) -> bool {
    let (mut quoted, mut escaped) = (false, false);
    for c in code.chars() {
        match c {
            _ if escaped => escaped = false,
            '\\' => escaped = true,
            '"' => quoted = !quoted,
            '%' if !quoted => return true,
            _ => {}
        }
    }
    false
}

/// The mask of a format made of two or more digit places and punctuation
/// only ("00000", "000\.000\.000\-00"). A format with words, decimals or
/// conditions shows a quantity, which is read as the number it is.
fn digit_mask(code: &str) -> Option<Vec<Option<char>>> {
    let (mut quoted, mut escaped) = (false, false);
    let mut mask = Vec::new();
    for c in code.chars() {
        let literal = match c {
            _ if escaped => {
                escaped = false;
                c
            }
            '"' => {
                quoted = !quoted;
                continue;
            }
            _ if quoted => c,
            '\\' => {
                escaped = true;
                continue;
            }
            '0' => {
                mask.push(None);
                continue;
            }
            '-' | ' ' | '(' | ')' => c,
            ';' => break,
            _ => return None,
        };
        if literal.is_alphanumeric() {
            return None;
        }
        mask.push(Some(literal));
    }
    (mask.iter().filter(|m| m.is_none()).count() > 1).then_some(mask)
}

fn part(zip: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str) -> Option<String> {
    let mut out = String::new();
    zip.by_name(name).ok()?.read_to_string(&mut out).ok()?;
    Some(out)
}

/// The cell styles of an XLSX that change what a number reads as.
fn shown_styles(styles: &str) -> Option<HashMap<usize, Shown>> {
    let doc = roxmltree::Document::parse(styles).ok()?;
    let mut formats: HashMap<&str, Shown> = [("9", Shown::Percent), ("10", Shown::Percent)].into_iter().collect();
    for format in doc.descendants().filter(|n| n.tag_name().name() == "numFmt") {
        if let (Some(id), Some(code)) = (format.attribute("numFmtId"), format.attribute("formatCode")) {
            if is_percent_format(code) {
                formats.insert(id, Shown::Percent);
            } else if let Some(mask) = digit_mask(code) {
                formats.insert(id, Shown::Mask(mask.into()));
            }
        }
    }
    let cells = doc.descendants().find(|n| n.tag_name().name() == "cellXfs")?;
    Some(
        cells
            .children()
            .filter(|n| n.tag_name().name() == "xf")
            .enumerate()
            .filter_map(|(i, xf)| Some((i, formats.get(xf.attribute("numFmtId")?)?.clone())))
            .collect(),
    )
}

/// The file of a sheet inside an XLSX, by the sheet's name.
fn sheet_path(zip: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str) -> Option<String> {
    let workbook = part(zip, "xl/workbook.xml")?;
    let doc = roxmltree::Document::parse(&workbook).ok()?;
    let id = doc
        .descendants()
        .find(|n| n.tag_name().name() == "sheet" && n.attribute("name") == Some(name))?
        .attributes()
        .find(|a| a.name() == "id" && a.namespace().is_some())?
        .value()
        .to_string();
    let rels = part(zip, "xl/_rels/workbook.xml.rels")?;
    let rels = roxmltree::Document::parse(&rels).ok()?;
    let target = rels.descendants().find(|n| n.attribute("Id") == Some(id.as_str()))?.attribute("Target")?;
    Some(match target.strip_prefix('/') {
        Some(absolute) => absolute.to_string(),
        None => format!("xl/{target}"),
    })
}

/// "C7" → (6, 2).
fn position(reference: &str) -> Option<(u32, u32)> {
    let split = reference.find(|c: char| c.is_ascii_digit())?;
    let (letters, digits) = reference.split_at(split);
    let column = letters.bytes().try_fold(0_u32, |n, b| {
        b.is_ascii_uppercase().then(|| n * 26 + u32::from(b - b'A') + 1)
    })?;
    Some((digits.parse::<u32>().ok()?.checked_sub(1)?, column.checked_sub(1)?))
}

/// Where the sheet shows percentages or masked identifiers. The reader of
/// values doesn't say how a number is shown, so this is looked up apart, and
/// only in an XLSX that has such a style at all.
fn shown_cells(bytes: &[u8], sheet: &str) -> Option<HashMap<(u32, u32), Shown>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let styles = shown_styles(&part(&mut zip, "xl/styles.xml")?)?;
    if styles.is_empty() {
        return None;
    }
    let path = sheet_path(&mut zip, sheet)?;
    let xml = part(&mut zip, &path)?;
    let mut out = HashMap::new();
    for tag in xml.split("<c ").skip(1) {
        let tag = &tag[..tag.find('>').unwrap_or(tag.len())];
        let attribute = |name: &str| {
            let start = if tag.starts_with(name) { name.len() } else { tag.find(&format!(" {name}"))? + name.len() + 1 };
            tag[start..].split('"').next()
        };
        let style = attribute("s=\"").and_then(|s| s.parse::<usize>().ok()).and_then(|s| styles.get(&s));
        if let Some(shown) = style
            && let Some(at) = attribute("r=\"").and_then(position)
        {
            out.insert(at, shown.clone());
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_keep_their_digits_without_noise() {
        assert_eq!(number(3.0), "3");
        assert_eq!(number(3.14), "3.14");
        assert_eq!(number(0.1 + 0.2), "0.3");
        assert_eq!(number(1234567.891234), "1234567.891234");
        assert_eq!(number(-0.000012345), "-0.000012345");
        assert_eq!(number(5165390675.0), "5165390675");
    }

    #[test]
    fn times_and_dates_as_ods_keeps_them() {
        assert_eq!(iso_date_time("2026-03-09"), "2026-03-09");
        assert_eq!(iso_date_time("2026-03-09T00:00:00"), "2026-03-09");
        assert_eq!(iso_date_time("2026-03-09T14:05:00"), "2026-03-09 14:05");
        assert_eq!(iso_date_time("2026-03-09T14:05:07.250Z"), "2026-03-09 14:05:07");
        assert_eq!(iso_duration("PT08H30M00S"), "08:30");
    }

    #[test]
    fn only_a_bare_percent_sign_makes_a_percentage() {
        assert!(is_percent_format("0.0%"));
        assert!(!is_percent_format("0\" %\""));
        assert!(!is_percent_format("0\\%"));
    }
}
