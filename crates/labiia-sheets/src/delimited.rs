//! CSV, TSV and the like.

use crate::{Options, Table};

const DELIMITERS: [char; 4] = [',', ';', '\t', '|'];
/// What a file of one column is split at: nothing a person types.
const NONE: char = '\u{1f}';
/// How much of the file the delimiter is told from.
const SAMPLE_BYTES: usize = 64 * 1024;
const SAMPLE_RECORDS: usize = 30;

/// The text of a file and the encoding it was read in: what a byte-order mark
/// says; else UTF-16 when it is full of zero bytes; else UTF-8 when it is
/// valid; else the old Windows encoding.
pub fn decode(bytes: &[u8], chosen: Option<&str>) -> (String, &'static str) {
    use encoding_rs::{Encoding, UTF_8, UTF_16BE, UTF_16LE, WINDOWS_1252};
    let (encoding, skip) = match chosen.and_then(|c| Encoding::for_label(c.as_bytes())) {
        Some(e) => {
            let skip = Encoding::for_bom(bytes).filter(|(b, _)| *b == e).map_or(0, |(_, n)| n);
            (e, skip)
        }
        None => match Encoding::for_bom(bytes) {
            Some(found) => found,
            None => match unmarked_utf16(bytes) {
                Some(e) => (e, 0),
                None if std::str::from_utf8(bytes).is_ok() => (UTF_8, 0),
                None => (WINDOWS_1252, 0),
            },
        },
    };
    let name = if encoding == UTF_16LE {
        "utf-16le"
    } else if encoding == UTF_16BE {
        "utf-16be"
    } else if encoding == WINDOWS_1252 {
        "windows-1252"
    } else {
        "utf-8"
    };
    (encoding.decode_without_bom_handling(&bytes[skip..]).0.into_owned(), name)
}

fn unmarked_utf16(bytes: &[u8]) -> Option<&'static encoding_rs::Encoding> {
    let sample = &bytes[..bytes.len().min(4096) & !1];
    if sample.len() < 4 {
        return None;
    }
    let zeros = |from: usize| sample.iter().skip(from).step_by(2).filter(|&&b| b == 0).count();
    let half = sample.len() / 2;
    let (even, odd) = (zeros(0), zeros(1));
    if odd * 3 > half && even * 10 < half {
        Some(encoding_rs::UTF_16LE)
    } else if even * 3 > half && odd * 10 < half {
        Some(encoding_rs::UTF_16BE)
    } else {
        None
    }
}

/// The field a quote opens, from just after it, and how far it goes. None
/// when the quote never closes or closes in the middle of the field.
fn quoted(rest: &str, delimiter: char) -> Option<(String, usize)> {
    let mut field = String::new();
    let mut chars = rest.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        if c != '"' {
            field.push(c);
        } else if chars.next_if(|&(_, next)| next == '"').is_some() {
            field.push('"');
        } else {
            let after = &rest[i + 1..];
            let tail = after.trim_start_matches(' ');
            let ends = tail.chars().next().is_none_or(|n| n == delimiter || n == '\n' || n == '\r');
            return ends.then_some((field, i + 1));
        }
    }
    None
}

/// Records and fields (RFC 4180): a field that starts with a quote may hold
/// the delimiter and line breaks, and a doubled quote is one quote. A quote in
/// the middle of a field, or one that doesn't close the field it opens, is
/// only a character, so `5" pipe` or `"Hi" she said` keep their quotes and
/// nothing swallows the rest of the file.
fn parse(text: &str, delimiter: char, limit: usize) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut at_start = true;
    let mut chars = text.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        if c == '"'
            && at_start
            && let Some((value, length)) = quoted(&text[i + 1..], delimiter)
        {
            field = value;
            at_start = false;
            while chars.next_if(|&(j, _)| j <= i + length).is_some() {}
        } else if c == delimiter {
            row.push(std::mem::take(&mut field));
            at_start = true;
        } else if c == '\n' || c == '\r' {
            if c == '\r' {
                chars.next_if(|&(_, next)| next == '\n');
            }
            row.push(std::mem::take(&mut field));
            rows.push(std::mem::take(&mut row));
            at_start = true;
            if rows.len() >= limit {
                return rows;
            }
        } else {
            field.push(c);
            at_start = false;
        }
    }
    if !at_start || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

/// The delimiter that splits the first records most regularly: the one for
/// which most of them have as many fields as the header. A header that no
/// delimiter splits is a file of one column, whatever its texts hold.
fn detect(text: &str) -> char {
    let mut end = text.len().min(SAMPLE_BYTES);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let cut = end < text.len();
    let sample = &text[..end];
    let mut best = (0.0_f64, 0, NONE);
    for delimiter in DELIMITERS {
        let mut rows = parse(sample, delimiter, SAMPLE_RECORDS);
        if cut && rows.len() > 1 && rows.len() < SAMPLE_RECORDS {
            rows.pop();
        }
        rows.retain(|r| r.iter().any(|c| !c.is_empty()));
        let Some(width) = rows.first().map(Vec::len).filter(|w| *w > 1) else { continue };
        let regular = rows.iter().filter(|r| r.len() == width).count() as f64 / rows.len() as f64;
        // Most records must be as wide as the header, or it is one column of
        // texts whose question happens to have a comma.
        if regular > 0.5 && (regular > best.0 || (regular == best.0 && width > best.1)) {
            best = (regular, width, delimiter);
        }
    }
    best.2
}

pub(crate) fn read(bytes: &[u8], extension: &str, options: &Options) -> Table {
    let (text, encoding) = decode(bytes, options.encoding.as_deref());
    let mut body = text.as_str();
    // Excel's own hint, on a line of its own before the header.
    let mut hint = None;
    let first = body.split(['\r', '\n']).next().unwrap_or("");
    if let Some(rest) = first.strip_prefix("sep=")
        && rest.chars().count() == 1
    {
        hint = rest.chars().next();
        body = body[first.len()..].trim_start_matches(['\r', '\n']);
    }
    let delimiter = options
        .delimiter
        .as_deref()
        .and_then(|d| d.chars().next())
        .or(hint)
        .unwrap_or_else(|| if extension == "tsv" { '\t' } else { detect(body) });
    let mut rows = parse(body, delimiter, usize::MAX);
    // Blank lines before the header are not the header.
    let first = rows.iter().position(|r| !r.iter().all(|c| crate::blank(c))).unwrap_or(rows.len());
    rows.drain(..first);
    Table {
        kind: "delimited",
        rows,
        delimiter: (delimiter != NONE).then(|| delimiter.to_string()),
        encoding: Some(encoding.to_string()),
        ..Table::default()
    }
}

/// The grid as comma-separated text, quoted only where needed.
pub fn to_csv(rows: &[Vec<String>]) -> String {
    let mut out = String::new();
    for (i, row) in rows.iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        for (j, cell) in row.iter().enumerate() {
            if j > 0 {
                out.push(',');
            }
            if cell.contains(['"', ',', '\n', '\r']) {
                out.push('"');
                out.push_str(&cell.replace('"', "\"\""));
                out.push('"');
            } else {
                out.push_str(cell);
            }
        }
    }
    out
}
