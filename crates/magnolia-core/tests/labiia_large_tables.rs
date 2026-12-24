//! A spreadsheet of 25,000 rows must open and save in a few seconds, whether
//! its rows are the records of a survey or documents of their own.
//!
//! The timings are for a release build:
//! `cargo test -p magnolia-core --release --test labiia_large_tables -- --ignored --nocapture`
//! With `LABIIA_BENCH_DIR` set, the files and what is read from them stay
//! there, to measure the interface with and to compare two versions.

use magnolia_core::qdpx::archive::Archive;
use magnolia_core::qdpx::{reader, writer};
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const ROWS: usize = 25_000;
const CODINGS: usize = 5_000;
const CODES: usize = 20;
const STAMP: &str = "2024-01-01T00:00:00.000Z";

fn guid(kind: u32, i: usize) -> String {
    format!("{kind:08X}-0000-4000-8000-{i:012X}")
}

fn answer(i: usize) -> String {
    const PARTS: [&str; 6] = [
        "O atendimento demorou mais do que o esperado",
        "a equipe explicou cada etapa com paciência",
        "faltou informação sobre os horários",
        "voltaria a usar o serviço sem dúvida",
        "o transporte até a unidade é difícil",
        "resolveram o problema no mesmo dia 😀",
    ];
    format!("{}, e {}; {}.", PARTS[i % 6], PARTS[(i / 6 + 1) % 6], PARTS[(i / 36 + 2) % 6])
}

/// The five attributes of a row: name, type and value.
fn attributes(i: usize) -> [(&'static str, &'static str, String); 5] {
    [
        ("Região", "list", ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"][i % 5].into()),
        ("Gênero", "list", ["Feminino", "Masculino", "Outro"][i % 3].into()),
        ("Idade", "numeric", (18 + i % 70).to_string()),
        ("Nota", "numeric", format!("{},{}", i % 10, i % 100)),
        ("Turma", "text", format!("Turma {}", i % 40)),
    ]
}

struct Tags {
    categories: Vec<Value>,
    /// Characteristics, each with the rows that have it.
    tags: Vec<(Value, Vec<usize>)>,
}

fn tags(rows: usize) -> Tags {
    let mut out = Tags { categories: Vec::new(), tags: Vec::new() };
    let mut seen = std::collections::HashMap::new();
    for i in 0..rows {
        for (c, (name, kind, value)) in attributes(i).into_iter().enumerate() {
            if out.categories.len() == c {
                out.categories.push(json!({ "guid": guid(0x20, c), "name": name, "type": kind }));
            }
            let at = *seen.entry((c, value.clone())).or_insert_with(|| {
                let tag = json!({
                    "guid": guid(0x21, out.tags.len()), "name": format!("{name}:{value}"),
                    "categoryGuid": guid(0x20, c), "value": value, "memberCodeGuids": [],
                });
                out.tags.push((tag, Vec::new()));
                out.tags.len() - 1
            });
            out.tags[at].1.push(i);
        }
    }
    out
}

fn codes() -> Vec<Value> {
    (0..CODES)
        .map(|c| json!({ "guid": guid(0x30, c), "name": format!("Código {c}"), "color": "#4477aa", "isCodable": true, "children": [] }))
        .collect()
}

fn coding(n: usize) -> Value {
    json!({ "guid": guid(0x50, n), "codeGuid": guid(0x30, n % CODES), "creatingUser": guid(0x01, 0), "creationDateTime": STAMP })
}

fn project(sources: Vec<Value>, tags: Tags, members: &str, member: impl Fn(usize) -> Value) -> Value {
    let sets: Vec<Value> = tags
        .tags
        .into_iter()
        .map(|(mut tag, rows)| {
            tag["memberSourceGuids"] = json!([]);
            tag[members] = rows.into_iter().map(&member).collect::<Vec<_>>().into();
            tag
        })
        .collect();
    json!({
        "name": "Planilha grande", "origin": "test",
        "users": [{ "guid": guid(0x01, 0), "name": "User" }],
        "creatingUserGUID": guid(0x01, 0), "creationDateTime": STAMP,
        "codes": codes(), "sources": sources, "sets": sets, "tagCategories": tags.categories,
        "notes": [], "savedQueries": [], "logbookEntries": [], "memos": [], "quotes": [], "savedAnalyses": [],
    })
}

/// The rows as records of a survey: one open answer, five attributes, and a
/// numeric question typed with a decimal comma.
fn survey_project(rows: usize, codings: usize) -> (Value, Map<String, Value>) {
    let source = guid(0x10, 0);
    let respondents: Vec<Value> = (0..rows)
        .map(|i| {
            json!({
                "id": guid(0x11, i), "displayName": format!("Respondente {}", i + 1),
                "metadata": { "m1": format!("ID-{i}") },
                "answers": { "q1": answer(i), "q2": format!("{},{}", i % 7, i % 10) },
            })
        })
        .collect();
    let survey = json!({
        "name": "Planilha grande",
        "columns": [
            { "id": "m1", "index": 0, "cleanHeader": "ID", "rawHeader": "ID", "type": "metadata" },
            { "id": "c1", "index": 1, "cleanHeader": "Comentário", "rawHeader": "Comentário", "type": "open-ended" },
            { "id": "c2", "index": 2, "cleanHeader": "Média", "rawHeader": "Média", "type": "numeric" },
        ],
        "metadataColumnIds": ["m1"],
        "questions": [
            { "id": "q1", "text": "Comentário", "type": "open-ended", "columns": [{ "columnId": "c1", "optionLabel": "Response" }] },
            { "id": "q2", "text": "Média", "type": "numeric", "columns": [{ "columnId": "c2", "optionLabel": "Response" }] },
        ],
        "respondents": respondents,
    });
    let mut csv = String::from("ID,Comentário,Média\n");
    for i in 0..rows {
        csv.push_str(&format!("ID-{i},\"{}\",\"{},{}\"\n", answer(i), i % 7, i % 10));
    }
    let step = (rows / codings.max(1)).max(1);
    let selections: Vec<Value> = (0..codings)
        .map(|n| {
            json!({
                "guid": guid(0x40, n), "startPosition": 2, "endPosition": 20, "name": "trecho",
                "surveyCell": { "respondentId": guid(0x11, (n * step) % rows), "questionId": "q1" },
                "codings": [coding(n)],
            })
        })
        .collect();
    let sources = vec![json!({
        "guid": source, "name": "Planilha grande", "sourceType": "survey", "selections": selections,
        "formatData": { "survey": survey, "rawCsv": csv },
    })];
    let project = project(sources, tags(rows), "memberSurveyRespondents", |i| json!({ "sourceGuid": guid(0x10, 0), "id": guid(0x11, i) }));
    let contents = Map::from_iter([(source, Value::from(csv))]);
    (project, contents)
}

/// The rows as documents, one each.
fn documents_project(rows: usize, codings: usize) -> (Value, Map<String, Value>) {
    let step = (rows / codings.max(1)).max(1);
    let mut contents = Map::new();
    let sources: Vec<Value> = (0..rows)
        .map(|i| {
            contents.insert(guid(0x60, i), answer(i).into());
            let n = i / step;
            let selections = if i % step == 0 && n < codings {
                vec![json!({ "guid": guid(0x40, n), "startPosition": 2, "endPosition": 20, "codings": [coding(n)] })]
            } else {
                vec![]
            };
            json!({ "guid": guid(0x60, i), "name": format!("Linha {}", i + 1), "selections": selections })
        })
        .collect();
    (project(sources, tags(rows), "memberSourceGuids", |i| guid(0x60, i).into()), contents)
}

fn save(path: &Path, project: &Value, contents: &Map<String, Value>) {
    let mut project = project.clone();
    let opts = writer::WriteOptions { app_version: "0.0.0-test", ..Default::default() };
    writer::write_qdpx(path, &mut project, contents, &opts).unwrap();
}

fn median(mut times: Vec<Duration>) -> Duration {
    times.sort();
    times[times.len() / 2]
}

fn timed<T>(mut run: impl FnMut() -> T) -> (Duration, T) {
    let mut times = Vec::new();
    let mut last = None;
    for _ in 0..3 {
        drop(last.take());
        let start = Instant::now();
        let out = run();
        times.push(start.elapsed());
        last = Some(out);
    }
    (median(times), last.unwrap())
}

/// The file another program would hand back: the standard's part only.
fn without_side_files(from: &Path, to: &Path) {
    let mut a = Archive::open(from).unwrap();
    let names: Vec<String> = a.names().to_vec();
    let mut out = zip::ZipWriter::new(std::fs::File::create(to).unwrap());
    for name in names.iter().filter(|n| !n.starts_with("magnolia-")) {
        let file = a.inner().by_name(name).unwrap();
        out.raw_copy_file(file).unwrap();
    }
    out.finish().unwrap();
}

fn qde(path: &Path) -> String {
    let mut a = Archive::open(path).unwrap();
    let name = a.qde_name().unwrap();
    String::from_utf8(a.read(&name).unwrap()).unwrap()
}

fn folder() -> (PathBuf, Option<tempfile::TempDir>) {
    match std::env::var_os("LABIIA_BENCH_DIR") {
        Some(d) => (d.into(), None),
        None => {
            let t = tempfile::tempdir().unwrap();
            (t.path().to_path_buf(), Some(t))
        }
    }
}

/// Saves, opens and saves again, timing each, and keeps the XML and what was
/// read.
fn measure(dir: &Path, label: &str, project: Value, contents: Map<String, Value>) {
    let path = dir.join(format!("{label}.qdpx"));
    let (first, ()) = timed(|| {
        let _ = std::fs::remove_file(&path);
        save(&path, &project, &contents)
    });
    let (open, read) = timed(|| reader::read_qdpx(&path, None).unwrap());
    let mut read = read;
    let read_contents = read.as_object_mut().unwrap().remove("sourceContents").unwrap().as_object().cloned().unwrap();
    let again = dir.join(format!("{label}-again.qdpx"));
    let (second, ()) = timed(|| {
        std::fs::copy(&path, &again).unwrap();
        save(&again, &read, &read_contents)
    });
    std::fs::write(dir.join(format!("{label}.qde")), qde(&path)).unwrap();
    std::fs::write(dir.join(format!("{label}-again.qde")), qde(&again)).unwrap();
    let foreign = dir.join(format!("{label}-foreign.qdpx"));
    without_side_files(&path, &foreign);
    let (foreign_open, foreign_read) = timed(|| reader::read_qdpx(&foreign, None).unwrap());
    std::fs::write(dir.join(format!("{label}-foreign.json")), foreign_read.to_string()).unwrap();
    read["sourceContents"] = Value::Object(read_contents);
    std::fs::write(dir.join(format!("{label}.json")), read.to_string()).unwrap();
    println!(
        "{label}: save {first:?}, open {open:?}, save again {second:?}, open without side files {foreign_open:?}, file {} KB",
        std::fs::metadata(&path).unwrap().len() / 1024
    );
}

#[test]
#[ignore = "timing: run in release"]
fn large_survey_and_large_document_list() {
    let (dir, _keep) = folder();
    let (project, contents) = survey_project(ROWS, CODINGS);
    measure(&dir, "survey-25k", project, contents);
    let (project, contents) = documents_project(ROWS, CODINGS);
    measure(&dir, "documents-25k", project, contents);
}

#[test]
fn rows_keep_their_attributes_and_codings_both_ways() {
    let (dir, _keep) = folder();
    for (label, (project, contents), members) in [
        ("survey-small", survey_project(60, 20), "memberSurveyRespondents"),
        ("documents-small", documents_project(60, 20), "memberSourceGuids"),
    ] {
        let path = dir.join(format!("{label}.qdpx"));
        save(&path, &project, &contents);
        let read = reader::read_qdpx(&path, None).unwrap();
        let count = |p: &Value| -> usize {
            p["sets"].as_array().unwrap().iter().map(|t| t[members].as_array().map_or(0, Vec::len)).sum()
        };
        assert_eq!(count(&read), count(&project), "{label}");
        let codings = |p: &Value| -> usize {
            p["sources"].as_array().unwrap().iter().flat_map(|s| s["selections"].as_array().unwrap()).count()
        };
        assert_eq!(codings(&read), 20, "{label}");
        std::fs::write(dir.join(format!("{label}.qde")), qde(&path)).unwrap();
        std::fs::write(dir.join(format!("{label}.json")), read.to_string()).unwrap();
        let foreign = dir.join(format!("{label}-foreign.qdpx"));
        without_side_files(&path, &foreign);
        let read = reader::read_qdpx(&foreign, None).unwrap();
        std::fs::write(dir.join(format!("{label}-foreign.json")), read.to_string()).unwrap();
    }
}
