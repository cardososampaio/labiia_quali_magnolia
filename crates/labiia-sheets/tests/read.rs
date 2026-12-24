use std::io::{Cursor, Write};

use labiia_sheets::{Options, Table, is_iramuteq, read, to_csv};
use zip::write::SimpleFileOptions;

fn rows(t: &Table) -> Vec<Vec<&str>> {
    t.rows.iter().map(|r| r.iter().map(String::as_str).collect()).collect()
}

fn text(content: &str) -> Table {
    read(content.as_bytes(), "csv", &Options::default()).unwrap()
}

const SENTENCE: &str = "Não há água; só chuva, às vezes.";

#[test]
fn each_delimiter_is_found_from_the_first_lines() {
    for (delimiter, name) in [(',', ","), (';', ";"), ('\t', "\t"), ('|', "|")] {
        let file = format!("a{delimiter}b{delimiter}c\n1{delimiter}2{delimiter}3\n4{delimiter}5{delimiter}6\n");
        let t = text(&file);
        assert_eq!(t.delimiter.as_deref(), Some(name));
        assert_eq!(rows(&t), [["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]]);
    }
}

#[test]
fn commas_inside_the_text_don_t_fool_a_semicolon_file() {
    let t = text("texto;nota\n\"um, dois, três\";3,5\nquatro, cinco;4\n");
    assert_eq!(t.delimiter.as_deref(), Some(";"));
    assert_eq!(rows(&t), [["texto", "nota"], ["um, dois, três", "3,5"], ["quatro, cinco", "4"]]);
}

#[test]
fn a_single_column_is_not_split() {
    let t = text("resposta\nSim, claro, sempre\nNão, nunca\n");
    assert_eq!(rows(&t), [["resposta"], ["Sim, claro, sempre"], ["Não, nunca"]]);
}

#[test]
fn quotes_hold_delimiters_and_line_breaks_and_a_stray_quote_is_a_character() {
    let t = text("a,b\n\"uma \"\"citação\"\", com\r\nquebra\",2\nPipe 5\",3\n");
    assert_eq!(rows(&t), [["a", "b"], ["uma \"citação\", com\r\nquebra", "2"], ["Pipe 5\"", "3"]]);
}

#[test]
fn excels_separator_line_is_obeyed_and_not_read_as_data() {
    let t = text("sep=;\r\na;b\r\n1;2\r\n");
    assert_eq!(rows(&t), [["a", "b"], ["1", "2"]]);
}

#[test]
fn empty_rows_and_columns_at_the_end_are_dropped_and_rows_squared() {
    let t = text("a,b,,\n1,,,\n\n,3\n,,,\n\n");
    assert_eq!(rows(&t), [["a", "b"], ["1", ""], ["", ""], ["", "3"]]);
}

#[test]
fn each_encoding_is_recognised() {
    let file = format!("texto;n\n\"{SENTENCE}\";1\n");
    let expected = [["texto", "n"], [SENTENCE, "1"]];
    let mut utf8_bom = vec![0xEF, 0xBB, 0xBF];
    utf8_bom.extend_from_slice(file.as_bytes());
    let windows = encoding_rs::WINDOWS_1252.encode(&file).0.into_owned();
    let le: Vec<u8> = file.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let be: Vec<u8> = file.encode_utf16().flat_map(u16::to_be_bytes).collect();
    let mut le_bom = vec![0xFF, 0xFE];
    le_bom.extend_from_slice(&le);
    for (bytes, encoding) in [
        (file.clone().into_bytes(), "utf-8"),
        (utf8_bom, "utf-8"),
        (windows, "windows-1252"),
        (le_bom, "utf-16le"),
        (le, "utf-16le"),
        (be, "utf-16be"),
    ] {
        let t = read(&bytes, "csv", &Options::default()).unwrap();
        assert_eq!(t.encoding.as_deref(), Some(encoding));
        assert_eq!(rows(&t), expected, "{encoding}");
    }
}

#[test]
fn what_the_researcher_chooses_wins_over_what_is_found() {
    let bytes = encoding_rs::WINDOWS_1252.encode("a;b,c\né;2,3\n").0.into_owned();
    let options = Options { delimiter: Some(",".into()), encoding: Some("windows-1252".into()), sheet: None };
    let t = read(&bytes, "csv", &options).unwrap();
    assert_eq!(rows(&t), [["a;b", "c"], ["é;2", "3"]]);
}

#[test]
fn a_tsv_is_split_at_tabs_even_when_commas_are_as_regular() {
    let t = read(b"a, b\tc\n1, 2\t3\n", "tsv", &Options::default()).unwrap();
    assert_eq!(rows(&t), [["a, b", "c"], ["1, 2", "3"]]);
}

#[test]
fn an_iramuteq_corpus_is_one_row_per_text_with_a_column_per_variable() {
    let corpus = "\n**** *sexo_f *idade_30 *idade_31\nPrimeira linha.\nSegunda.\n\n**** *sexo_m *cidade_belo_horizonte\nOutro texto.\n";
    assert!(is_iramuteq(corpus.as_bytes()));
    let t = read(corpus.as_bytes(), "txt", &Options::default()).unwrap();
    assert_eq!(t.kind, "iramuteq");
    assert_eq!(t.text_column, Some(3));
    assert_eq!(t.theme_column, None);
    assert_eq!(
        rows(&t),
        [
            ["sexo", "idade", "cidade", ""],
            ["f", "30; 31", "", "Primeira linha.\nSegunda."],
            ["m", "", "belo_horizonte", "Outro texto."],
        ]
    );
}

#[test]
fn iramuteq_thematics_start_rows_of_their_own() {
    let corpus = "**** *suj_1\n-*tema_saude\nA.\n-*tema_escola\nB.\n**** *suj_2\nSem tema.\n";
    let t = read(corpus.as_bytes(), "txt", &Options::default()).unwrap();
    assert_eq!(t.theme_column, Some(2));
    assert_eq!(
        rows(&t),
        [["suj", "", ""], ["1", "A.", "tema_saude"], ["1", "B.", "tema_escola"], ["2", "Sem tema.", ""]]
    );
}

#[test]
fn only_a_text_that_starts_with_four_stars_is_a_corpus() {
    assert!(!is_iramuteq("Entrevista\n**** *a_1\n".as_bytes()));
    assert!(!is_iramuteq(b""));
    let windows = encoding_rs::WINDOWS_1252.encode("**** *região_sul\nção\n").0.into_owned();
    assert!(is_iramuteq(&windows));
}

#[test]
fn the_grid_goes_back_to_csv_with_quotes_only_where_needed() {
    let rows = vec![vec!["a".into(), "b,c".into()], vec!["d\"e".into(), "f\ng".into()]];
    assert_eq!(to_csv(&rows), "a,\"b,c\"\n\"d\"\"e\",\"f\ng\"");
}

#[test]
fn a_quote_that_never_closes_or_closes_midway_is_kept_and_swallows_nothing() {
    let t = text("a;b\n\"sem fim;1\nx;2\n");
    assert_eq!(rows(&t), [["a", "b"], ["\"sem fim", "1"], ["x", "2"]]);
    let t = text("a;b\n\"Olá\" disse ela;1\n\"Oi\" , ele;2\n");
    assert_eq!(rows(&t), [["a", "b"], ["\"Olá\" disse ela", "1"], ["\"Oi\" , ele", "2"]]);
}

#[test]
fn a_one_column_file_with_a_comma_in_its_question_is_not_split() {
    let t = text("O que achou, em geral?\nBom\nRuim, muito ruim, mesmo\nNada a dizer\n");
    assert_eq!(t.delimiter, None);
    assert_eq!(rows(&t)[2], ["Ruim, muito ruim, mesmo"]);
}

#[test]
fn blank_lines_before_the_header_are_not_the_header() {
    let t = text("\n;\na;b\n1;2\n");
    assert_eq!(rows(&t), [["a", "b"], ["1", "2"]]);
}

// ── Workbooks ─────────────────────────────────────────────────────────

fn zipped(parts: &[(&str, &str)]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, content) in parts {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(content.as_bytes()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Two sheets; the second has a date, a date with time, a time, numbers, a
/// percentage, a boolean, a merged header and an empty styled column.
fn xlsx() -> Vec<u8> {
    const MAIN: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const PKG: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
    let cell = |r: &str, s: &str| format!("<c r=\"{r}\" t=\"inlineStr\"><is><t>{s}</t></is></c>");
    let one = format!("<worksheet xmlns=\"{MAIN}\"><sheetData><row r=\"1\">{}</row></sheetData></worksheet>", cell("A1", "capa"));
    let two = format!(
        "<worksheet xmlns=\"{MAIN}\"><sheetData>\
         <row r=\"1\">{}{}</row>\
         <row r=\"2\"><c r=\"A2\" s=\"1\"><v>46090</v></c><c r=\"B2\" s=\"2\"><v>46090.5</v></c><c r=\"C2\" s=\"3\"><v>0.35416666666667</v></c>\
         <c r=\"D2\"><v>3</v></c><c r=\"E2\"><v>3.14159</v></c><c r=\"F2\" s=\"4\"><v>0.07</v></c><c r=\"G2\" t=\"b\"><v>1</v></c><c r=\"H2\" s=\"1\"/></row>\
         </sheetData><mergeCells count=\"1\"><mergeCell ref=\"A1:C1\"/></mergeCells></worksheet>",
        cell("A1", "Quando"),
        cell("D1", "Valores"),
    );
    zipped(&[
        ("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"xml\" ContentType=\"application/xml\"/></Types>"),
        ("_rels/.rels", &format!("<Relationships xmlns=\"{PKG}\"><Relationship Id=\"rId1\" Type=\"{REL}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>")),
        ("xl/workbook.xml", &format!("<workbook xmlns=\"{MAIN}\" xmlns:r=\"{REL}\"><sheets><sheet name=\"Capa\" sheetId=\"1\" r:id=\"rId1\"/><sheet name=\"Dados\" sheetId=\"2\" r:id=\"rId2\"/></sheets></workbook>")),
        ("xl/_rels/workbook.xml.rels", &format!("<Relationships xmlns=\"{PKG}\"><Relationship Id=\"rId1\" Type=\"{REL}/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"{REL}/worksheet\" Target=\"worksheets/sheet2.xml\"/><Relationship Id=\"rId3\" Type=\"{REL}/styles\" Target=\"styles.xml\"/></Relationships>")),
        ("xl/styles.xml", &format!("<styleSheet xmlns=\"{MAIN}\"><numFmts count=\"2\"><numFmt numFmtId=\"164\" formatCode=\"dd/mm/yyyy hh:mm\"/><numFmt numFmtId=\"165\" formatCode=\"0.0%\"/></numFmts><cellXfs count=\"5\"><xf numFmtId=\"0\"/><xf numFmtId=\"14\"/><xf numFmtId=\"164\"/><xf numFmtId=\"20\"/><xf numFmtId=\"165\"/></cellXfs></styleSheet>")),
        ("xl/worksheets/sheet1.xml", &one),
        ("xl/worksheets/sheet2.xml", &two),
    ])
}

#[test]
fn an_excel_workbook_lists_its_sheets_and_reads_the_chosen_one() {
    let bytes = xlsx();
    let first = read(&bytes, "xlsx", &Options::default()).unwrap();
    assert_eq!(first.sheets, ["Capa", "Dados"]);
    assert_eq!(rows(&first), [["capa"]]);
    let second = read(&bytes, "xlsx", &Options { sheet: Some(1), ..Options::default() }).unwrap();
    assert_eq!(
        rows(&second),
        [
            ["Quando", "", "", "Valores", "", "", ""],
            ["2026-03-09", "2026-03-09 12:00", "08:30", "3", "3.14159", "7%", "TRUE"],
        ]
    );
}

#[test]
fn numbers_shown_with_leading_zeros_or_a_document_mask_keep_them() {
    let bytes = xlsx_of(
        "<numFmts count=\"3\"><numFmt numFmtId=\"164\" formatCode=\"00000\"/><numFmt numFmtId=\"165\" formatCode=\"000\\.000\\.000\\-00\"/><numFmt numFmtId=\"166\" formatCode=\"0.00\"/></numFmts>\
         <cellXfs count=\"4\"><xf numFmtId=\"0\"/><xf numFmtId=\"164\"/><xf numFmtId=\"165\"/><xf numFmtId=\"166\"/></cellXfs>",
        "<row r=\"1\"><c r=\"A1\" s=\"1\"><v>123</v></c><c r=\"B1\" s=\"2\"><v>1234567890</v></c><c r=\"C1\" s=\"3\"><v>5</v></c></row>",
    );
    let t = read(&bytes, "xlsx", &Options::default()).unwrap();
    assert_eq!(rows(&t), [["00123", "012.345.678-90", "5"]]);
}

fn xlsx_of(styles: &str, sheet_rows: &str) -> Vec<u8> {
    const MAIN: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const PKG: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
    zipped(&[
        ("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"xml\" ContentType=\"application/xml\"/></Types>"),
        ("_rels/.rels", &format!("<Relationships xmlns=\"{PKG}\"><Relationship Id=\"rId1\" Type=\"{REL}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>")),
        ("xl/workbook.xml", &format!("<workbook xmlns=\"{MAIN}\" xmlns:r=\"{REL}\"><sheets><sheet name=\"Dados\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>")),
        ("xl/_rels/workbook.xml.rels", &format!("<Relationships xmlns=\"{PKG}\"><Relationship Id=\"rId1\" Type=\"{REL}/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"{REL}/styles\" Target=\"styles.xml\"/></Relationships>")),
        ("xl/styles.xml", &format!("<styleSheet xmlns=\"{MAIN}\">{styles}</styleSheet>")),
        ("xl/worksheets/sheet1.xml", &format!("<worksheet xmlns=\"{MAIN}\"><sheetData>{sheet_rows}</sheetData></worksheet>")),
    ])
}

#[test]
fn an_open_document_spreadsheet_is_read() {
    let content = r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
<office:body><office:spreadsheet><table:table table:name="Planilha1">
<table:table-row><table:table-cell office:value-type="string"><text:p>data</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>nota</text:p></table:table-cell></table:table-row>
<table:table-row><table:table-cell office:value-type="date" office:date-value="2026-03-09"><text:p>09/03/26</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="2.5"><text:p>2,50</text:p></table:table-cell></table:table-row>
</table:table></office:spreadsheet></office:body></office:document-content>"#;
    let manifest = r#"<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"></manifest:manifest>"#;
    let bytes = zipped(&[
        ("mimetype", "application/vnd.oasis.opendocument.spreadsheet"),
        ("META-INF/manifest.xml", manifest),
        ("content.xml", content),
    ]);
    let t = read(&bytes, "ods", &Options::default()).unwrap();
    assert_eq!(rows(&t), [["data", "nota"], ["2026-03-09", "2.5"]]);
}

#[test]
fn a_damaged_workbook_is_an_error_not_a_crash() {
    assert!(read(b"not a zip", "xlsx", &Options::default()).is_err());
}

#[test]
#[ignore = "timing: cargo test -p labiia-sheets --release -- --ignored --nocapture"]
fn time_to_read_25_thousand_rows() {
    let mut csv = String::from("id;texto;sexo;idade;data;nota\n");
    for i in 0..25_000 {
        csv.push_str(&format!(
            "{i};\"Resposta {i}: o atendimento no posto demora muito, e o remédio falta; a equipe é boa.\";{};{};{:02}/03/2026;{},5\n",
            if i % 2 == 0 { "F" } else { "M" },
            18 + i % 60,
            1 + i % 28,
            i % 10
        ));
    }
    let start = std::time::Instant::now();
    let t = read(csv.as_bytes(), "csv", &Options::default()).unwrap();
    println!("csv {} bytes, {} rows: {:?}", csv.len(), t.rows.len(), start.elapsed());
    assert_eq!(t.rows.len(), 25_001);

    const MAIN: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const PKG: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
    let mut sheet = format!("<worksheet xmlns=\"{MAIN}\"><sheetData>");
    for (r, row) in t.rows.iter().enumerate() {
        sheet.push_str(&format!("<row r=\"{}\">", r + 1));
        for (c, cell) in row.iter().enumerate() {
            let column = (b'A' + c as u8) as char;
            sheet.push_str(&format!("<c r=\"{column}{}\" t=\"inlineStr\"><is><t>{cell}</t></is></c>", r + 1));
        }
        sheet.push_str("</row>");
    }
    sheet.push_str("</sheetData></worksheet>");
    let book = zipped(&[
        ("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"xml\" ContentType=\"application/xml\"/></Types>"),
        ("_rels/.rels", &format!("<Relationships xmlns=\"{PKG}\"><Relationship Id=\"rId1\" Type=\"{REL}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>")),
        ("xl/workbook.xml", &format!("<workbook xmlns=\"{MAIN}\" xmlns:r=\"{REL}\"><sheets><sheet name=\"Dados\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>")),
        ("xl/_rels/workbook.xml.rels", &format!("<Relationships xmlns=\"{PKG}\"><Relationship Id=\"rId1\" Type=\"{REL}/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>")),
        ("xl/worksheets/sheet1.xml", &sheet),
    ]);
    let start = std::time::Instant::now();
    let read_back = read(&book, "xlsx", &Options::default()).unwrap();
    println!("xlsx {} bytes, {} rows: {:?}", book.len(), read_back.rows.len(), start.elapsed());
    assert_eq!(read_back.rows.len(), 25_001);
}
