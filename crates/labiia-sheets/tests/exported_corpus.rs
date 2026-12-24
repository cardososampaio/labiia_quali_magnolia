//! The corpus the program exports is read back by its own importer: one row
//! per text, its variables in columns, its text whole. The file is the one
//! the interface's tests write it to be.

use labiia_sheets::{Options, is_iramuteq, read};

const CORPUS: &str = include_str!("../../../test/fixtures/iramuteq-export.txt");

#[test]
fn an_exported_corpus_comes_back_text_by_text() {
    let bytes = CORPUS.replace("\r\n", "\n").into_bytes();
    assert!(is_iramuteq(&bytes));
    let table = read(&bytes, "txt", &Options::default()).unwrap();
    assert_eq!(table.kind, "iramuteq");
    let text = table.text_column.unwrap();
    // A line marked on export doesn't start another text or a theme.
    assert_eq!(table.rows.len(), 4);
    assert_eq!(table.theme_column, None);
    let column = |name: &str| table.rows[0].iter().position(|h| h == name).unwrap();
    assert_eq!(table.rows[1][text], "Uma entrevista.\n· **** *nao_eh variável\n·   -*nem tema\nfim **** no meio.");
    assert_eq!(table.rows[2][text], "água ruim 😀\nmuito cara");
    assert_eq!(table.rows[2][column("cidade2")], "riodejaneiro");
    assert_eq!(table.rows[3][column("cidade")], "saopaulo; saopaulo2");
    assert_eq!(table.rows[1][column("pasta")], "saopaulo");
}
