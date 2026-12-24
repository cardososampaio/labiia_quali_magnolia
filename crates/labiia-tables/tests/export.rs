//! The exported files, read back the way another program reads them.

use calamine::{Data, Reader, Xlsx};
use labiia_tables::{Cell, Column, Kind, MAX_CELL_UNITS, Table, Warning, WriteProblem, file_name, sheet_name, to_docx, to_xlsx};
use std::io::{Cursor, Read};

fn column(header: &str, kind: Kind, long: bool) -> Column {
    Column { header: header.into(), kind, long: long.then_some(true), width: None }
}

fn text(t: &str) -> Option<Cell> {
    Some(Cell::Text(t.into()))
}

fn table(rows: Vec<Vec<Option<Cell>>>) -> Table {
    Table {
        title: "Trechos: saúde/educação".into(),
        columns: vec![
            column("Documento", Kind::Text, false),
            column("Ocorrências", Kind::Number, false),
            column("Data", Kind::Date, false),
            column("Trecho", Kind::Text, true),
        ],
        rows,
    }
}

fn part(bytes: &[u8], name: &str) -> String {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
    let mut out = String::new();
    zip.by_name(name).unwrap().read_to_string(&mut out).unwrap();
    out
}

fn sheet(bytes: &[u8]) -> (String, calamine::Range<Data>, calamine::Range<String>) {
    let mut book: Xlsx<_> = Xlsx::new(Cursor::new(bytes.to_vec())).unwrap();
    let name = book.sheet_names()[0].clone();
    let values = book.worksheet_range(&name).unwrap();
    let formulas = book.worksheet_formula(&name).unwrap();
    (name, values, formulas)
}

#[test]
fn cells_keep_their_types() {
    let (bytes, warnings) = to_xlsx(&table(vec![vec![
        text("Entrevista — João Gonçalves"),
        Some(Cell::Number(3.14)),
        text("2026-03-09"),
        text("ação\r\ncontínua"),
    ]]))
    .unwrap();
    assert!(warnings.is_empty());
    let (name, values, _) = sheet(&bytes);
    assert_eq!(name, "Trechos saúde educação");
    assert_eq!(values.get((0, 1)), Some(&Data::String("Ocorrências".into())));
    assert_eq!(values.get((1, 0)), Some(&Data::String("Entrevista — João Gonçalves".into())));
    assert_eq!(values.get((1, 1)), Some(&Data::Float(3.14)));
    let Some(Data::DateTime(date)) = values.get((1, 2)) else { panic!("not a date: {:?}", values.get((1, 2))) };
    // 2026-03-09 as Excel counts days.
    assert_eq!(date.as_f64(), 46090.0);
    assert_eq!(values.get((1, 3)), Some(&Data::String("ação\ncontínua".into())));
}

#[test]
fn incomplete_or_impossible_dates_stay_text() {
    let dates = ["2026-03", "2026", "2026-02-30", "1850-01-01", "09/03/2026", "2026-03-09 à tarde"];
    let rows = dates.iter().map(|d| vec![None, None, text(d), None]).collect();
    let (bytes, _) = to_xlsx(&table(rows)).unwrap();
    let (_, values, _) = sheet(&bytes);
    for (i, d) in dates.iter().enumerate() {
        assert_eq!(values.get((i + 1, 2)), Some(&Data::String((*d).into())), "{d}");
    }
}

#[test]
fn a_date_with_time_is_a_date_and_a_date_in_a_text_column_is_text() {
    let (bytes, _) = to_xlsx(&table(vec![vec![text("2026-03-09"), None, text("2026-03-09T12:00:00"), None]])).unwrap();
    let (_, values, _) = sheet(&bytes);
    assert_eq!(values.get((1, 0)), Some(&Data::String("2026-03-09".into())));
    let Some(Data::DateTime(at)) = values.get((1, 2)) else { panic!("not a date") };
    assert_eq!(at.as_f64(), 46090.5);
}

#[test]
fn what_looks_like_a_formula_or_a_link_is_text() {
    let risky = ["=1+1", "+55 61 9999", "- então eu disse", "@alguém", "=HYPERLINK(\"http://x\")", "http://exemplo.org"];
    let rows = risky.iter().map(|t| vec![text(t), None, None, text(t)]).collect();
    let (bytes, _) = to_xlsx(&table(rows)).unwrap();
    let (_, values, formulas) = sheet(&bytes);
    for (i, t) in risky.iter().enumerate() {
        assert_eq!(values.get((i + 1, 0)), Some(&Data::String((*t).into())));
        assert_eq!(values.get((i + 1, 3)), Some(&Data::String((*t).into())));
    }
    assert!(formulas.used_cells().next().is_none());
    let sheet_xml = part(&bytes, "xl/worksheets/sheet1.xml");
    assert!(!sheet_xml.contains("<f>") && !sheet_xml.contains("<hyperlink"));
}

#[test]
fn the_header_is_bold_frozen_and_filtered_and_long_text_wraps() {
    let (bytes, _) = to_xlsx(&table(vec![vec![text("a"), None, None, text("b")]])).unwrap();
    let sheet_xml = part(&bytes, "xl/worksheets/sheet1.xml");
    assert!(sheet_xml.contains(r#"state="frozen""#) && sheet_xml.contains(r#"ySplit="1""#));
    assert!(sheet_xml.contains(r#"<autoFilter ref="A1:D2""#));
    let styles = part(&bytes, "xl/styles.xml");
    assert!(styles.contains("<b/>") && styles.contains(r#"wrapText="1""#));
}

#[test]
fn an_empty_table_keeps_its_header() {
    let (bytes, warnings) = to_xlsx(&table(vec![])).unwrap();
    assert!(warnings.is_empty());
    let (_, values, _) = sheet(&bytes);
    assert_eq!(values.get_size(), (1, 4));
}

#[test]
fn what_does_not_fit_a_cell_is_cut_and_reported() {
    // Each "𝄞" takes two of the units Excel counts.
    let long = "𝄞".repeat(MAX_CELL_UNITS);
    let fits = "é".repeat(MAX_CELL_UNITS);
    let (bytes, warnings) =
        to_xlsx(&table(vec![vec![text(&fits), None, None, None], vec![None, None, None, text(&long)]])).unwrap();
    assert_eq!(warnings, vec![Warning::CellsCut { count: 1, row: 3, column: "Trecho".into() }]);
    let (_, values, _) = sheet(&bytes);
    assert_eq!(values.get((1, 0)), Some(&Data::String(fits)));
    assert_eq!(values.get((2, 3)), Some(&Data::String("𝄞".repeat(MAX_CELL_UNITS / 2))));
}

#[test]
fn control_characters_do_not_break_either_file() {
    let t = table(vec![vec![text("a\u{0}b\u{1}c\u{B}d\u{FFFF}e\tf"), None, None, text("_x0041_ <&>")]]);
    let (bytes, _) = to_xlsx(&t).unwrap();
    let (_, values, _) = sheet(&bytes);
    assert_eq!(values.get((1, 0)), Some(&Data::String("abcde\tf".into())));
    let shared = part(&bytes, "xl/sharedStrings.xml");
    // Excel reads "_x0041_" as "A" unless its underscore is escaped.
    assert!(shared.contains("_x005F_x0041_ &lt;&amp;&gt;"), "{shared}");
    let (doc, _) = to_docx(&t);
    assert!(part(&doc, "word/document.xml").contains("abcde"));
}

#[test]
fn sheet_and_file_names_are_valid() {
    assert_eq!(sheet_name("a/b\\c:d*e?f[g]h"), "a b c d e f g h");
    assert_eq!(sheet_name("  "), "Sheet1");
    assert_eq!(sheet_name("'aspas'"), "aspas");
    assert_eq!(sheet_name("History"), "History_");
    assert_eq!(sheet_name(&"é".repeat(40)).chars().count(), 31);
    assert_eq!(file_name("Trechos: A/B", "xlsx"), "Trechos A B.xlsx");
    assert_eq!(file_name("..\\..\\fora", "csv"), "fora.csv");
    assert_eq!(file_name("tabela.XLSX", "xlsx"), "tabela.xlsx");
    assert_eq!(file_name("  ", "docx"), "labiia_quali.docx");
    // Names no format accepts must not stop the export itself.
    let mut t = table(vec![]);
    t.title = "[]:*?/\\".into();
    assert!(to_xlsx(&t).is_ok());
}

#[test]
fn word_holds_every_row_on_a_landscape_page_with_a_repeated_header() {
    let rows = (0..5001).map(|i| vec![text(&format!("linha {i}")), Some(Cell::Number(2.5)), None, text("ação\nnova")]);
    let mut t = table(rows.collect());
    let (bytes, warnings) = to_docx(&t);
    assert!(warnings.contains(&Warning::LargeForWord { count: 5001 }));
    let xml = part(&bytes, "word/document.xml");
    assert_eq!(xml.matches("<w:tr>").count(), 5002);
    assert_eq!(xml.matches("<w:tblHeader/>").count(), 1);
    assert!(xml.contains("linha 5000") && xml.contains(">2.5<") && xml.contains("<w:br/>"));
    // Four columns: the page stands up.
    assert!(!xml.contains("landscape"));

    t.columns.push(column("Códigos", Kind::Text, false));
    t.rows.truncate(1);
    let xml = part(&to_docx(&t).0, "word/document.xml");
    assert!(xml.contains(r#"w:orient="landscape""#));
    // The long column is given more room than the others.
    let widths: Vec<u32> = xml
        .split(r#"<w:gridCol w:w=""#)
        .skip(1)
        .map(|s| s.split('"').next().unwrap().parse().unwrap())
        .collect();
    assert_eq!(widths.len(), 5);
    assert!(widths[3] > 2 * widths[0]);
}

#[test]
fn word_leaves_out_columns_beyond_its_limit_and_says_so() {
    let mut t = table(vec![]);
    t.columns = (0..70).map(|i| column(&format!("c{i}"), Kind::Text, false)).collect();
    t.rows = vec![(0..70).map(|i| text(&format!("v{i}"))).collect()];
    let (bytes, warnings) = to_docx(&t);
    assert_eq!(warnings, vec![Warning::ColumnsLeftOut { count: 7, max: 63 }]);
    let xml = part(&bytes, "word/document.xml");
    assert!(xml.contains(">v62<") && !xml.contains(">v63<"));
}

#[test]
fn the_table_arrives_as_the_interface_sends_it() {
    let t: Table = serde_json::from_str(
        r#"{"title":"t","columns":[{"header":"h","kind":"date","long":true,"width":90},{"header":"n","kind":"number"}],
            "rows":[["2026-03-09",1],[null,null]]}"#,
    )
    .unwrap();
    assert_eq!(t.columns[0].kind, Kind::Date);
    assert!(matches!(t.rows[0][1], Some(Cell::Number(n)) if n == 1.0));
    assert!(t.rows[1][0].is_none());
}

#[cfg(windows)]
#[test]
fn a_file_open_elsewhere_is_told_apart() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("aberto.xlsx");
    std::fs::write(&path, b"antes").unwrap();
    // As Excel holds a workbook: others may read it, not write it.
    let held = std::fs::OpenOptions::new().read(true).share_mode(1).open(&path).unwrap();
    assert_eq!(labiia_tables::write(&path, b"depois"), Err(WriteProblem::FileInUse));
    drop(held);
    assert_eq!(std::fs::read(&path).unwrap(), b"antes");
    assert_eq!(labiia_tables::write(&path, b"depois"), Ok(()));
}

/// Time and size for a large project; run with `--release -- --ignored --nocapture`.
#[test]
#[ignore = "a measurement, not a check"]
fn measure_a_large_table() {
    let words = "A entrevistada contou que a escola do bairro mudou muito depois da reforma, e que os alunos agora";
    let mut columns: Vec<Column> = (0..12).map(|i| column(&format!("Coluna {i}"), Kind::Text, false)).collect();
    columns[1].kind = Kind::Number;
    columns[2].kind = Kind::Date;
    columns[3].long = Some(true);
    let rows = (0..25_000)
        .map(|r| {
            (0..12)
                .map(|c| match c {
                    1 => Some(Cell::Number(r as f64 * 1.5)),
                    2 => text(&format!("2026-{:02}-{:02}", 1 + r % 12, 1 + r % 28)),
                    3 => text(&format!("{r}: {words} {words}.")),
                    _ => text(&format!("valor {c} {}", r % 500)),
                })
                .collect()
        })
        .collect();
    let t = Table { title: "Medida".into(), columns, rows };
    type Build = fn(&Table) -> Vec<u8>;
    let builds: [(&str, Build); 2] = [("xlsx", |t| to_xlsx(t).unwrap().0), ("docx", |t| to_docx(t).0)];
    for (name, build) in builds {
        let start = std::time::Instant::now();
        let bytes = build(&t);
        println!("{name}: {:?}, {:.1} MB", start.elapsed(), bytes.len() as f64 / 1_048_576.0);
    }
}
