//! IRaMuTeQ corpora: each text starts with a line `**** *variable_value …`.
//!
//! Each block is a row, with a column per variable; a variable given twice in
//! a block keeps both values. A thematic line (`-*theme`) starts a row of its
//! own, with the block's variables and the theme in its own column, so themes
//! can be compared and their names are not read as words of the text.

use crate::{Options, Table, decode};

fn first_line(text: &str) -> &str {
    text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("")
}

/// Whether the first line that isn't empty starts a corpus.
pub fn is_iramuteq(bytes: &[u8]) -> bool {
    // Only the start matters; a corpus can be large.
    let head = &bytes[..bytes.len().min(4096)];
    let (text, _) = decode(head, None);
    let text = if text.contains('\u{fffd}') { decode(head, Some("windows-1252")).0 } else { text };
    first_line(&text).starts_with("****")
}

#[derive(Default)]
struct Block {
    variables: Vec<(usize, String)>,
    theme: String,
    lines: Vec<String>,
}

pub(crate) fn read(bytes: &[u8], options: &Options) -> Table {
    let (text, encoding) = decode(bytes, options.encoding.as_deref());
    let mut names: Vec<String> = Vec::new();
    let mut blocks: Vec<Block> = Vec::new();
    let mut current: Option<Block> = None;
    let mut themed = false;
    let text_of = |lines: &[String]| lines.join("\n").trim_matches('\n').to_string();
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("****") {
            blocks.extend(current.take());
            let mut block = Block::default();
            for token in rest.split_whitespace() {
                let Some(variable) = token.strip_prefix('*').filter(|v| !v.is_empty()) else { continue };
                let (name, value) = variable.split_once('_').unwrap_or((variable, "1"));
                let column = names.iter().position(|n| n == name).unwrap_or_else(|| {
                    names.push(name.to_string());
                    names.len() - 1
                });
                match block.variables.iter_mut().find(|(c, _)| *c == column) {
                    Some((_, v)) => {
                        v.push_str("; ");
                        v.push_str(value);
                    }
                    None => block.variables.push((column, value.to_string())),
                }
            }
            current = Some(block);
        } else if let Some(theme) = trimmed.strip_prefix("-*") {
            themed = true;
            let Some(block) = current.as_mut() else { continue };
            let next = Block {
                variables: block.variables.clone(),
                theme: theme.split_whitespace().collect::<Vec<_>>().join(" "),
                lines: Vec::new(),
            };
            let done = std::mem::replace(block, next);
            // Nothing before the first theme: no row for it.
            if !done.lines.iter().all(|l| l.trim().is_empty()) {
                blocks.push(done);
            }
        } else if let Some(block) = current.as_mut() {
            block.lines.push(line.to_string());
        }
    }
    blocks.extend(current);

    let text_column = names.len();
    let width = text_column + 1 + usize::from(themed);
    let mut header = names;
    header.resize(width, String::new());
    let mut rows = vec![header];
    for block in blocks {
        let mut row = vec![String::new(); width];
        for (column, value) in block.variables {
            row[column] = value;
        }
        row[text_column] = text_of(&block.lines);
        if themed {
            row[text_column + 1] = block.theme;
        }
        rows.push(row);
    }
    Table {
        kind: "iramuteq",
        rows,
        encoding: Some(encoding.to_string()),
        text_column: Some(text_column),
        theme_column: themed.then_some(text_column + 1),
        ..Table::default()
    }
}
