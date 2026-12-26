//! Which version of Magnolia's project format a .qdpx was saved in, kept in
//! a Magnolia-only zip entry (`magnolia-format.json`) that other tools
//! ignore.
//!
//! A newer Magnolia may one day write a project in a way an older one would
//! misread, and saving would then lose what the older one didn't
//! understand. So every save records its format, and a Magnolia opens a
//! project from a newer format read-only: the writer refuses to save over
//! it, or to make a copy of it, and the app says why. Raise [`FORMAT`] only
//! when an older Magnolia would lose something by saving the new format.
//!
//! Magnolias from before this entry existed don't check it; a format change
//! has to wait until the Magnolias that do are in use.

use super::archive::{Archive, read_entry};
use serde_json::{Value, json};
use std::path::Path;

pub const FORMAT_ENTRY: &str = "magnolia-format.json";

/// The format this Magnolia writes (and reads in full).
pub const FORMAT: u64 = 1;

/// The entry's contents for a save by Magnolia `app_version`.
pub fn format_entry(app_version: &str) -> Value {
    json!({ "format": FORMAT, "savedBy": format!("Magnolia {app_version}") })
}

/// labiia_quali: the format of a project holding what only labiia_quali 0.5.1
/// and later understand (see `labiia_state.rs`). Above every format Magnolia
/// may use, so any version that checks opens it read-only; the real formats
/// go alongside, in fields of their own, and are what this program checks.
const GUARD_FORMAT: u64 = 1001;

/// labiia_quali: the entry's contents for a save of `project`.
pub fn format_entry_of(project: &Value, app_version: &str) -> Value {
    if !super::labiia_state::guarded(project) {
        return format_entry(app_version);
    }
    json!({
        "format": GUARD_FORMAT,
        "savedBy": format!("labiia_quali {app_version}"),
        "magnoliaFormat": FORMAT,
        "labiiaFormat": super::labiia_state::needed_format(project),
    })
}

/// labiia_quali: whether the entry is from a newer format than this program
/// reads: Magnolia's own number, unless the entry carries both numbers.
fn is_newer(v: &Value) -> Option<bool> {
    let number = |k: &str| v.get(k).and_then(Value::as_u64);
    match (number("magnoliaFormat"), number("labiiaFormat")) {
        (Some(magnolia), Some(labiia)) => Some(magnolia > FORMAT || labiia > super::labiia_state::LABIIA_FORMAT),
        _ => Some(number("format")? > FORMAT),
    }
}

/// A project saved in a newer format than this Magnolia's: who saved it
/// ("Magnolia 3.0.0").
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewerFormat {
    pub saved_by: String,
}

fn newer(bytes: Option<Vec<u8>>) -> Option<NewerFormat> {
    let v: Value = serde_json::from_slice(&bytes?).ok()?;
    // labiia_quali: a project this program guards is not newer than itself.
    is_newer(&v)?.then(|| NewerFormat {
        saved_by: v
            .get("savedBy")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Magnolia")
            .to_string(),
    })
}

/// The file at `path`, if it's from a newer format.
pub fn newer_format_at(path: &Path) -> Option<NewerFormat> {
    newer(read_entry(path, FORMAT_ENTRY))
}

/// An open archive, if it's from a newer format.
pub fn newer_format_in(archive: &mut Archive) -> Option<NewerFormat> {
    newer(archive.read_limited(FORMAT_ENTRY, super::archive::MAX_MARKER_READ))
}

#[cfg(test)]
mod tests {
    use super::super::labiia_state::LABIIA_FORMAT;
    use super::*;

    #[test]
    fn only_a_higher_format_is_newer() {
        let entry = |v: Value| Some(serde_json::to_vec(&v).unwrap());
        assert_eq!(newer(entry(format_entry("2.1.0"))), None);
        assert_eq!(newer(entry(json!({ "format": FORMAT + 1, "savedBy": "Magnolia 9.0.0" }))), Some(NewerFormat { saved_by: "Magnolia 9.0.0".into() }));
        assert_eq!(newer(entry(json!({ "format": FORMAT + 1 }))), Some(NewerFormat { saved_by: "Magnolia".into() }));
        // labiia_quali: a project it guards is its own, until one of the two formats grows.
        let guarded = |magnolia: u64, labiia: u64| entry(json!({ "format": GUARD_FORMAT, "savedBy": "labiia_quali 0.9.0", "magnoliaFormat": magnolia, "labiiaFormat": labiia }));
        assert_eq!(newer(guarded(FORMAT, 1)), None);
        assert_eq!(newer(guarded(FORMAT, LABIIA_FORMAT)), None);
        assert!(newer(guarded(FORMAT + 1, 1)).is_some());
        assert_eq!(newer(guarded(FORMAT, LABIIA_FORMAT + 1)), Some(NewerFormat { saved_by: "labiia_quali 0.9.0".into() }));
        // Unreadable or missing: an older Magnolia's file, not a newer one.
        assert_eq!(newer(Some(b"not json".to_vec())), None);
        assert_eq!(newer(None), None);
    }
}
