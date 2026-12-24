//! A number typed with a decimal comma reaches other programs as that number,
//! and comes back to this one as it was typed.

use magnolia_core::qdpx::{reader, writer};
use serde_json::{Map, Value, json};
use std::io::Read;
use std::path::Path;

const SOURCE: &str = "00000001-0000-4000-8000-000000000001";
const DOCUMENT: &str = "00000001-0000-4000-8000-000000000002";
const CATEGORY: &str = "00000002-0000-4000-8000-000000000001";

fn save(path: &Path, project: &Value, contents: &Map<String, Value>) {
    let mut project = project.clone();
    let opts = writer::WriteOptions { app_version: "0.0.0", editor_name: "t", ..Default::default() };
    writer::write_qdpx(path, &mut project, contents, &opts).unwrap();
}

fn qde(path: &Path) -> String {
    let mut zip = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
    let name = (0..zip.len()).filter_map(|i| zip.name_for_index(i).and_then(Result::ok).map(|n| n.into_owned())).find(|n| n.ends_with(".qde")).unwrap();
    let mut out = String::new();
    zip.by_name(&name).unwrap().read_to_string(&mut out).unwrap();
    out
}

fn floats(xml: &str) -> Vec<&str> {
    xml.split("<FloatValue>").skip(1).map(|s| s.split('<').next().unwrap()).collect()
}

fn tag(n: u32, value: &str, members: Value) -> Value {
    json!({ "guid": format!("00000003-0000-4000-8000-{n:012}"), "name": format!("Renda:{value}"), "categoryGuid": CATEGORY, "value": value, "memberSourceGuids": members, "memberCodeGuids": [] })
}

fn project() -> (Value, Map<String, Value>) {
    let answers = ["3,14", "1.234,5", "1,234", "1.234"];
    let respondents: Vec<Value> = answers
        .iter()
        .enumerate()
        .map(|(i, a)| json!({ "id": format!("r{i}"), "displayName": format!("R{i}"), "metadata": {}, "answers": { "q": a } }))
        .collect();
    let survey = json!({
        "name": "S",
        "columns": [{ "id": "c", "index": 0, "rawHeader": "Média", "rawSubhead": "Response", "cleanHeader": "Média", "cleanSubhead": "Response", "type": "numeric" }],
        "questions": [{ "id": "q", "text": "Média", "rawText": "Média", "type": "numeric", "columns": [{ "columnId": "c", "optionLabel": "Response" }] }],
        "metadataColumnIds": [],
        "respondents": respondents,
    });
    let project = json!({
        "name": "P",
        "users": [{ "guid": "00000009-0000-4000-8000-000000000001", "name": "U" }],
        "codes": [], "memos": [], "quotes": [], "savedQueries": [], "savedAnalyses": [], "logbookEntries": [], "notes": [],
        "sources": [
            { "guid": SOURCE, "name": "S", "sourceType": "survey", "selections": [], "formatData": { "survey": survey, "rawCsv": "" } },
            { "guid": DOCUMENT, "name": "D", "selections": [] },
        ],
        "tagCategories": [{ "guid": CATEGORY, "name": "Renda", "type": "numeric" }],
        "sets": [tag(1, "1,234", json!([DOCUMENT])), tag(2, "2,5", json!([DOCUMENT]))],
    });
    let mut contents = Map::new();
    contents.insert(DOCUMENT.into(), "texto".into());
    contents.insert(SOURCE.into(), "".into());
    (project, contents)
}

#[test]
fn decimal_commas_are_written_as_decimals_and_read_back_as_typed() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("p.qdpx");
    let (project, contents) = project();
    save(&path, &project, &contents);

    // The column has commas as its decimal mark, so "1,234" is 1.234 and
    // "1.234" is one thousand, two hundred and thirty-four. The category does
    // the same with its own values.
    let xml = qde(&path);
    let mut written = floats(&xml);
    written.sort();
    assert_eq!(written, ["1.234", "1.234", "1234", "1234.5", "2.5", "3.14"]);

    let read = reader::read_qdpx(&path, None).unwrap();
    let source = read["sources"].as_array().unwrap().iter().find(|s| s["sourceType"] == "survey").unwrap();
    let typed: Vec<&str> = source["formatData"]["survey"]["respondents"].as_array().unwrap().iter().map(|r| r["answers"]["q"].as_str().unwrap()).collect();
    assert_eq!(typed, ["3,14", "1.234,5", "1,234", "1.234"]);
    let mut values: Vec<&str> = read["sets"].as_array().unwrap().iter().map(|t| t["value"].as_str().unwrap()).collect();
    values.sort();
    assert_eq!(values, ["1,234", "2,5"]);
}
