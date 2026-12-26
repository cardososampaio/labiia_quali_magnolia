//! What labiia_quali adds to a project (cases, extraction records, relations,
//! attribute descriptions, sensitive passages, the project's history), inside
//! the project file.
//!
//! The interface keeps all of it in one field of the project, `labiiaState`.
//! In the file each part has its own entry in `labiia-projeto/`, which other
//! REFI-QDA programs ignore; a part with nothing in it has no entry, so a
//! project that uses none of these features is saved as before.
//!
//! Programs that don't know these entries drop them when they save. Losing
//! researcher's work that way is what [`guarded`] prevents: a project with
//! any of the parts it lists is saved in a format that Magnolia 2.3 and
//! labiia_quali 0.4.0 and later open read-only (see `format.rs`).

use super::archive::Archive;
use super::archive_write::AtomicZip;
use serde_json::{Map, Value, json};

/// Where the interface keeps this state in the project it saves and opens.
pub const FIELD: &str = "labiiaState";
/// The highest version of what labiia_quali adds that this program reads in full.
pub const LABIIA_FORMAT: u64 = 2;
/// The version of a project that uses nothing newer than labiia_quali 0.5.3 knows.
pub const BASE_FORMAT: u64 = 1;

const FOLDER: &str = "labiia-projeto/";
const FORMAT_PART: &str = "labiia-projeto/formato.json";

/// The entry of each part, with the fields of the state it holds.
const PARTS: [(&str, &[&str]); 8] = [
    ("casos.json", &["cases"]),
    ("atributos.json", &["attributeMeta"]),
    ("fichas.json", &["recordTypes", "records"]),
    ("vinculos.json", &["linkTypes", "links"]),
    ("citacoes.json", &["citations"]),
    ("mascaramento.json", &["redaction"]),
    ("historico.json", &["events"]),
    ("preferencias.json", &["defaults", "tables"]),
];

/// The fields whose loss would be lost work. The history and the choice of
/// text unit of a spreadsheet are not: on their own they don't stop an older
/// version from editing the project. Nor are an attribute's settings (one
/// value or many, a checkbox, which one says what was read), which come with
/// every spreadsheet imported and take a click to set again: only what
/// people wrote about it is (see [`ATTRIBUTE_WORK`]).
const GUARDED: [&str; 6] = ["cases", "attributeMeta", "recordTypes", "records", "links", "redaction"];

/// What an attribute's entry may hold that can't be worked out again: its
/// description, and who was marked "not informed" or "not applicable".
const ATTRIBUTE_WORK: [&str; 2] = ["description", "absent"];

/// Whether a value holds anything: an object or list counts by its contents.
fn holds(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(_) => true,
        Value::String(s) => !s.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(o) => o.values().any(holds),
    }
}

/// Like [`holds`], but any entry of a map keyed by guid counts, even one
/// with empty contents (a case with no alias yet is still a case).
fn has(state: &Value, field: &str) -> bool {
    match state.get(field) {
        Some(Value::Object(o)) if field == "cases" => !o.is_empty(),
        Some(v) => holds(v),
        None => false,
    }
}

fn has_work(state: &Value, field: &str) -> bool {
    if field != "attributeMeta" {
        return has(state, field);
    }
    state.get(field).and_then(Value::as_object).is_some_and(|all| {
        all.values().any(|meta| ATTRIBUTE_WORK.iter().any(|f| meta.get(*f).is_some_and(holds)))
    })
}

/// Whether a Framework Matrix has rows by case. Versions up to 0.5.3 don't
/// show them, and deleting any other row there erases what was written in them.
fn has_case_rows(config: Option<&Value>) -> bool {
    config
        .and_then(|c| c.get("rows"))
        .and_then(Value::as_array)
        .is_some_and(|rows| rows.iter().any(|r| matches!(r.get("kind").and_then(Value::as_str), Some("case" | "caseTag" | "caseCategory"))))
}

/// The version a project needs to be edited without loss: only one that uses
/// something new asks for a new program, so all others go on opening, and
/// saving, in the versions people have.
pub fn needed_format(project: &Value) -> u64 {
    let list = |v: Option<&Value>, key: &str| v.and_then(|v| v.get(key)).and_then(Value::as_array).cloned().unwrap_or_default();
    let saved = list(Some(project), "savedAnalyses").iter().any(|a| has_case_rows(a.get("config")));
    // A matrix not saved yet is in the project too, in its tab.
    let open = list(project.get("tabState"), "openTabs").iter().any(|t| has_case_rows(t.get("adhocConfig")));
    // Versions up to 0.5.3 don't know the passages cited in a cell, and drop them.
    let cited = project.get(FIELD).is_some_and(|state| has(state, "citations"));
    if saved || open || cited { LABIIA_FORMAT } else { BASE_FORMAT }
}

/// Whether an older version saving over this project would lose work.
pub fn guarded(project: &Value) -> bool {
    needed_format(project) > BASE_FORMAT
        || project
            .get(FIELD)
            .is_some_and(|state| GUARDED.iter().any(|f| has_work(state, f)))
}

/// Writes the parts of the state that hold something.
pub fn write_state(project: &Value, zip: &mut AtomicZip) -> std::io::Result<()> {
    let Some(state) = project.get(FIELD).filter(|v| v.is_object()) else {
        return Ok(());
    };
    let mut wrote = false;
    for (name, fields) in PARTS {
        let part: Map<String, Value> = fields
            .iter()
            .filter(|f| has(state, f))
            .map(|f| (f.to_string(), state[*f].clone()))
            .collect();
        if !part.is_empty() {
            zip.add(&format!("{FOLDER}{name}"), Value::Object(part).to_string().as_bytes())?;
            wrote = true;
        }
    }
    if wrote {
        zip.add(FORMAT_PART, json!({ "format": needed_format(project) }).to_string().as_bytes())?;
    }
    Ok(())
}

/// Reads the state back into the project, when the file has any. A part that
/// can't be read is left out; the others still come back.
pub fn read_state(project: &mut Value, zip: &mut Archive) {
    let mut state = Map::new();
    for (name, fields) in PARTS {
        let Some(Value::Object(part)) = zip
            .read(&format!("{FOLDER}{name}"))
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        else {
            continue;
        };
        for f in fields {
            if let Some(v) = part.get(*f) {
                state.insert(f.to_string(), v.clone());
            }
        }
    }
    if state.is_empty() {
        return;
    }
    state.insert("format".into(), json!(BASE_FORMAT));
    if let Some(o) = project.as_object_mut() {
        o.insert(FIELD.into(), Value::Object(state));
    }
}
