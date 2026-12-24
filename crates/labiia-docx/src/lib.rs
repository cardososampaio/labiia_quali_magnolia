//! Word documents (`.docx`) for the files of an AI analysis.
//!
//! - `markdown_to_docx`: headings 1 to 4 (deeper ones become heading 4),
//!   paragraphs, bulleted and numbered lists, bold, italic, strikethrough,
//!   block quotes, tables and code in a fixed-width font. HTML inside the
//!   Markdown is written as text, never interpreted: the AI wrote it.
//! - `table_to_docx`: a table with a header row, for `.jsonl` and `.csv`;
//!   above `MAX_TABLE_ROWS` rows only the first ones go in, with a note.
//! - `text_to_docx`: plain text, one paragraph per line.
//! - `export_table_to_docx`: a table the researcher exports, every row of it,
//!   on a landscape page when it has many columns.
//!
//! Every text is escaped for XML, and characters XML 1.0 does not allow
//! (control characters other than tab and line breaks) are left out, so the
//! document always opens.

use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use std::io::{Cursor, Write};
use zip::CompressionMethod;
use zip::write::SimpleFileOptions;

/// Most data rows a table document holds.
pub const MAX_TABLE_ROWS: usize = 5000;

/// Most columns Word allows in a table.
pub const MAX_WORD_COLUMNS: usize = 63;

const W_NS: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
/// Usable page width (A4 with 2.5 cm margins), in twentieths of a point.
const TEXT_WIDTH: usize = 9070;

/// Text made safe for XML content and attributes.
pub fn xml_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\t' | '\n' | '\r' => out.push(c),
            c if allowed_in_xml(c) => out.push(c),
            _ => {}
        }
    }
    out
}

fn allowed_in_xml(c: char) -> bool {
    matches!(c, '\u{20}'..='\u{D7FF}' | '\u{E000}'..='\u{FFFD}' | '\u{10000}'..='\u{10FFFF}')
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
struct Format {
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
}

/// One run of text; a line break inside becomes `<w:br/>` and a tab `<w:tab/>`.
fn run(text: &str, f: Format) -> String {
    let mut props = String::new();
    if f.code {
        props.push_str(r#"<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>"#);
    }
    if f.bold {
        props.push_str("<w:b/>");
    }
    if f.italic {
        props.push_str("<w:i/>");
    }
    if f.strike {
        props.push_str("<w:strike/>");
    }
    let mut out = String::from("<w:r>");
    if !props.is_empty() {
        out.push_str("<w:rPr>");
        out.push_str(&props);
        out.push_str("</w:rPr>");
    }
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    for (i, line) in normalized.split('\n').enumerate() {
        if i > 0 {
            out.push_str("<w:br/>");
        }
        for (j, piece) in line.split('\t').enumerate() {
            if j > 0 {
                out.push_str("<w:tab/>");
            }
            if !piece.is_empty() {
                out.push_str(r#"<w:t xml:space="preserve">"#);
                out.push_str(&xml_escape(piece));
                out.push_str("</w:t>");
            }
        }
    }
    out.push_str("</w:r>");
    out
}

fn paragraph(style: Option<&str>, extra_props: &str, runs: &str) -> String {
    let mut out = String::from("<w:p>");
    if style.is_some() || !extra_props.is_empty() {
        out.push_str("<w:pPr>");
        if let Some(s) = style {
            out.push_str(&format!(r#"<w:pStyle w:val="{s}"/>"#));
        }
        out.push_str(extra_props);
        out.push_str("</w:pPr>");
    }
    out.push_str(runs);
    out.push_str("</w:p>");
    out
}

/// A table of equal columns across a portrait page.
fn table(rows: &[(bool, Vec<String>)]) -> String {
    let cols = rows.iter().map(|(_, r)| r.len()).max().unwrap_or(0).max(1);
    table_with(rows, &vec![TEXT_WIDTH / cols; cols])
}

/// A table with these column widths; a row marked as header is repeated on
/// every page.
fn table_with(rows: &[(bool, Vec<String>)], widths: &[usize]) -> String {
    let border = |side: &str| format!(r#"<w:{side} w:val="single" w:sz="4" w:space="0" w:color="808080"/>"#);
    let mut out = String::from("<w:tbl><w:tblPr><w:tblStyle w:val=\"TableGrid\"/><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblBorders>");
    for side in ["top", "left", "bottom", "right", "insideH", "insideV"] {
        out.push_str(&border(side));
    }
    out.push_str("</w:tblBorders></w:tblPr><w:tblGrid>");
    for width in widths {
        out.push_str(&format!(r#"<w:gridCol w:w="{width}"/>"#));
    }
    out.push_str("</w:tblGrid>");
    for (header, cells) in rows {
        out.push_str("<w:tr>");
        if *header {
            out.push_str("<w:trPr><w:tblHeader/></w:trPr>");
        }
        for (i, width) in widths.iter().enumerate() {
            let content = cells.get(i).map(String::as_str).unwrap_or("");
            out.push_str(&format!(r#"<w:tc><w:tcPr><w:tcW w:w="{width}" w:type="dxa"/></w:tcPr>"#));
            out.push_str(&paragraph(Some("TableText"), "", content));
            out.push_str("</w:tc>");
        }
        out.push_str("</w:tr>");
    }
    out.push_str("</w:tbl>");
    out
}

/// Builds the body of a document from Markdown events.
struct Writer {
    body: String,
    numbering: Vec<usize>,
    /// Runs of the paragraph being written, with its style and properties.
    open: Option<(Option<&'static str>, String, String)>,
    fmt_bold: usize,
    fmt_italic: usize,
    fmt_strike: usize,
    quote: usize,
    /// One entry per open list: its numbering id.
    lists: Vec<usize>,
    /// The number of the list item whose first paragraph is not written yet.
    pending_item: Option<(usize, usize)>,
    in_code: bool,
    heading: Option<&'static str>,
    /// The table being written: rows of cells, each cell its runs.
    table: Option<Vec<(bool, Vec<String>)>>,
    cell: Option<String>,
    in_head: bool,
    in_html_block: bool,
    last_was_table: bool,
}

impl Writer {
    fn new() -> Self {
        Writer {
            body: String::new(),
            numbering: Vec::new(),
            open: None,
            fmt_bold: 0,
            fmt_italic: 0,
            fmt_strike: 0,
            quote: 0,
            lists: Vec::new(),
            pending_item: None,
            in_code: false,
            heading: None,
            table: None,
            cell: None,
            in_head: false,
            in_html_block: false,
            last_was_table: false,
        }
    }

    fn format(&self) -> Format {
        Format {
            bold: self.fmt_bold > 0 || self.in_head,
            italic: self.fmt_italic > 0,
            strike: self.fmt_strike > 0,
            code: false,
        }
    }

    fn push_block(&mut self, xml: &str, is_table: bool) {
        self.body.push_str(xml);
        self.last_was_table = is_table;
    }

    fn flush(&mut self) {
        if let Some((style, props, runs)) = self.open.take() {
            let p = paragraph(style, &props, &runs);
            self.push_block(&p, false);
        }
    }

    /// Opens a paragraph when inline content arrives and none is open.
    fn ensure_open(&mut self) {
        if self.open.is_some() {
            return;
        }
        let mut props = String::new();
        let style = if let Some(h) = self.heading {
            Some(h)
        } else if !self.lists.is_empty() {
            let level = self.lists.len() - 1;
            if let Some((num, lvl)) = self.pending_item.take() {
                props.push_str(&format!(r#"<w:numPr><w:ilvl w:val="{lvl}"/><w:numId w:val="{num}"/></w:numPr>"#));
            } else {
                props.push_str(&format!(r#"<w:ind w:left="{}"/>"#, 720 * (level + 1)));
            }
            Some(if self.quote > 0 { "Quote" } else { "ListParagraph" })
        } else if self.quote > 0 {
            Some("Quote")
        } else {
            None
        };
        self.open = Some((style, props, String::new()));
    }

    fn inline(&mut self, xml: String) {
        if let Some(cell) = self.cell.as_mut() {
            cell.push_str(&xml);
            return;
        }
        self.ensure_open();
        if let Some((_, _, runs)) = self.open.as_mut() {
            runs.push_str(&xml);
        }
    }

    fn text(&mut self, text: &str, code: bool) {
        if self.in_code && self.cell.is_none() {
            self.code_lines(text);
            return;
        }
        let f = Format { code, ..self.format() };
        self.inline(run(text, f));
    }

    fn code_lines(&mut self, text: &str) {
        let text = text.strip_suffix('\n').unwrap_or(text);
        for line in text.split('\n') {
            let r = run(line.trim_end_matches('\r'), Format { code: true, ..Format::default() });
            let p = paragraph(Some("Code"), "", &r);
            self.push_block(&p, false);
        }
    }

    fn new_ordered_list(&mut self, start: u64) -> usize {
        self.numbering.push(start.min(u32::MAX as u64) as usize);
        // Id 1 is the bulleted list; ordered lists start at 2.
        self.numbering.len() + 1
    }

    fn event(&mut self, event: Event) {
        match event {
            Event::Start(tag) => self.start(tag),
            Event::End(tag) => self.end(tag),
            Event::Text(t) => self.text(&t, false),
            Event::Code(t) => self.text(&t, true),
            // The AI wrote it: shown as written, never interpreted.
            Event::Html(t) | Event::InlineHtml(t) => {
                // Each line of an HTML block arrives on its own; the block
                // keeps its line breaks.
                let next_line = self.in_html_block
                    && self.cell.is_none()
                    && self.open.as_ref().is_some_and(|(_, _, runs)| !runs.is_empty());
                if next_line {
                    self.inline("<w:r><w:br/></w:r>".to_string());
                }
                let f = self.format();
                let t = t.strip_suffix('\n').map(str::to_string).unwrap_or_else(|| t.to_string());
                self.inline(run(&t, f));
            }
            Event::InlineMath(t) | Event::DisplayMath(t) => self.text(&t, true),
            Event::FootnoteReference(t) => self.text(&format!("[{t}]"), false),
            Event::SoftBreak => self.text(" ", false),
            Event::HardBreak => self.inline("<w:r><w:br/></w:r>".to_string()),
            Event::Rule => {
                self.flush();
                let p = paragraph(
                    None,
                    r#"<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr>"#,
                    "",
                );
                self.push_block(&p, false);
            }
            Event::TaskListMarker(done) => self.text(if done { "[x] " } else { "[ ] " }, false),
        }
    }

    fn start(&mut self, tag: Tag) {
        match tag {
            Tag::Paragraph => {
                if self.cell.is_none() {
                    self.flush();
                }
            }
            Tag::Heading { level, .. } => {
                self.flush();
                self.heading = Some(match level {
                    HeadingLevel::H1 => "Heading1",
                    HeadingLevel::H2 => "Heading2",
                    HeadingLevel::H3 => "Heading3",
                    _ => "Heading4",
                });
            }
            Tag::BlockQuote(_) => {
                self.flush();
                self.quote += 1;
            }
            Tag::CodeBlock(_) => {
                self.flush();
                self.in_code = true;
            }
            Tag::HtmlBlock => {
                self.flush();
                self.in_html_block = true;
            }
            Tag::List(start) => {
                self.flush();
                let id = match start {
                    Some(n) => self.new_ordered_list(n),
                    None => 1,
                };
                self.lists.push(id);
            }
            Tag::Item => {
                self.flush();
                let level = self.lists.len().saturating_sub(1).min(8);
                self.pending_item = self.lists.last().map(|id| (*id, level));
            }
            Tag::Table(_) => {
                self.flush();
                self.table = Some(Vec::new());
            }
            Tag::TableHead | Tag::TableRow => {
                // The header cells are bold.
                self.in_head = matches!(tag, Tag::TableHead);
                if let Some(t) = self.table.as_mut() {
                    t.push((false, Vec::new()));
                }
            }
            Tag::TableCell => self.cell = Some(String::new()),
            Tag::Emphasis => self.fmt_italic += 1,
            Tag::Strong => self.fmt_bold += 1,
            Tag::Strikethrough => self.fmt_strike += 1,
            _ => {}
        }
    }

    fn end(&mut self, tag: TagEnd) {
        match tag {
            TagEnd::Paragraph => {
                if self.cell.is_none() {
                    self.flush();
                }
            }
            TagEnd::Heading(_) => {
                self.flush();
                self.heading = None;
            }
            TagEnd::BlockQuote(_) => {
                self.flush();
                self.quote = self.quote.saturating_sub(1);
            }
            TagEnd::CodeBlock => self.in_code = false,
            TagEnd::HtmlBlock => {
                self.flush();
                self.in_html_block = false;
            }
            TagEnd::List(_) => {
                self.flush();
                self.lists.pop();
            }
            TagEnd::Item => {
                // An empty item still shows its marker.
                if self.pending_item.is_some() {
                    self.ensure_open();
                }
                self.flush();
                self.pending_item = None;
            }
            TagEnd::TableCell => {
                if let (Some(cell), Some(t)) = (self.cell.take(), self.table.as_mut()) {
                    if let Some(row) = t.last_mut() {
                        row.1.push(cell);
                    }
                }
            }
            TagEnd::TableHead => {
                self.in_head = false;
                if let Some(row) = self.table.as_mut().and_then(|t| t.last_mut()) {
                    row.0 = true;
                }
            }
            TagEnd::Table => {
                if let Some(rows) = self.table.take() {
                    let xml = table(&rows);
                    self.push_block(&xml, true);
                }
            }
            TagEnd::Emphasis => self.fmt_italic = self.fmt_italic.saturating_sub(1),
            TagEnd::Strong => self.fmt_bold = self.fmt_bold.saturating_sub(1),
            TagEnd::Strikethrough => self.fmt_strike = self.fmt_strike.saturating_sub(1),
            _ => {}
        }
    }

    fn finish(mut self) -> (String, Vec<usize>) {
        self.flush();
        (self.body, self.numbering)
    }
}

fn numbering_xml(ordered_starts: &[usize]) -> String {
    let levels = |bullet: bool| {
        (0..9)
            .map(|lvl| {
                let indent = 720 * (lvl + 1);
                let (fmt, text) = if bullet {
                    ("bullet", ["\u{2022}", "\u{25e6}", "\u{25aa}"][lvl % 3].to_string())
                } else {
                    ("decimal", format!("%{}.", lvl + 1))
                };
                format!(
                    r#"<w:lvl w:ilvl="{lvl}"><w:start w:val="1"/><w:numFmt w:val="{fmt}"/><w:lvlText w:val="{text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="{indent}" w:hanging="360"/></w:pPr></w:lvl>"#
                )
            })
            .collect::<String>()
    };
    let mut out = format!(r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="{W_NS}">"#);
    out.push_str(&format!(r#"<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>{}</w:abstractNum>"#, levels(true)));
    out.push_str(&format!(r#"<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>{}</w:abstractNum>"#, levels(false)));
    out.push_str(r#"<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>"#);
    for (i, start) in ordered_starts.iter().enumerate() {
        // Each numbered list counts from its own start, at every level.
        let overrides: String = (0..9)
            .map(|lvl| format!(r#"<w:lvlOverride w:ilvl="{lvl}"><w:startOverride w:val="{start}"/></w:lvlOverride>"#))
            .collect();
        out.push_str(&format!(r#"<w:num w:numId="{}"><w:abstractNumId w:val="1"/>{overrides}</w:num>"#, i + 2));
    }
    out.push_str("</w:numbering>");
    out
}

thread_local! {
    static LANGUAGE: std::cell::RefCell<String> = std::cell::RefCell::new("pt-BR".into());
}

/// Makes the documents `f` builds in `language` (such as `es`), so Word
/// checks their spelling with the right dictionary. Outside this, they are
/// in Brazilian Portuguese.
pub fn in_language<T>(language: &str, f: impl FnOnce() -> T) -> T {
    let before = LANGUAGE.with(|l| l.replace(xml_escape(language)));
    let out = f();
    LANGUAGE.with(|l| l.replace(before));
    out
}

const STYLES: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="{LANGUAGE}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="A0A0A0"/></w:pBdr><w:ind w:left="567"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:rPr><w:i/><w:color w:val="595959"/></w:rPr></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>"#;

/// An A4 page standing up, with 2.5 cm margins.
const PORTRAIT: &str = r#"<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>"#;
/// An A4 page on its side, with 2 cm margins, and the width left for text.
const LANDSCAPE: &str = r#"<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>"#;
const LANDSCAPE_TEXT_WIDTH: usize = 14570;

/// Packs a document body into a `.docx`.
fn package(body: &str, ordered_starts: &[usize], title: &str) -> Vec<u8> {
    package_on(PORTRAIT, body, ordered_starts, title)
}

fn package_on(page: &str, body: &str, ordered_starts: &[usize], title: &str) -> Vec<u8> {
    let mut document = format!(r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{W_NS}"><w:body>"#);
    document.push_str(body);
    document.push_str(page);
    document.push_str("</w:body></w:document>");
    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>"#;
    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>"#;
    let document_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>"#;
    let core = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{}</dc:title><dc:creator>labiia_quali</dc:creator></cp:coreProperties>"#,
        xml_escape(title)
    );
    let numbering = numbering_xml(ordered_starts);
    let styles = STYLES.replace("{LANGUAGE}", &LANGUAGE.with(|l| l.borrow().clone()));
    let parts: [(&str, &[u8]); 7] = [
        ("[Content_Types].xml", content_types.as_bytes()),
        ("_rels/.rels", rels.as_bytes()),
        ("word/document.xml", document.as_bytes()),
        ("word/styles.xml", styles.as_bytes()),
        ("word/numbering.xml", numbering.as_bytes()),
        ("word/_rels/document.xml.rels", document_rels.as_bytes()),
        ("docProps/core.xml", core.as_bytes()),
    ];
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    // Writing to memory cannot fail.
    for (name, bytes) in parts {
        zip.start_file(name, options).expect("zip entry in memory");
        zip.write_all(bytes).expect("zip entry in memory");
    }
    zip.finish().expect("zip in memory").into_inner()
}

/// Ends a body that would end in a table with an empty paragraph, as Word expects.
fn closed(mut body: String, last_was_table: bool) -> String {
    if last_was_table || body.is_empty() {
        body.push_str("<w:p/>");
    }
    body
}

/// A Markdown text as a Word document; `title` goes in the document's properties.
pub fn markdown_to_docx(md: &str, title: &str) -> Vec<u8> {
    let options = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let mut writer = Writer::new();
    for event in Parser::new_ext(md, options) {
        writer.event(event);
    }
    let last_was_table = writer.last_was_table && writer.open.is_none();
    let (body, starts) = writer.finish();
    package(&closed(body, last_was_table), &starts, title)
}

/// A table as a Word document, under a heading with `title`. Above
/// `MAX_TABLE_ROWS` rows, only the first ones go in, followed by `note`.
pub fn table_to_docx_with_note(header: &[String], rows: &[Vec<String>], title: &str, note: &str) -> Vec<u8> {
    let mut body = paragraph(Some("Heading1"), "", &run(title, Format::default()));
    let bold = Format { bold: true, ..Format::default() };
    let plain = Format::default();
    let mut table_rows: Vec<(bool, Vec<String>)> = Vec::with_capacity(rows.len().min(MAX_TABLE_ROWS) + 1);
    table_rows.push((true, header.iter().map(|h| run(h, bold)).collect()));
    for row in rows.iter().take(MAX_TABLE_ROWS) {
        table_rows.push((false, row.iter().map(|c| run(c, plain)).collect()));
    }
    body.push_str(&table(&table_rows));
    let truncated = rows.len() > MAX_TABLE_ROWS;
    if truncated {
        body.push_str(&paragraph(Some("Note"), "", &run(note, plain)));
    }
    package(&closed(body, !truncated), &[], title)
}

/// A table as a Word document, with an English note when it is cut.
pub fn table_to_docx(header: &[String], rows: &[Vec<String>], title: &str) -> Vec<u8> {
    let note = format!(
        "Only the first {MAX_TABLE_ROWS} of {} rows are shown here. The complete table is in the original file.",
        rows.len()
    );
    table_to_docx_with_note(header, rows, title, &note)
}

/// An exported table under a heading with `title`: every row, the header
/// repeated on each page, and the page on its side above 4 columns. The page
/// width is shared in proportion to `weights`. Columns beyond
/// `MAX_WORD_COLUMNS` are left out, so callers say so.
pub fn export_table_to_docx(
    title: &str,
    header: &[String],
    rows: impl IntoIterator<Item = Vec<String>>,
    weights: &[u32],
) -> Vec<u8> {
    let cols = header.len().min(MAX_WORD_COLUMNS);
    let landscape = cols > 4;
    let total = if landscape { LANDSCAPE_TEXT_WIDTH } else { TEXT_WIDTH };
    let weight = |i: usize| weights.get(i).copied().unwrap_or(1).max(1) as usize;
    let sum: usize = (0..cols).map(weight).sum();
    let widths: Vec<usize> = (0..cols).map(|i| total * weight(i) / sum).collect();

    let bold = Format { bold: true, ..Format::default() };
    let mut table_rows: Vec<(bool, Vec<String>)> = vec![(true, header.iter().take(cols).map(|h| run(h, bold)).collect())];
    for row in rows {
        table_rows.push((false, row.iter().take(cols).map(|c| run(c, Format::default())).collect()));
    }
    let mut body = paragraph(Some("Heading1"), "", &run(title, Format::default()));
    if cols > 0 {
        body.push_str(&table_with(&table_rows, &widths));
    }
    package_on(if landscape { LANDSCAPE } else { PORTRAIT }, &closed(body, cols > 0), &[], title)
}

/// Plain text as a Word document: one paragraph per line, nothing interpreted.
pub fn text_to_docx(text: &str, title: &str) -> Vec<u8> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let body: String = normalized
        .strip_suffix('\n')
        .unwrap_or(&normalized)
        .split('\n')
        .map(|line| paragraph(None, "", &run(line, Format::default())))
        .collect();
    package(&closed(body, false), &[], title)
}
