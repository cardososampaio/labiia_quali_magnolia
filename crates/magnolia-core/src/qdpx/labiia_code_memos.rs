//! Memos on codes in the REFI-QDA XML: a `<NoteRef>` inside the `<Code>`.
//!
//! labiia_quali keeps a code memo like any other memo (`magnolia-memos.json`,
//! with `type: "code"` and the code's guid). The `<NoteRef>` is what other
//! programs see, and what brings their code memos here.

use crate::util::{get_arr, get_str, normalize_guid, stand_in_guid};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// The notes of each code, by the code's normalized guid.
pub type CodeNotes = HashMap<String, Vec<String>>;

/// The notes each code of the project refers to: its code memos.
pub fn code_notes(project: &Value) -> CodeNotes {
    let mut out = CodeNotes::new();
    for m in get_arr(project, "memos") {
        if get_str(m, "type") != Some("code") {
            continue;
        }
        let code = normalize_guid(get_str(m, "codeGuid"));
        let note = get_str(m, "guid").unwrap_or("");
        if !code.is_empty() && !note.is_empty() {
            out.entry(code).or_default().push(note.to_string());
        }
    }
    out
}

/// Adds the memo built from a `<Note>` that codes refer to. `codes` are those
/// codes' guids; a memo already anchored to a document or passage stays
/// there. Another program may hang one note on several codes: each gets a
/// memo of its own, so none loses it.
pub fn push_memo(memos: &mut Vec<Value>, mut memo: Map<String, Value>, codes: &[Value]) {
    let note = memo.get("guid").and_then(Value::as_str).unwrap_or("").to_string();
    let anchored = memo.get("type").and_then(Value::as_str) != Some("project") || memo.contains_key("_onSelection");
    let mut own = !anchored;
    let mut copies = Vec::new();
    for code in codes.iter().filter_map(Value::as_str) {
        if own {
            memo.insert("type".into(), "code".into());
            memo.insert("codeGuid".into(), code.into());
            own = false;
            continue;
        }
        let mut copy = json!({
            "guid": stand_in_guid(&format!("memo {note} on {code}")),
            "type": "code",
            "codeGuid": code,
        });
        for field in ["title", "content", "createdDateTime", "modifiedDateTime"] {
            if let Some(v) = memo.get(field) {
                copy[field] = v.clone();
            }
        }
        copies.push(copy);
    }
    memos.push(Value::Object(memo));
    memos.extend(copies);
}
