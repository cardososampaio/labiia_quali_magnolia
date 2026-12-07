//! Anonymising the corpus: names the model points out and contact data the
//! program finds by itself are replaced with stable substitutes, every file
//! keeps its line count, and the table brings the original text back exactly.

use labiia_atr::anonimizar::{
    anonimizar, anonimizar_com, anonimizar_pasta, desfazer, ler_tabela, NomeIndicado, Tabela,
};
use std::path::Path;

fn nome(texto: &str, classe: &str) -> NomeIndicado {
    NomeIndicado { texto: texto.into(), classe: classe.into() }
}

fn corpus(files: &[(&str, &str)]) -> tempfile::TempDir {
    let root = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(root.path().join("corpus")).unwrap();
    for (rel, text) in files {
        let path = root.path().join("corpus").join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    root
}

fn read(root: &Path, rel: &str) -> String {
    std::fs::read_to_string(root.join("corpus-anonimizado").join(rel)).unwrap()
}

fn run(root: &Path, nomes: &[NomeIndicado]) -> Tabela {
    anonimizar(&root.join("corpus"), &root.join("corpus-anonimizado"), nomes).unwrap()
}

#[test]
fn same_name_gets_same_substitute_across_files() {
    let root = corpus(&[
        ("a.txt", "Ana falou com Bruno.\n"),
        ("sub/b.txt", "Depois Bruno e Ana foram a Curitiba.\n"),
    ]);
    let tabela = run(root.path(), &[nome("Ana", "PESSOA"), nome("Bruno", "PESSOA"), nome("Curitiba", "LOCAL")]);
    assert_eq!(read(root.path(), "a.txt"), "[PESSOA_1] falou com [PESSOA_2].\n");
    assert_eq!(read(root.path(), "sub/b.txt"), "Depois [PESSOA_2] e [PESSOA_1] foram a [LOCAL_1].\n");
    assert_eq!(tabela.len(), 3);
}

#[test]
fn desfazer_restores_original_text_exactly() {
    let original = "ANA: Olá, eu sou a Ana.\r\nana disse que a Ana Maria mora em São José dos Pinhais.\r\n\
                    Escreva para ana.souza@exemplo.com.br ou ligue (41) 99876-5432.\r\n\
                    O CPF dela é 123.456.789-09; o de João, 98765432100.\r\n";
    let root = corpus(&[("e.txt", original), ("f.txt", "Conversa com JOÃO e joão\nem são josé dos pinhais.")]);
    let tabela = run(
        root.path(),
        &[nome("Ana", "PESSOA"), nome("Ana Maria", "PESSOA"), nome("João", "PESSOA"), nome("São José dos Pinhais", "LOCAL")],
    );
    let anon = read(root.path(), "e.txt");
    for gone in ["Ana", "ANA", "ana.souza", "99876", "123.456", "98765432100", "João", "São José"] {
        assert!(!anon.contains(gone), "{gone:?} should be replaced");
    }
    assert_eq!(desfazer(&anon, &tabela), original);
    let other = read(root.path(), "f.txt");
    assert_eq!(desfazer(&other, &tabela), "Conversa com JOÃO e joão\nem são josé dos pinhais.");
    // Each spelling of a name keeps its number, so the model sees one person;
    // the spelling the model gave has the plain substitute.
    assert!(anon.starts_with("[PESSOA_1.2]: Olá, eu sou a [PESSOA_1]."));
    // Text that is not a substitute of the table is left alone.
    assert_eq!(desfazer("[nota] [PESSOA_99] [", &tabela), "[nota] [PESSOA_99] [");
}

#[test]
fn names_inside_longer_words_are_not_replaced() {
    let root = corpus(&[("a.txt", "Mariana, Anaís, Ana_b e Ana2 não são Ana. Diana viu ANA-Clara.\n")]);
    run(root.path(), &[nome("Ana", "PESSOA")]);
    assert_eq!(
        read(root.path(), "a.txt"),
        "Mariana, Anaís, Ana_b e Ana2 não são [PESSOA_1]. Diana viu [PESSOA_1.2]-Clara.\n"
    );
    // A name written with a combining accent is still one word.
    let root = corpus(&[("a.txt", "Ana\u{301}is e Ana.\n")]);
    run(root.path(), &[nome("Ana", "PESSOA")]);
    assert_eq!(read(root.path(), "a.txt"), "Ana\u{301}is e [PESSOA_1].\n");
    // A name given in composed form finds its decomposed spelling, which comes back as it was.
    let root = corpus(&[("a.txt", "Jose\u{301} e José.\n")]);
    let tabela = run(root.path(), &[nome("José", "PESSOA")]);
    let anon = read(root.path(), "a.txt");
    assert_eq!(anon, "[PESSOA_1.2] e [PESSOA_1].\n");
    assert_eq!(desfazer(&anon, &tabela), "Jose\u{301} e José.\n");
}

#[test]
fn longer_name_wins_over_its_part() {
    let root = corpus(&[("a.txt", "Ana Maria e Ana conversaram. Ana\tMaria voltou.\nAna\nMaria\n")]);
    let tabela = run(root.path(), &[nome("Ana", "PESSOA"), nome("Ana Maria", "PESSOA")]);
    let anon = read(root.path(), "a.txt");
    // The longer name is found first; a name never crosses a line break.
    assert_eq!(anon, "[PESSOA_1] e [PESSOA_2] conversaram. [PESSOA_1.2] voltou.\n[PESSOA_2]\nMaria\n");
    assert_eq!(tabela.iter().filter(|t| t.substituto.starts_with("[PESSOA_1")).count(), 2);
}

#[test]
fn line_count_of_every_file_is_unchanged() {
    let files = [
        ("lf.txt", "Ana\nBruno\n\nana@x.com\n(41) 3333-4444\n"),
        ("crlf.txt", "Ana\r\nBruno\r\n\r\nwww.site.com.br/a.\r\n"),
        ("cr.txt", "Ana\rBruno\r"),
        ("sem-fim.txt", "Ana e Bruno"),
        ("vazio.txt", ""),
    ];
    let root = corpus(&files);
    run(root.path(), &[nome("Ana", "PESSOA"), nome("Bruno", "PESSOA"), nome("Ana\nBruno", "PESSOA")]);
    for (rel, text) in files {
        let anon = read(root.path(), rel);
        for brk in ['\n', '\r'] {
            assert_eq!(anon.matches(brk).count(), text.matches(brk).count(), "{rel}");
        }
        assert_eq!(anon.lines().count(), text.lines().count(), "{rel}");
    }
    assert_eq!(read(root.path(), "crlf.txt"), "[PESSOA_1]\r\n[PESSOA_2]\r\n\r\n[CONTATO_1].\r\n");
}

#[test]
fn emails_phones_and_cpf_are_replaced_without_being_listed() {
    let text = "e-mail: fulana.tal+x@uni.edu.br\n\
                tel (41) 99999-8888, (41)3333 4444, +55 41 98888-7777, +5541977776666\n\
                cel 98765-4321; 0800 123 4567\n\
                cpf 111.222.333-44 e 55566677788\n\
                site https://exemplo.org/pagina?x=1. e www.labiia.com.br, ou labiia.org.br\n";
    let root = corpus(&[("a.txt", text)]);
    let tabela = run(root.path(), &[]);
    let anon = read(root.path(), "a.txt");
    assert_eq!(
        anon,
        "e-mail: [CONTATO_1]\n\
         tel [CONTATO_2], [CONTATO_3], [CONTATO_4], [CONTATO_5]\n\
         cel [CONTATO_6]; [CONTATO_7]\n\
         cpf [CONTATO_8] e [CONTATO_9]\n\
         site [CONTATO_10]. e [CONTATO_11], ou [CONTATO_12]\n"
    );
    assert!(tabela.iter().all(|t| t.classe == "CONTATO"));
    assert_eq!(desfazer(&anon, &tabela), text);
}

#[test]
fn plain_numbers_are_not_taken_for_contacts() {
    let text = "Em 2020-2021, p. 45-67, 1999, 12.345 pessoas, R$ 1.234,56, 3333-4444, \
                art. 5º, 10/12/2020, 123456789, nota 9.5, versão 2.3.1, arquivo.txt\n";
    let root = corpus(&[("a.txt", text)]);
    let tabela = run(root.path(), &[]);
    assert!(tabela.is_empty(), "{tabela:?}");
    assert_eq!(read(root.path(), "a.txt"), text);
}

#[test]
fn second_call_keeps_earlier_substitutes() {
    let root = corpus(&[("a.txt", "Ana, Bruno e Carla em Lapa; ana@x.com.\n"), ("b.txt", "ANA e Carla.\n")]);
    let (src, dst) = (root.path().join("corpus"), root.path().join("corpus-anonimizado"));
    let first = anonimizar_com(&src, &dst, &[nome("Ana", "PESSOA"), nome("Lapa", "LOCAL")], &Vec::new()).unwrap();
    std::fs::write(dst.join("velho.txt"), "resto").unwrap();
    let second = anonimizar_com(&src, &dst, &[nome("Carla", "PESSOA"), nome("Bruno", "PESSOA"), nome("ana", "ORG")], &first.tabela).unwrap();
    // Earlier entries come first, unchanged; numbering continues per class.
    assert_eq!(second.tabela[..first.tabela.len()], first.tabela[..]);
    assert_eq!(read(root.path(), "a.txt"), "[PESSOA_1], [PESSOA_2] e [PESSOA_3] em [LOCAL_1]; [CONTATO_1].\n");
    assert_eq!(read(root.path(), "b.txt"), "[PESSOA_1.2] e [PESSOA_3].\n");
    // The output folder holds only the corpus's files.
    assert!(!dst.join("velho.txt").exists());
    // The same names again add nothing.
    let third = anonimizar_com(&src, &dst, &[nome("Carla", "PESSOA")], &second.tabela).unwrap();
    assert_eq!(third.tabela, second.tabela);
}

#[test]
fn the_table_file_grows_across_calls_and_bad_classes_are_refused() {
    let root = corpus(&[("a.txt", "Ana e Bruno.\n")]);
    let (src, dst, file) = (root.path().join("corpus"), root.path().join("corpus-anonimizado"), root.path().join("anonimizacao.json"));
    anonimizar_pasta(&src, &dst, &file, &[nome("Ana", "PESSOA")]).unwrap();
    assert_eq!(ler_tabela(&file).unwrap().len(), 1);
    anonimizar_pasta(&src, &dst, &file, &[nome("Bruno", "PESSOA")]).unwrap();
    assert_eq!(read(root.path(), "a.txt"), "[PESSOA_1] e [PESSOA_2].\n");
    assert_eq!(ler_tabela(&file).unwrap().len(), 2);
    assert!(!root.path().join("anonimizacao.json.tmp").exists());
    let err = anonimizar_pasta(&src, &dst, &file, &[nome("Ana", "CPF")]).unwrap_err();
    assert_eq!(err, "invalid-params");
    std::fs::write(&file, "{ quebrado").unwrap();
    assert_eq!(anonimizar_pasta(&src, &dst, &file, &[]).unwrap_err(), "invalid-table");
}

#[test]
fn tool_result_does_not_echo_the_original_names() {
    let root = corpus(&[("a.txt", "Ana Beatriz falou de Curitiba com ana.b@exemplo.com.\n")]);
    let (src, dst, file) = (root.path().join("corpus"), root.path().join("corpus-anonimizado"), root.path().join("anonimizacao.json"));
    let r = anonimizar_pasta(&src, &dst, &file, &[nome("Ana Beatriz", "PESSOA"), nome("Curitiba", "LOCAL")]).unwrap();
    let reply = r.resumo();
    assert_eq!(
        reply,
        serde_json::json!({ "trocas": 3, "por_classe": { "PESSOA": 1, "LOCAL": 1, "ORG": 0, "CONTATO": 1 }, "nao_encontrados": 0 })
    );
    let text = reply.to_string().to_lowercase();
    for original in ["ana", "beatriz", "curitiba", "exemplo"] {
        assert!(!text.contains(original));
    }
    // Errors are short codes too.
    let err = anonimizar_pasta(&src, &dst, &file, &[nome("Ana Beatriz", "Fulana")]).unwrap_err();
    assert!(!err.to_lowercase().contains("ana"));
}

#[test]
fn the_spelling_the_model_gave_gets_the_plain_substitute() {
    let root = corpus(&[("a.txt", "ANA: bom dia.\nENTREVISTADORA: e a Ana?\nANA: estou aqui.\n")]);
    let tabela = run(root.path(), &[nome("Ana", "PESSOA")]);
    assert_eq!(read(root.path(), "a.txt"), "[PESSOA_1.2]: bom dia.\nENTREVISTADORA: e a [PESSOA_1]?\n[PESSOA_1.2]: estou aqui.\n");
    // The model's own prose undoes to the name as it was pointed out.
    assert_eq!(desfazer("[PESSOA_1] fala primeiro.", &tabela), "Ana fala primeiro.");
    // When the corpus lacks the given spelling, the first spelling found is plain.
    let root = corpus(&[("a.txt", "ANA e ana.\n")]);
    run(root.path(), &[nome("Ana", "PESSOA")]);
    assert_eq!(read(root.path(), "a.txt"), "[PESSOA_1] e [PESSOA_1.2].\n");
}

#[test]
fn a_large_file_and_a_very_long_line_without_contacts_succeed() {
    let paragraph = "A entrevistada contou que a escola fica perto do rio, que estudou ali por muitos anos e que, \
                     em 1998, a turma tinha 32 alunos; na página 45 do caderno há uma nota sobre isso.\n";
    let big = paragraph.repeat(1_100_000 / paragraph.len() + 1);
    let long_line: String = ["aaaa ".repeat(60_000), "a-".repeat(60_000), "a.".repeat(60_000), "1.".repeat(60_000)].concat();
    let root = corpus(&[("grande.txt", &big), ("linha.txt", &long_line)]);
    let tabela = run(root.path(), &[nome("Ana", "PESSOA")]);
    assert!(tabela.is_empty());
    assert_eq!(read(root.path(), "grande.txt"), big);
    assert_eq!(read(root.path(), "linha.txt"), long_line);
}

#[test]
fn typographic_apostrophes_and_hyphens_count_as_plain_ones() {
    let text = "D\u{2019}Ávila e D'Ávila; Ana\u{2011}Maria e Ana-Maria e Ana\u{2013}Maria.\n";
    let root = corpus(&[("a.txt", text)]);
    let tabela = run(root.path(), &[nome("D'Ávila", "PESSOA"), nome("Ana-Maria", "PESSOA")]);
    let anon = read(root.path(), "a.txt");
    assert_eq!(anon, "[PESSOA_1.2] e [PESSOA_1]; [PESSOA_2.2] e [PESSOA_2] e [PESSOA_2.3].\n");
    assert_eq!(desfazer(&anon, &tabela), text);
}

#[test]
fn names_not_found_are_counted_without_being_named() {
    let root = corpus(&[("a.txt", "Ana veio.\n")]);
    let (src, dst) = (root.path().join("corpus"), root.path().join("corpus-anonimizado"));
    let nomes = [nome("Ana", "PESSOA"), nome("Zuleica", "PESSOA"), nome("zuleica", "PESSOA"), nome("...", "ORG")];
    let r = anonimizar_com(&src, &dst, &nomes, &Vec::new()).unwrap();
    assert_eq!(r.nao_encontrados, 2);
    assert_eq!(r.resumo()["nao_encontrados"], 2);
    // A name not found takes no number.
    assert_eq!(r.tabela.len(), 1);
}

#[test]
fn more_contact_formats_are_replaced() {
    let lines = [
        "joão@uol.com.br",
        "41-99999-8888",
        "+55-41-99999-8888",
        "99999 8888",
        "41 999998888",
        "(041) 99999-8888",
        "123456789-09",
        "123 456 789 09",
        "(41) 3222-1111",
    ];
    let text: String = lines.iter().map(|l| format!("tel: {l}.\n")).collect();
    let root = corpus(&[("a.txt", &text)]);
    let tabela = run(root.path(), &[]);
    let anon = read(root.path(), "a.txt");
    let expected: String = (1..=lines.len()).map(|n| format!("tel: [CONTATO_{n}].\n")).collect();
    assert_eq!(anon, expected);
    assert_eq!(desfazer(&anon, &tabela), text);
}

#[test]
fn years_pages_isbn_and_cep_are_not_contacts() {
    let text = "ver nota (12) 2020-2021\nitem (15) 2019 2020\nISBN 978-85-359-0277-5 e 978 85 7326 981 9\n\
                ISBN 9788535902778\nCEP 80060-000, CEP 90010-150, 80060000\npp. 345-367, p. 2019-2020, 1999 2000\n\
                anos 1990-1995 e (1998) 2001\n";
    let root = corpus(&[("a.txt", text)]);
    let tabela = run(root.path(), &[]);
    assert!(tabela.is_empty(), "{tabela:?}");
    assert_eq!(read(root.path(), "a.txt"), text);
}

#[test]
fn the_model_can_point_out_a_contact_the_patterns_missed() {
    let root = corpus(&[("a.txt", "Fale com @fulana_tal ou no ramal 4321.\n")]);
    let tabela = run(root.path(), &[nome("fulana_tal", "CONTATO"), nome("ramal 4321", "CONTATO")]);
    let anon = read(root.path(), "a.txt");
    assert_eq!(anon, "Fale com @[CONTATO_1] ou no [CONTATO_2].\n");
    assert_eq!(desfazer(&anon, &tabela), "Fale com @fulana_tal ou no ramal 4321.\n");
    // A later call keeps replacing it.
    let (src, dst) = (root.path().join("corpus"), root.path().join("corpus-anonimizado"));
    anonimizar_com(&src, &dst, &[], &tabela).unwrap();
    assert_eq!(read(root.path(), "a.txt"), anon);
}

#[test]
fn a_longer_name_added_later_wins_over_its_part_given_earlier() {
    let root = corpus(&[("a.txt", "Ana Maria chegou; Ana saiu.\n")]);
    let (src, dst) = (root.path().join("corpus"), root.path().join("corpus-anonimizado"));
    let first = anonimizar_com(&src, &dst, &[nome("Ana", "PESSOA")], &Vec::new()).unwrap();
    assert_eq!(read(root.path(), "a.txt"), "[PESSOA_1] Maria chegou; [PESSOA_1] saiu.\n");
    let second = anonimizar_com(&src, &dst, &[nome("Ana Maria", "PESSOA")], &first.tabela).unwrap();
    let anon = read(root.path(), "a.txt");
    assert_eq!(anon, "[PESSOA_2] chegou; [PESSOA_1] saiu.\n");
    assert_eq!(desfazer(&anon, &second.tabela), "Ana Maria chegou; Ana saiu.\n");
}

#[test]
fn a_name_next_to_a_carriage_return_is_replaced_without_crossing_it() {
    let text = "Ana\rMaria\rAna Maria\r\rfim Ana\r";
    let root = corpus(&[("cr.txt", text)]);
    let tabela = run(root.path(), &[nome("Ana Maria", "PESSOA"), nome("Ana", "PESSOA")]);
    let anon = read(root.path(), "cr.txt");
    // Numbers follow the order names are first found in the corpus.
    assert_eq!(anon, "[PESSOA_1]\rMaria\r[PESSOA_2]\r\rfim [PESSOA_1]\r");
    assert_eq!(anon.matches('\r').count(), text.matches('\r').count());
    assert_eq!(desfazer(&anon, &tabela), text);
}

#[test]
fn a_leftover_temporary_folder_never_becomes_the_copy_and_the_table_comes_first() {
    let root = corpus(&[("a.txt", "Ana.\n")]);
    let (src, dst, file) = (root.path().join("corpus"), root.path().join("corpus-anonimizado"), root.path().join("anonimizacao.json"));
    std::fs::create_dir_all(root.path().join("corpus-anonimizado.tmp")).unwrap();
    std::fs::write(root.path().join("corpus-anonimizado.tmp/sobra.txt"), "Ana").unwrap();
    std::fs::create_dir_all(root.path().join("corpus-anonimizado.old")).unwrap();
    std::fs::write(root.path().join("anonimizacao.json.tmp"), "{ quebrado").unwrap();
    anonimizar_pasta(&src, &dst, &file, &[nome("Ana", "PESSOA")]).unwrap();
    let names: Vec<_> = std::fs::read_dir(&dst).unwrap().map(|e| e.unwrap().file_name()).collect();
    assert_eq!(names, ["a.txt"]);
    assert!(!root.path().join("corpus-anonimizado.tmp").exists());
    assert!(!root.path().join("corpus-anonimizado.old").exists());
    assert_eq!(ler_tabela(&file).unwrap().len(), 1);
    // A table that cannot be saved stops the call before the copy changes.
    std::fs::remove_file(&file).unwrap();
    std::fs::create_dir_all(&file).unwrap();
    std::fs::write(root.path().join("corpus/b.txt"), "Ana de novo.\n").unwrap();
    assert!(anonimizar_pasta(&src, &dst, &file, &[nome("Ana", "PESSOA")]).is_err());
    assert!(!dst.join("b.txt").exists());
}

#[test]
fn the_tool_description_warns_about_names_that_are_common_words() {
    let d = labiia_atr::DESCRICAO_ANONIMIZAR;
    assert!(d.contains("palavra comum") && d.contains("CONTATO") && d.contains("nao_encontrados"));
}
