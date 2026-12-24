//! labiia_quali's relations between codes and cases as REFI-QDA `<Link>`s.
//!
//! The project file keeps the relations in `labiia-projeto/vinculos.json`
//! (see `labiia_state`). Other programs read them as `<Link>`s: one for each
//! relation, however many maps draw it. Attributes aren't something the
//! standard links, so a relation with one stays in the state only.
//!
//! The other way round, a `<Link>` between two codes that no map arrow stands
//! for, and that the state doesn't already have, becomes a relation.

use crate::util::{get_arr, get_nonempty, get_str, normalize_guid, stand_in_guid};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};

use super::labiia_state::{FIELD, LABIIA_FORMAT};

/// The top-level code cases are kept under (labiia/system-codes).
const CASES_ROOT: &str = "1AB11A00-CA5E-4000-8000-000000000001";

/// The ready-made types: guid, key, direction, and the name in each language
/// (en, pt-BR, es), to recognise it in another program's file. The guids are
/// the interface's (labiia/links/edit.ts).
const READY: [(&str, &str, &str, [&str; 3]); 6] = [
    ("1AB11A00-11CC-4000-8000-000000000001", "associated", "symmetric", ["is associated with", "está associado a", "está asociado con"]),
    ("1AB11A00-11CC-4000-8000-000000000002", "partOf", "directed", ["is part of", "é parte de", "es parte de"]),
    ("1AB11A00-11CC-4000-8000-000000000003", "causes", "directed", ["is a cause of", "é causa de", "es causa de"]),
    ("1AB11A00-11CC-4000-8000-000000000004", "contradicts", "symmetric", ["contradicts", "contradiz", "contradice"]),
    ("1AB11A00-11CC-4000-8000-000000000005", "isA", "directed", ["is a kind of", "é um tipo de", "es un tipo de"]),
    ("1AB11A00-11CC-4000-8000-000000000006", "propertyOf", "directed", ["is a property of", "é propriedade de", "es propiedad de"]),
];

/// A ready-made type's name in the interface's language.
fn ready_name(key: &str) -> String {
    use crate::message::tr;
    match key {
        "associated" => tr("linkType.associated", "is associated with", &[]),
        "partOf" => tr("linkType.partOf", "is part of", &[]),
        "causes" => tr("linkType.causes", "is a cause of", &[]),
        "contradicts" => tr("linkType.contradicts", "contradicts", &[]),
        "isA" => tr("linkType.isA", "is a kind of", &[]),
        _ => tr("linkType.propertyOf", "is a property of", &[]),
    }
}

/// Every code of the tree by normalized guid: whether it is a case.
fn codes_of(codes: &[Value], case: bool, out: &mut HashMap<String, bool>) {
    for c in codes {
        let guid = normalize_guid(get_str(c, "guid"));
        let below = case || guid == CASES_ROOT;
        out.insert(guid, case);
        codes_of(get_arr(c, "children"), below, out);
    }
}

fn state_list<'a>(project: &'a Value, field: &str) -> &'a [Value] {
    project.get(FIELD).map_or(&[], |s| get_arr(s, field))
}

/// Whether the schema takes this as a GUID.
fn is_guid(s: &str) -> bool {
    s.len() == 36 && s.bytes().enumerate().all(|(i, b)| if [8, 13, 18, 23].contains(&i) { b == b'-' } else { b.is_ascii_hexdigit() })
}

/// The `<Link>`s of the project's relations.
pub fn refi_links(project: &Value) -> Vec<Value> {
    let relations = state_list(project, "links");
    if relations.is_empty() {
        return Vec::new();
    }
    let mut codes = HashMap::new();
    codes_of(get_arr(project, "codes"), false, &mut codes);
    let own: HashMap<String, &Value> = state_list(project, "linkTypes")
        .iter()
        .map(|t| (normalize_guid(get_str(t, "guid")), t))
        .collect();
    let mut seen = HashSet::new();
    let end = |link: &Value, side: &str| -> Option<String> {
        let end = link.get(side)?;
        let guid = normalize_guid(get_str(end, "guid"));
        (get_str(end, "kind") != Some("category") && codes.contains_key(&guid)).then_some(guid)
    };
    relations
        .iter()
        .filter_map(|link| {
            let guid = normalize_guid(get_nonempty(link, "guid"));
            let (from, to) = (end(link, "from")?, end(link, "to")?);
            let type_guid = normalize_guid(get_str(link, "typeGuid"));
            let (name, direction) = match READY.iter().find(|r| r.0 == type_guid) {
                // "Associated" has no direction at all; the others are read
                // one way or both.
                Some(&(_, key, direction, _)) => (ready_name(key), if key == "associated" { "none" } else { direction }),
                None => {
                    let t = own.get(&type_guid)?;
                    (get_str(t, "name").unwrap_or("").to_string(), get_str(t, "direction").unwrap_or("none"))
                }
            };
            let direction = match direction {
                "directed" => "OneWay",
                "symmetric" => "Bidirectional",
                _ => "Associative",
            };
            if !is_guid(&guid) || !seen.insert(guid.clone()) {
                return None;
            }
            Some(json!({ "guid": guid, "name": name, "direction": direction, "originGuid": from, "targetGuid": to }))
        })
        .collect()
}

/// The guids of the relations written as `<Link>`s, for the maps' arrows to
/// point at.
pub fn link_guids(links: &[Value]) -> HashSet<String> {
    links.iter().filter_map(|l| get_str(l, "guid").map(str::to_string)).collect()
}

/// Makes relations of the file's `<Link>`s between codes that are neither a
/// map's arrow nor a relation the state already has. Reads the reader's
/// `_refiLinks` and `_refiGraphs`, after the state has been read.
pub fn read_links(project: &mut Value) {
    if get_arr(project, "_refiLinks").is_empty() {
        return;
    }
    let arrows: HashSet<String> = get_arr(project, "_refiGraphs")
        .iter()
        .flat_map(|g| get_arr(g, "edges"))
        .filter_map(|e| get_nonempty(e, "representedGuid").map(|g| normalize_guid(Some(g))))
        .collect();
    let mut codes = HashMap::new();
    codes_of(get_arr(project, "codes"), false, &mut codes);

    let mut types = state_list(project, "linkTypes").to_vec();
    let mut links = state_list(project, "links").to_vec();
    let mut type_by_name: HashMap<String, String> = READY
        .iter()
        .flat_map(|r| r.3.iter().map(move |name| (name.to_lowercase(), r.0.to_string())))
        .collect();
    for t in &types {
        if let Some(name) = get_nonempty(t, "name") {
            type_by_name.entry(name.trim().to_lowercase()).or_insert_with(|| normalize_guid(get_str(t, "guid")));
        }
    }
    let mut one_way: HashSet<String> = READY.iter().filter(|r| r.2 == "directed").map(|r| r.0.to_string()).collect();
    one_way.extend(types.iter().filter(|t| get_str(t, "direction") == Some("directed")).map(|t| normalize_guid(get_str(t, "guid"))));
    // What each relation says, to tell a repeated one.
    let says = |type_guid: &str, from: &str, to: &str, directed: bool| {
        if directed || from <= to { format!("{type_guid}|{from}|{to}") } else { format!("{type_guid}|{to}|{from}") }
    };
    let mut known_guids: HashSet<String> = links.iter().map(|l| normalize_guid(get_str(l, "guid"))).collect();
    let mut said: HashSet<String> = links
        .iter()
        .map(|l| {
            let type_guid = normalize_guid(get_str(l, "typeGuid"));
            let end = |side: &str| normalize_guid(l.get(side).and_then(|e| get_str(e, "guid")));
            says(&type_guid, &end("from"), &end("to"), one_way.contains(&type_guid))
        })
        .collect();

    let before = links.len();
    for l in get_arr(project, "_refiLinks") {
        let guid = normalize_guid(get_str(l, "guid"));
        let from = normalize_guid(get_str(l, "originGuid"));
        let to = normalize_guid(get_str(l, "targetGuid"));
        if guid.is_empty() || arrows.contains(&guid) || known_guids.contains(&guid) || from == to {
            continue;
        }
        let (Some(&from_case), Some(&to_case)) = (codes.get(&from), codes.get(&to)) else {
            continue;
        };
        let direction = match get_str(l, "direction") {
            Some("OneWay") => "directed",
            Some("Bidirectional") => "symmetric",
            _ => "none",
        };
        let name = get_str(l, "name").unwrap_or("").trim();
        // An unnamed link says only that the two are related: one with an
        // arrow keeps it, in a type of its own.
        let name = match name {
            "" if direction == "directed" => crate::message::tr("linkType.unnamed", "is linked to", &[]),
            "" => READY[0].3[0].to_string(),
            name => name.to_string(),
        };
        let type_guid = type_by_name
            .entry(name.to_lowercase())
            .or_insert_with(|| {
                let guid = stand_in_guid(&format!("relation type {}", name.to_lowercase()));
                if direction == "directed" {
                    one_way.insert(guid.clone());
                }
                types.push(json!({ "guid": guid, "name": name, "direction": direction }));
                guid
            })
            .clone();
        if !said.insert(says(&type_guid, &from, &to, one_way.contains(&type_guid))) {
            continue;
        }
        known_guids.insert(guid.clone());
        let end = |guid: &str, case: bool| json!({ "kind": if case { "case" } else { "code" }, "guid": guid });
        links.push(json!({
            "guid": guid, "typeGuid": type_guid, "from": end(&from, from_case), "to": end(&to, to_case), "createdAt": ""
        }));
    }
    if links.len() == before {
        return;
    }
    let mut state = project.get(FIELD).and_then(Value::as_object).cloned().unwrap_or_else(Map::new);
    state.insert("format".into(), json!(LABIIA_FORMAT));
    state.insert("linkTypes".into(), types.into());
    state.insert("links".into(), links.into());
    project[FIELD] = Value::Object(state);
}
