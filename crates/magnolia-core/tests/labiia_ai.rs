//! The working files of each AI analysis (labiia_quali) travel inside the
//! project file, under `labiia-ia/<id>/`, so the analysis can be read on
//! another machine. Only the index comes back when a project opens; the files
//! are written to disk only on request, through validated names and within
//! fixed limits, because the reader also runs when comparing projects.

mod common;
use common::*;
use magnolia_core::qdpx::archive::Archive;
use magnolia_core::qdpx::labiia_ai;
use magnolia_core::qdpx::reader::read_qdpx;
use magnolia_core::qdpx::writer::{WriteOptions, write_qdpx};
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

const BINARY: &[u8] = &[0, 159, 146, 150, 255, 10, 13];

fn opts<'a>() -> WriteOptions<'a> {
    // The test projects have no documents or codes; saving them again is allowed.
    WriteOptions { app_version: APP_VERSION, editor_name: "", allow_empty: true, ..Default::default() }
}

fn put(dir: &Path, rel: &str, bytes: &[u8]) {
    let target = dir.join(rel);
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();
    std::fs::write(target, bytes).unwrap();
}

/// A work folder as the program and the model leave it.
fn work_folder(root: &Path, id: &str) -> PathBuf {
    let dir = root.join("ia-analises").join(id);
    put(&dir, "labiia-manifesto.json", b"{\"id\":\"a1\"}");
    put(&dir, "subagentes.jsonl", b"{\"n\":1}\n");
    put(&dir, "anonimizacao.json", b"{}");
    put(&dir, "saida/F1_familiarizacao.md", "# Familiarização\nOlá".as_bytes());
    put(&dir, "saida/tabela.bin", BINARY);
    put(&dir, "nested/corpus/kept.md", b"kept");
    put(&dir, "estado.json", b"{\"step\":3}");
    put(&dir, "estado.json.tmp", b"{broken");
    put(&dir, "estado.json.12-3.tmp", b"{broken");
    put(&dir, "skill/SKILL.md", b"skill");
    put(&dir, "corpus/d1.txt", b"corpus text");
    put(&dir, "corpus-anonimizado/d1.txt", b"anonymised");
    // The anonymisation's temporary and previous copies, as one run leaves them.
    put(&dir, "corpus-anonimizado.tmp/d1.txt", b"anonymised");
    put(&dir, "corpus-anonimizado.old/d1.txt", b"anonymised");
    put(&dir, "anonimizacao.json.tmp", b"{}");
    dir
}

fn index_entry(id: &str, dir: Option<&Path>) -> Value {
    let mut a = json!({
        "id": id, "kind": "atr", "createdAt": "2026-12-05T10:00:00Z", "service": "chatgpt",
        "model": "gpt-5", "question": "Q?", "status": "done", "anonymize": false,
        "proposalsDelivered": false
    });
    if let Some(d) = dir {
        a["dir"] = d.to_string_lossy().into_owned().into();
    }
    a
}

fn project(analyses: Vec<Value>) -> Value {
    json!({
        "name": "IA", "origin": "test", "users": [], "codes": [], "sources": [], "sets": [], "notes": [],
        "labiiaAi": { "projectId": "6f1c2a7e-0b7d-4c8e-9a51-2f7c1d3e4b5a", "analyses": analyses }
    })
}

fn names(path: &Path) -> Vec<String> {
    Archive::open(path).unwrap().names().to_vec()
}

fn ai_names(path: &Path) -> Vec<String> {
    let mut n: Vec<String> = names(path).into_iter().filter(|n| n.starts_with("labiia-ia/")).collect();
    n.sort();
    n
}

#[test]
fn analysis_files_survive_save_and_reopen() {
    let d = temp();
    let dir = work_folder(d.path(), "a1");
    let path = p(&d, "ia.qdpx");
    write_qdpx(&path, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &opts()).unwrap();

    let back = read_qdpx(&path, None).unwrap();
    // The index comes back as saved, without the machine's folder.
    assert_eq!(back["labiiaAi"], project(vec![index_entry("a1", None)])["labiiaAi"]);

    let dest = d.path().join("restored");
    std::fs::create_dir_all(&dest).unwrap();
    let mut zip = Archive::open(&path).unwrap();
    let count = labiia_ai::extract(&mut zip, "a1", &dest).unwrap();
    assert_eq!(count, 6);
    for rel in [
        "labiia-manifesto.json",
        "subagentes.jsonl",
        "anonimizacao.json",
        "saida/F1_familiarizacao.md",
        "saida/tabela.bin",
        "nested/corpus/kept.md",
    ] {
        assert_eq!(std::fs::read(dest.join(rel)).unwrap(), std::fs::read(dir.join(rel)).unwrap(), "{rel}");
    }
}

#[test]
fn saving_without_the_work_folder_carries_the_files_forward() {
    let d = temp();
    let dir = work_folder(d.path(), "a1");
    let path = p(&d, "ia.qdpx");
    write_qdpx(&path, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &opts()).unwrap();
    let before = ai_names(&path);

    // Another machine (no folder) saves the project again, in place...
    std::fs::remove_dir_all(&dir).unwrap();
    let mut reopened = read_qdpx(&path, None).unwrap();
    write_qdpx(&path, &mut reopened, &Map::new(), &opts()).unwrap();
    assert_eq!(ai_names(&path), before);
    assert_eq!(zip_entry(&path, "labiia-ia/a1/saida/tabela.bin").unwrap(), BINARY);

    // ...and with Save As, from the previous file.
    let second = p(&d, "copia.qdpx");
    let o = WriteOptions { carry_forward_from: Some(&path), ..opts() };
    write_qdpx(&second, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &o).unwrap();
    assert_eq!(ai_names(&second), before);
}

#[test]
fn unpack_writes_nothing_to_disk() {
    let d = temp();
    let path = p(&d, "ia.qdpx");
    let index = json!({ "projectId": "p-1", "analyses": [index_entry("a1", None)] });
    make_zip(
        &path,
        &[
            ("project.qde", b"<Project name=\"IA\"></Project>"),
            ("labiia-ia/analises.json", index.to_string().as_bytes()),
            ("labiia-ia/a1/saida/a.md", b"a"),
        ],
    );
    let listing = |root: &Path| {
        let mut all: Vec<PathBuf> = walk(root);
        all.sort();
        all
    };
    let before = listing(d.path());
    let mut zip = Archive::open(&path).unwrap();
    assert_eq!(labiia_ai::unpack(&mut zip), Some(index.clone()));
    drop(zip);
    assert_eq!(read_qdpx(&path, None).unwrap()["labiiaAi"], index);
    assert_eq!(listing(d.path()), before);
}

fn walk(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for e in std::fs::read_dir(root).unwrap().flatten() {
        let path = e.path();
        if path.is_dir() {
            out.extend(walk(&path));
        }
        out.push(path);
    }
    out
}

#[test]
fn tampered_entries_are_ignored() {
    let d = temp();
    let path = p(&d, "ia.qdpx");
    let index = json!({ "projectId": "p-1", "analyses": [
        index_entry("a", None),
        index_entry("a/b", None),
        index_entry("../x", None),
        { "id": "k", "kind": "other" },
        { "id": "t", "kind": "tf" },
        { "id": "d", "kind": "ad" },
        "not an object"
    ] });
    make_zip(
        &path,
        &[
            ("project.qde", b"<Project name=\"IA\"></Project>"),
            ("labiia-ia/analises.json", index.to_string().as_bytes()),
            ("labiia-ia/../../x.md", b"x"),
            ("labiia-ia/a/../../x", b"x"),
            ("labiia-ia/a/CON.md", b"x"),
            ("labiia-ia/a/sub/lpt1.txt", b"x"),
            ("labiia-ia/a/C:x.md", b"x"),
            ("labiia-ia/a/a\\..\\..\\x.md", b"x"),
            ("labiia-ia/a//x.md", b"x"),
            ("labiia-ia/a/SKILL/SKILL.md", b"x"),
            ("labiia-ia/a/Estado.json", b"x"),
            ("labiia-ia/a/ok.md", b"ok"),
        ],
    );
    let mut zip = Archive::open(&path).unwrap();
    let back = labiia_ai::unpack(&mut zip).unwrap();
    let ids: Vec<&str> = back["analyses"].as_array().unwrap().iter().map(|a| a["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["a", "t", "d"]);

    let dest = d.path().join("box").join("dest");
    std::fs::create_dir_all(&dest).unwrap();
    assert_eq!(labiia_ai::extract(&mut zip, "a", &dest).unwrap(), 1);
    assert_eq!(std::fs::read(dest.join("ok.md")).unwrap(), b"ok");
    assert_eq!(walk(&d.path().join("box")), vec![dest.join("ok.md"), dest.clone()]);
    assert!(!d.path().join("x.md").exists() && !d.path().join("x").exists());
    assert!(labiia_ai::extract(&mut zip, "a/b", &dest).is_err());
    assert!(labiia_ai::extract(&mut zip, "..", &dest).is_err());
}

#[test]
fn extract_stops_at_the_file_and_size_limits() {
    let d = temp();
    // More files than allowed.
    let many = p(&d, "many.qdpx");
    let entries: Vec<(String, Vec<u8>)> =
        (0..labiia_ai::MAX_FILES + 5).map(|n| (format!("labiia-ia/m/f{n:05}.md"), b"x".to_vec())).collect();
    let refs: Vec<(&str, &[u8])> = entries.iter().map(|(n, b)| (n.as_str(), b.as_slice())).collect();
    make_zip(&many, &refs);
    let dest = d.path().join("many");
    std::fs::create_dir_all(&dest).unwrap();
    let mut zip = Archive::open(&many).unwrap();
    assert_eq!(labiia_ai::extract(&mut zip, "m", &dest).unwrap(), labiia_ai::MAX_FILES);

    // A file over the per-file size is skipped; the total stops the rest.
    let big = p(&d, "big.qdpx");
    let full = vec![b'a'; labiia_ai::MAX_FILE_BYTES as usize];
    let over = vec![b'a'; labiia_ai::MAX_FILE_BYTES as usize + 1];
    let fits = (labiia_ai::MAX_TOTAL_BYTES / labiia_ai::MAX_FILE_BYTES) as usize;
    let mut entries: Vec<(String, &[u8])> = vec![("labiia-ia/b/0-over.bin".into(), over.as_slice())];
    for n in 0..fits + 2 {
        entries.push((format!("labiia-ia/b/f{n:03}.bin"), full.as_slice()));
    }
    // After the total is reached nothing more is read, not even a small file.
    entries.push(("labiia-ia/b/zz-small.md".into(), b"ok".as_slice()));
    let refs: Vec<(&str, &[u8])> = entries.iter().map(|(n, b)| (n.as_str(), *b)).collect();
    make_zip(&big, &refs);
    let dest = d.path().join("big");
    std::fs::create_dir_all(&dest).unwrap();
    let mut zip = Archive::open(&big).unwrap();
    assert_eq!(labiia_ai::extract(&mut zip, "b", &dest).unwrap(), fits);
    assert!(!dest.join("0-over.bin").exists());
    assert!(!dest.join("zz-small.md").exists());
}

#[test]
fn state_skill_and_corpus_are_not_packed() {
    let d = temp();
    let dir = work_folder(d.path(), "a1");
    let path = p(&d, "ia.qdpx");
    write_qdpx(&path, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &opts()).unwrap();
    assert_eq!(
        ai_names(&path),
        [
            "labiia-ia/a1/anonimizacao.json",
            "labiia-ia/a1/labiia-manifesto.json",
            "labiia-ia/a1/nested/corpus/kept.md",
            "labiia-ia/a1/saida/F1_familiarizacao.md",
            "labiia-ia/a1/saida/tabela.bin",
            "labiia-ia/a1/subagentes.jsonl",
            "labiia-ia/analises.json",
        ]
    );
}

#[test]
fn project_without_ai_analyses_saves_as_before() {
    let d = temp();
    let path = p(&d, "plain.qdpx");
    let mut proj = project(vec![]);
    proj.as_object_mut().unwrap().remove("labiiaAi");
    write_qdpx(&path, &mut proj, &Map::new(), &opts()).unwrap();
    assert!(ai_names(&path).is_empty());
    assert!(read_qdpx(&path, None).unwrap().get("labiiaAi").is_none());
}

#[test]
fn a_dir_sent_by_the_window_is_discarded() {
    // The index written to the file never keeps a folder of this machine.
    let d = temp();
    let dir = work_folder(d.path(), "a1");
    let path = p(&d, "ia.qdpx");
    write_qdpx(&path, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &opts()).unwrap();
    let stored: Value = serde_json::from_slice(&zip_entry(&path, "labiia-ia/analises.json").unwrap()).unwrap();
    assert!(stored["analyses"][0].get("dir").is_none());
    assert!(!String::from_utf8_lossy(&zip_entry(&path, "labiia-ia/analises.json").unwrap())
        .contains("ia-analises"));
}

#[test]
fn ordinary_names_written_by_the_model_survive_save_and_reopen() {
    let d = temp();
    let dir = d.path().join("ia-analises").join("a1");
    let nfd = "Familiariza\u{63}\u{327}a\u{303}o.md";
    for name in ["notas (1).md", "resumo, final.md", "d'água.md", "F2 [rodada 1].md", "a+b.md", nfd] {
        put(&dir, &format!("saida/{name}"), name.as_bytes());
    }
    let path = p(&d, "ia.qdpx");
    write_qdpx(&path, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &opts()).unwrap();
    let mut zip = Archive::open(&path).unwrap();
    let dest = d.path().join("restored");
    std::fs::create_dir_all(&dest).unwrap();
    assert_eq!(labiia_ai::extract(&mut zip, "a1", &dest).unwrap(), 6);
    for name in ["notas (1).md", "resumo, final.md", "d'água.md", "F2 [rodada 1].md", "a+b.md"] {
        assert_eq!(std::fs::read(dest.join("saida").join(name)).unwrap(), name.as_bytes(), "{name}");
    }
    // The decomposed name is saved and written back composed (NFC).
    assert!(zip.has("labiia-ia/a1/saida/Familiarização.md"));
    assert_eq!(std::fs::read(dest.join("saida/Familiarização.md")).unwrap(), nfd.as_bytes());
}

#[test]
fn names_other_systems_cannot_keep_are_refused_by_the_shared_rule() {
    for bad in ["a<b.md", "a>b.md", "a\"b.md", "a|b.md", "a?b.md", "a*b.md", "a:b", r"a\b", "x\ty", "CON.md",
                "com\u{b9}", "a./b", "a /b", "a//b", "..", ".", "", "a/../b"] {
        assert!(labiia_ai::path_parts(bad).is_none(), "{bad:?}");
    }
    assert_eq!(labiia_ai::path_parts("saida/notas (1).md").unwrap(), ["saida", "notas (1).md"]);
    assert!(labiia_ai::path_parts(&"n".repeat(121)).is_none());
    assert!(labiia_ai::path_parts(&vec!["b"; 17].join("/")).is_none());
}

#[test]
fn pack_skips_what_does_not_fit_and_says_which_files() {
    use magnolia_core::qdpx::archive_write::AtomicZip;
    let d = temp();
    let dir = d.path().join("ia-analises").join("a1");
    let big = vec![b'a'; labiia_ai::MAX_FILE_BYTES as usize + 1];
    put(&dir, "a-grande.bin", &big);
    put(&dir, "b-pequeno.md", b"small");
    let long = format!("{}.md", "c".repeat(121));
    put(&dir, &long, b"x"); // a name longer than the shared rule allows
    put(&dir, "estado.json", b"{}"); // left out by rule, not reported
    let path = p(&d, "pack.qdpx");
    let ai = project(vec![index_entry("a1", Some(&dir))])["labiiaAi"].clone();
    let mut zip = AtomicZip::create(&path).unwrap();
    let packed = labiia_ai::pack(&ai, &mut zip, &path).unwrap();
    zip.commit().unwrap();
    // A file after a large one still goes in.
    assert_eq!(zip_entry(&path, "labiia-ia/a1/b-pequeno.md").unwrap(), b"small");
    let mut skipped = packed.skipped.clone();
    skipped.sort();
    assert_eq!(skipped, ["a1/a-grande.bin".to_string(), format!("a1/{long}")]);
    assert!(packed.index["analyses"][0].get("dir").is_none());
}

#[test]
fn a_save_keeps_what_it_left_out_for_that_project_file_until_the_next_save() {
    let d = temp();
    let dir = d.path().join("ia-analises").join("a1");
    put(&dir, "a-grande.bin", &vec![b'a'; labiia_ai::MAX_FILE_BYTES as usize + 1]);
    put(&dir, "b-pequeno.md", b"small");
    let path = p(&d, "aviso.qdpx");
    let other = p(&d, "outro.qdpx");
    write_qdpx(&path, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &opts()).unwrap();
    assert_eq!(labiia_ai::skipped_for(&path), ["a1/a-grande.bin"]);
    assert!(labiia_ai::skipped_for(&other).is_empty());
    // Once the file fits, the next save of the project reports nothing.
    std::fs::remove_file(dir.join("a-grande.bin")).unwrap();
    write_qdpx(&path, &mut project(vec![index_entry("a1", Some(&dir))]), &Map::new(), &opts()).unwrap();
    assert!(labiia_ai::skipped_for(&path).is_empty());
}

#[test]
fn extract_examines_a_bounded_number_of_entries() {
    let d = temp();
    let path = p(&d, "noisy.qdpx");
    let mut entries: Vec<(String, Vec<u8>)> =
        (0..labiia_ai::MAX_ENTRIES_EXAMINED).map(|n| (format!("labiia-ia/n/{n:05}?.md"), b"x".to_vec())).collect();
    entries.push(("labiia-ia/n/zz-ok.md".into(), b"ok".to_vec()));
    let refs: Vec<(&str, &[u8])> = entries.iter().map(|(n, b)| (n.as_str(), b.as_slice())).collect();
    make_zip(&path, &refs);
    let dest = d.path().join("dest");
    std::fs::create_dir_all(&dest).unwrap();
    let mut zip = Archive::open(&path).unwrap();
    assert_eq!(labiia_ai::extract(&mut zip, "n", &dest).unwrap(), 0);
}
