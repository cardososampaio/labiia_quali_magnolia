use labiia_docx::{MAX_TABLE_ROWS, markdown_to_docx, table_to_docx, text_to_docx};
use std::io::{Cursor, Read};

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

fn part(docx: &[u8], name: &str) -> String {
    let mut zip = zip::ZipArchive::new(Cursor::new(docx)).expect("a docx is a zip");
    let mut text = String::new();
    zip.by_name(name).expect(name).read_to_string(&mut text).unwrap();
    text
}

/// Every XML part parses; returns the document part.
fn document(docx: &[u8]) -> String {
    for name in ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/numbering.xml", "word/_rels/document.xml.rels", "docProps/core.xml"] {
        let xml = part(docx, name);
        roxmltree::Document::parse(&xml).unwrap_or_else(|e| panic!("{name} is not well-formed: {e}"));
    }
    part(docx, "word/document.xml")
}

/// The text of each paragraph outside tables, with its style.
fn paragraphs(xml: &str) -> Vec<(String, String)> {
    let doc = roxmltree::Document::parse(xml).unwrap();
    doc.descendants()
        .filter(|n| n.has_tag_name((W, "p")) && !n.ancestors().any(|a| a.has_tag_name((W, "tbl"))))
        .map(|p| {
            let style = p
                .descendants()
                .find(|n| n.has_tag_name((W, "pStyle")))
                .and_then(|n| n.attribute((W, "val")))
                .unwrap_or("")
                .to_string();
            let text: String = p.descendants().filter(|n| n.has_tag_name((W, "t"))).filter_map(|n| n.text()).collect();
            (style, text)
        })
        .collect()
}

fn tables(xml: &str) -> Vec<Vec<Vec<String>>> {
    let doc = roxmltree::Document::parse(xml).unwrap();
    doc.descendants()
        .filter(|n| n.has_tag_name((W, "tbl")))
        .map(|t| {
            t.children()
                .filter(|n| n.has_tag_name((W, "tr")))
                .map(|tr| {
                    tr.children()
                        .filter(|n| n.has_tag_name((W, "tc")))
                        .map(|tc| tc.descendants().filter(|n| n.has_tag_name((W, "t"))).filter_map(|n| n.text()).collect())
                        .collect()
                })
                .collect()
        })
        .collect()
}

#[test]
fn docx_is_a_valid_zip_with_content_types_document_and_styles() {
    let docx = markdown_to_docx("# Relatório\n\nUm parágrafo.", "Relatório & resumo");
    let types = part(&docx, "[Content_Types].xml");
    assert!(types.contains("/word/document.xml"));
    assert!(types.contains("/word/styles.xml"));
    let xml = document(&docx);
    assert!(xml.contains("<w:body>") && xml.contains("<w:sectPr>"));
    assert!(part(&docx, "word/styles.xml").contains(r#"w:styleId="Heading1""#));
    assert!(part(&docx, "docProps/core.xml").contains("<dc:title>Relatório &amp; resumo</dc:title>"));
    assert_eq!(paragraphs(&xml), [("Heading1".into(), "Relatório".into()), (String::new(), "Um parágrafo.".into())]);
}

#[test]
fn headings_use_heading1_to_heading4() {
    let md = "# Um\n\n## Dois\n\n### Três\n\n#### Quatro\n\n##### Cinco\n\n###### Seis\n";
    let got: Vec<String> = paragraphs(&document(&markdown_to_docx(md, "t"))).into_iter().map(|(s, _)| s).collect();
    assert_eq!(got, ["Heading1", "Heading2", "Heading3", "Heading4", "Heading4", "Heading4"]);
}

#[test]
fn markdown_table_becomes_w_tbl_with_the_same_cells() {
    let md = "Antes\n\n| Tema | Trechos |\n|---|---:|\n| Moradia | 3 |\n| **Escola** | 12 |\n";
    let xml = document(&markdown_to_docx(md, "t"));
    assert_eq!(
        tables(&xml),
        [vec![vec!["Tema".to_string(), "Trechos".to_string()], vec!["Moradia".into(), "3".into()], vec!["Escola".into(), "12".into()]]]
    );
    // The header repeats on every page and is bold; the table is followed by a paragraph.
    assert!(xml.contains("<w:tblHeader/>"));
    assert!(xml.contains("<w:tbl>") && xml.trim_end().ends_with("</w:tbl><w:p/><w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1418\" w:right=\"1418\" w:bottom=\"1418\" w:left=\"1418\" w:header=\"709\" w:footer=\"709\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>"));
}

#[test]
fn lists_quotes_emphasis_and_code_keep_their_form() {
    let md = "- um\n- dois\n  1. primeiro\n  2. segundo\n\n3. três\n4. quatro\n\n> citação **forte** e *leve*\n\n```\nlet x = 1;\n  y\n```\n\nTexto com `codigo` e ~~riscado~~.\n";
    let xml = document(&markdown_to_docx(md, "t"));
    let ps = paragraphs(&xml);
    let texts: Vec<&str> = ps.iter().map(|(_, t)| t.as_str()).collect();
    assert_eq!(texts, ["um", "dois", "primeiro", "segundo", "três", "quatro", "citação forte e leve", "let x = 1;", "  y", "Texto com codigo e riscado."]);
    assert_eq!(ps[0].0, "ListParagraph");
    assert_eq!(ps[6].0, "Quote");
    assert_eq!(ps[7].0, "Code");
    assert!(xml.contains(r#"<w:numId w:val="1"/>"#), "bullets");
    assert!(xml.contains(r#"<w:ilvl w:val="1"/><w:numId w:val="2"/>"#), "nested numbered list");
    assert!(xml.contains(r#"<w:numId w:val="3"/>"#), "a second numbered list");
    assert!(xml.contains("<w:b/>") && xml.contains("<w:i/>") && xml.contains("<w:strike/>"));
    assert!(xml.contains("Consolas"));
    // The second numbered list starts at 3.
    let numbering = part(&markdown_to_docx(md, "t"), "word/numbering.xml");
    assert!(numbering.contains(r#"<w:num w:numId="3"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/>"#));
}

#[test]
fn special_xml_characters_and_control_characters_are_escaped() {
    let md = "# A & B <c> \"d\" 'e'\n\nTexto\u{1}com\u{8}controle\u{b}e\u{ffff} fim & mais\n\n| x<y | a&b |\n|---|---|\n| \u{0}\u{1f} | ok |\n";
    let docx = markdown_to_docx(md, "Título <com> \u{2} & coisas");
    let xml = document(&docx);
    let ps = paragraphs(&xml);
    assert_eq!(ps[0].1, "A & B <c> \"d\" 'e'");
    assert_eq!(ps[1].1, "Textocomcontrolee fim & mais");
    assert_eq!(tables(&xml)[0][0], ["x<y", "a&b"]);
    assert!(part(&docx, "docProps/core.xml").contains("Título &lt;com&gt;  &amp; coisas"));
    let plain = text_to_docx("um\u{7}\tdois\r\ntrês & <quatro>\n", "x");
    assert_eq!(
        paragraphs(&document(&plain)).into_iter().map(|(_, t)| t).collect::<Vec<_>>(),
        ["umdois", "três & <quatro>"]
    );
}

#[test]
fn html_in_markdown_is_written_as_text() {
    let md = "<script>alert(1)</script>\n\nUm <b>negrito</b> falso e <img src=x onerror=y>.\n";
    let xml = document(&markdown_to_docx(md, "t"));
    let texts: Vec<String> = paragraphs(&xml).into_iter().map(|(_, t)| t).collect();
    assert_eq!(texts, ["<script>alert(1)</script>", "Um <b>negrito</b> falso e <img src=x onerror=y>."]);
    assert!(!xml.contains("<script>") && !xml.contains("<b>"));
}

#[test]
fn a_long_table_is_truncated_with_a_note() {
    let header = vec!["n".to_string(), "texto".to_string()];
    let rows: Vec<Vec<String>> = (0..MAX_TABLE_ROWS + 7).map(|i| vec![i.to_string(), format!("linha {i}")]).collect();
    let xml = document(&table_to_docx(&header, &rows, "dados.jsonl"));
    let t = &tables(&xml)[0];
    assert_eq!(t.len(), MAX_TABLE_ROWS + 1);
    assert_eq!(t[0], header);
    assert_eq!(t[MAX_TABLE_ROWS][0], (MAX_TABLE_ROWS - 1).to_string());
    let ps = paragraphs(&xml);
    assert_eq!(ps[0], ("Heading1".into(), "dados.jsonl".into()));
    assert_eq!(ps.last().unwrap().0, "Note");
    assert!(ps.last().unwrap().1.contains(&format!("{}", MAX_TABLE_ROWS + 7)));
    // A short table has no note.
    let short = document(&table_to_docx(&header, &rows[..3], "d"));
    assert!(paragraphs(&short).iter().all(|(s, _)| s != "Note"));
    assert_eq!(tables(&short)[0].len(), 4);
}

#[test]
fn lines_of_an_html_block_keep_their_line_breaks() {
    let xml = document(&markdown_to_docx("<div>\n<p>um</p>\n</div>\n\nfim\n", "t"));
    let ps = paragraphs(&xml);
    assert_eq!(ps[0].1, "<div><p>um</p></div>");
    assert_eq!(ps[1].1, "fim");
    let doc = roxmltree::Document::parse(&xml).unwrap();
    let first = doc.descendants().find(|n| n.has_tag_name((W, "p"))).unwrap();
    assert_eq!(first.descendants().filter(|n| n.has_tag_name((W, "br"))).count(), 2);
}

#[test]
fn deeply_nested_lists_and_quotes_finish_with_well_formed_xml() {
    let lists: String = (0..200).map(|i| format!("{}- nível {i}\n", "  ".repeat(i))).collect();
    let quotes = format!("{} citação funda\n", ">".repeat(200));
    let mixed = (0..200).map(|i| if i % 2 == 0 { "> " } else { "- " }).collect::<String>() + "fundo\n";
    for md in [lists, quotes, mixed] {
        let xml = document(&markdown_to_docx(&md, "t"));
        assert!(paragraphs(&xml).iter().any(|(_, t)| t.contains("nível 199") || t.contains("citação funda") || t.contains("fundo")));
    }
}

#[test]
fn an_empty_markdown_still_makes_a_document() {
    let xml = document(&markdown_to_docx("", "vazio"));
    assert!(xml.contains("<w:p/>"));
}

/// Word picks the spelling dictionary from the document's language, which is
/// the one the program is in.
#[test]
fn the_document_is_marked_with_the_language_it_was_made_in() {
    let styles = |bytes: Vec<u8>| {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut out = String::new();
        std::io::Read::read_to_string(&mut zip.by_name("word/styles.xml").unwrap(), &mut out).unwrap();
        out
    };
    let es = labiia_docx::in_language("es", || text_to_docx("hola", "a"));
    assert!(styles(es).contains(r#"<w:lang w:val="es"/>"#));
    assert!(styles(text_to_docx("oi", "a")).contains(r#"<w:lang w:val="pt-BR"/>"#));
}
