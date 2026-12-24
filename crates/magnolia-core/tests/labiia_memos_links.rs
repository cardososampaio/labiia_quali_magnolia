//! Code memos (`<NoteRef>` in `<Code>`) and relations (`<Link>`) in the
//! project file: what other programs see of them, and what arrives from
//! theirs.
mod common;
use common::*;
use magnolia_core::qdpx::codebook::serialize_codebook;
use magnolia_core::qdpx::reader::read_qdpx;
use magnolia_core::qdpx::writer::{WriteOptions, write_qdpx};
use serde_json::{Map, Value, json};
use std::path::PathBuf;

const CASES: &str = "1AB11A00-CA5E-4000-8000-000000000001";
const ANA: &str = "50000000-0000-0000-0000-000000000001";
const DIET: &str = "20000000-0000-0000-0000-000000000001";
const SLEEP: &str = "20000000-0000-0000-0000-000000000002";
const NAPS: &str = "20000000-0000-0000-0000-000000000003";
const DOC: &str = "40000000-0000-0000-0000-000000000001";
const ASSOCIATED: &str = "1AB11A00-11CC-4000-8000-000000000001";
const CAUSES: &str = "1AB11A00-11CC-4000-8000-000000000003";

/// Saves a project, returning the file and its XML.
fn save(dir: &tempfile::TempDir, name: &str, mut project: Value, carry: Option<&PathBuf>) -> (PathBuf, String) {
    let contents = match project.as_object_mut().unwrap().remove("sourceContents") {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    };
    let path = p(dir, &format!("{name}.qdpx"));
    project["name"] = name.into();
    let opts = WriteOptions { app_version: APP_VERSION, carry_forward_from: carry.map(PathBuf::as_path), ..Default::default() };
    write_qdpx(&path, &mut project, &contents, &opts).unwrap();
    let xml = String::from_utf8(zip_entry(&path, &format!("{name}.qde")).unwrap()).unwrap();
    (path, xml)
}

fn code(guid: &str, name: &str, children: Value) -> Value {
    json!({ "guid": guid, "name": name, "isCodable": true, "children": children })
}

fn project(memos: Value, state: Value, analyses: Value) -> Value {
    let mut p = json!({
        "name": "P", "origin": "labiia_quali", "users": [], "sources": [], "sets": [], "notes": [],
        "codes": [
            code(DIET, "Diet", json!([])),
            code(SLEEP, "Sleep", json!([code(NAPS, "Naps", json!([]))])),
            { "guid": CASES, "name": "Casos", "isCodable": false, "children": [code(ANA, "Ana", json!([]))] }
        ],
        "memos": memos, "savedAnalyses": analyses
    });
    if !state.is_null() {
        p["labiiaState"] = state;
    }
    p
}

/// The part of the XML of the `<Code>` with that guid, up to its first child code or its end.
fn code_element<'a>(xml: &'a str, guid: &str) -> &'a str {
    let start = xml.find(&format!("<Code guid=\"{guid}\"")).expect("the code");
    let rest = &xml[start + 5..];
    let end = rest.find("<Code ").into_iter().chain(rest.find("</Code>")).min().unwrap_or(rest.len());
    &xml[start..start + 5 + end]
}

fn links(xml: &str) -> Vec<String> {
    xml.match_indices("<Link ").map(|(i, _)| xml[i..i + xml[i..].find('>').unwrap()].to_string()).collect()
}

fn memo_on<'a>(project: &'a Value, code: &str) -> Vec<&'a Value> {
    project["memos"].as_array().unwrap().iter().filter(|m| m["type"] == "code" && m["codeGuid"] == code).collect()
}

fn without_key(mut v: Value, key: &str) -> Value {
    if let Some(o) = v.as_object_mut() {
        o.remove(key);
    }
    v
}

#[test]
fn a_code_memo_is_a_note_the_code_refers_to() {
    let dir = temp();
    let memos = json!([
        { "guid": "A0000000-0000-0000-0000-000000000001", "type": "code", "codeGuid": SLEEP, "title": "Sleep", "content": "When it counts.", "createdDateTime": "2026-12-24T10:00:00Z" },
        { "guid": "A0000000-0000-0000-0000-000000000002", "type": "code", "codeGuid": "20000000-0000-0000-0000-00000000DEAD", "title": "Gone", "content": "Kept.", "createdDateTime": "2026-12-24T10:00:00Z" }
    ]);
    let (path, xml) = save(&dir, "Ours", project(memos.clone(), Value::Null, json!([])), None);
    // CodeType: Description?, NoteRef*, Code*.
    assert!(code_element(&xml, SLEEP).contains("<NoteRef targetGUID=\"A0000000-0000-0000-0000-000000000001\""), "{xml}");
    assert!(!code_element(&xml, NAPS).contains("NoteRef"));
    // A memo of a code that is gone is still a note of the project.
    assert_eq!(xml.matches("<NoteRef").count(), 1, "{xml}");
    assert_eq!(xml.matches("<Note ").count(), 2, "{xml}");
    validate(&xml).unwrap();
    let back = read_qdpx(&path, None).unwrap();
    assert_eq!(back["memos"], memos);
    assert!(back.get("notKept").is_none(), "{:?}", back["notKept"]);
    // A codebook has no notes, so its codes refer to none.
    let qdc = serialize_codebook(back["codes"].as_array().unwrap(), APP_VERSION);
    assert!(!qdc.contains("NoteRef"), "{qdc}");
}

fn foreign(dir: &tempfile::TempDir, xml_body: &str) -> Value {
    let xml = format!(
        r#"<?xml version="1.0" encoding="utf-8"?>
<Project xmlns="urn:QDA-XML:project:1.0" name="Elsewhere" origin="Another program">
{xml_body}
</Project>"#
    );
    let path = p(dir, "Elsewhere.qdpx");
    make_zip(&path, &[("project.qde", xml.as_bytes()), (&format!("sources/{DOC}.txt"), b"I sleep badly.")]);
    read_qdpx(&path, None).unwrap()
}

#[test]
fn another_programs_code_memos_arrive_on_their_codes() {
    let dir = temp();
    let first = foreign(&dir, &format!(
        r#"<CodeBook><Codes>
  <Code guid="{DIET}" name="Diet" isCodable="true">
    <Description>Food.</Description>
    <NoteRef targetGUID="a0000000-0000-0000-0000-000000000001"/>
    <NoteRef targetGUID="a0000000-0000-0000-0000-000000000002"/>
  </Code>
  <Code guid="{SLEEP}" name="Sleep" isCodable="true">
    <NoteRef targetGUID="a0000000-0000-0000-0000-000000000002"/>
    <NoteRef targetGUID="a0000000-0000-0000-0000-000000000003"/>
  </Code>
</Codes></CodeBook>
<Sources><TextSource guid="{DOC}" name="A.txt" plainTextPath="internal://{DOC}.txt"><NoteRef targetGUID="a0000000-0000-0000-0000-000000000003"/></TextSource></Sources>
<Notes>
  <Note guid="a0000000-0000-0000-0000-000000000001" name="First"><PlainTextContent>One.</PlainTextContent></Note>
  <Note guid="a0000000-0000-0000-0000-000000000002" name="Shared"><PlainTextContent>Two codes.</PlainTextContent></Note>
  <Note guid="a0000000-0000-0000-0000-000000000003" name="Both"><PlainTextContent>A document and a code.</PlainTextContent></Note>
</Notes>"#
    ));
    assert!(first.get("notKept").is_none(), "{:?}", first["notKept"]);
    let titles = |code: &str| {
        let mut t: Vec<&str> = memo_on(&first, code).iter().map(|m| m["title"].as_str().unwrap()).collect();
        t.sort();
        t
    };
    assert_eq!(titles(DIET), ["First", "Shared"]);
    assert_eq!(titles(SLEEP), ["Both", "Shared"]);
    // The note on a document stays there too.
    assert!(first["memos"].as_array().unwrap().iter().any(|m| m["type"] == "document" && m["title"] == "Both"));
    assert_eq!(first["memos"].as_array().unwrap().len(), 5);

    let (saved, xml) = save(&dir, "Saved", first.clone(), None);
    validate(&xml).unwrap();
    assert_eq!(xml.matches("<NoteRef").count(), 4, "{xml}");
    let again = read_qdpx(&saved, None).unwrap();
    assert_eq!(again["memos"], first["memos"]);
}

#[test]
fn another_programs_links_between_codes_become_relations_once() {
    let dir = temp();
    let link = |n: u8, name: &str, direction: &str, from: &str, to: &str| {
        format!(r#"<Link guid="b0000000-0000-0000-0000-00000000000{n}"{name} direction="{direction}" originGUID="{from}" targetGUID="{to}"/>"#)
    };
    let body = format!(
        r#"<CodeBook><Codes><Code guid="{DIET}" name="Diet" isCodable="true"/><Code guid="{SLEEP}" name="Sleep" isCodable="true"/><Code guid="{NAPS}" name="Naps" isCodable="true"/></Codes></CodeBook>
<Sources><TextSource guid="{DOC}" name="A.txt" plainTextPath="internal://{DOC}.txt"/></Sources>
<Links>{}{}{}{}{}{}{}</Links>"#,
        link(1, r#" name="É causa de""#, "OneWay", DIET, SLEEP),
        link(2, r#" name="worsens""#, "OneWay", DIET, NAPS),
        link(3, r#" name="Worsens""#, "OneWay", SLEEP, NAPS),
        link(4, "", "Associative", SLEEP, NAPS),
        link(5, "", "OneWay", NAPS, DIET),
        // The same relation said again, the other way round.
        link(6, r#" name="is associated with""#, "Associative", NAPS, SLEEP),
        link(7, r#" name="about""#, "Associative", DIET, DOC),
    );
    let first = foreign(&dir, &body);
    // Only the link to a document can't be kept.
    assert_eq!(first["notKept"], json!({ "links": 1 }));
    let state = &first["labiiaState"];
    let types = state["linkTypes"].as_array().unwrap();
    let names: Vec<&str> = types.iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["worsens", "is linked to"]);
    let relations = state["links"].as_array().unwrap();
    assert_eq!(relations.len(), 5);
    let of = |n: usize| (relations[n]["typeGuid"].as_str().unwrap(), relations[n]["from"]["guid"].as_str().unwrap(), relations[n]["to"]["guid"].as_str().unwrap());
    assert_eq!(of(0), (CAUSES, DIET, SLEEP));
    assert_eq!(of(1).0, of(2).0);
    assert_eq!(of(3), (ASSOCIATED, SLEEP, NAPS));
    assert_eq!(relations[0]["from"]["kind"], "code");

    let (saved, xml) = save(&dir, "Saved", first.clone(), None);
    validate(&xml).unwrap();
    assert_eq!(links(&xml).len(), 5, "{xml}");
    let again = read_qdpx(&saved, None).unwrap();
    assert_eq!(again["labiiaState"], first["labiiaState"]);
    assert!(again.get("notKept").is_none(), "{:?}", again["notKept"]);
}

#[test]
fn each_relation_is_one_link_however_many_maps_draw_it() {
    let dir = temp();
    let relation = "c0000000-0000-0000-0000-000000000001".to_uppercase();
    let with_case = "C0000000-0000-0000-0000-000000000002";
    let with_attribute = "C0000000-0000-0000-0000-000000000003";
    let end = |kind: &str, guid: &str| json!({ "kind": kind, "guid": guid });
    let state = json!({
        "format": 1,
        "linkTypes": [{ "guid": "D0000000-0000-0000-0000-000000000001", "name": "atrapalha", "direction": "directed" }],
        "links": [
            { "guid": relation, "typeGuid": "D0000000-0000-0000-0000-000000000001", "from": end("code", DIET), "to": end("code", SLEEP), "createdAt": "2026-12-24T10:00:00Z" },
            { "guid": with_case, "typeGuid": ASSOCIATED, "from": end("case", ANA), "to": end("code", SLEEP), "createdAt": "2026-12-24T10:00:00Z" },
            { "guid": with_attribute, "typeGuid": CAUSES, "from": end("category", "E0000000-0000-0000-0000-000000000001"), "to": end("code", SLEEP), "createdAt": "2026-12-24T10:00:00Z" }
        ]
    });
    let vertex = |id: &str, entity: &str, x: i32| json!({ "id": id, "kind": "code", "entityGuid": entity, "label": "c", "x": x, "y": 0, "width": 160, "height": 28 });
    let map = |n: u8| json!({
        "guid": format!("F0000000-0000-0000-0000-00000000000{n}"), "toolType": "relationship-map", "name": "Map",
        "config": {
            "elements": [vertex(&format!("1000000{n}-0000-0000-0000-000000000001"), DIET, 0), vertex(&format!("1000000{n}-0000-0000-0000-000000000002"), SLEEP, 300), vertex(&format!("1000000{n}-0000-0000-0000-000000000003"), NAPS, 600)],
            "freeTexts": [], "pan": { "x": 0, "y": 0 },
            "connections": [
                { "id": format!("2000000{n}-0000-0000-0000-000000000001"), "fromId": format!("1000000{n}-0000-0000-0000-000000000001"), "toId": format!("1000000{n}-0000-0000-0000-000000000002"), "arrowTo": true, "linkGuid": relation.to_lowercase() },
                { "id": format!("2000000{n}-0000-0000-0000-000000000002"), "fromId": format!("1000000{n}-0000-0000-0000-000000000002"), "toId": format!("1000000{n}-0000-0000-0000-000000000003"), "arrowTo": true }
            ]
        }
    });
    let (path, xml) = save(&dir, "Ours", project(json!([]), state.clone(), json!([map(1), map(2)])), None);
    validate(&xml).unwrap();
    let found = links(&xml);
    // The two relations between codes and cases, and one link for each map's plain arrow.
    assert_eq!(found.len(), 4, "{xml}");
    let of_relation = found.iter().find(|l| l.contains(&relation)).unwrap();
    assert!(of_relation.contains("name=\"atrapalha\"") && of_relation.contains("direction=\"OneWay\""), "{of_relation}");
    assert!(found.iter().any(|l| l.contains(with_case) && l.contains(ANA) && l.contains("direction=\"Associative\"") && l.contains("name=\"is associated with\"")), "{xml}");
    assert!(!xml.contains(with_attribute));
    assert_eq!(xml.matches(&format!("representedGUID=\"{relation}\"")).count(), 2, "{xml}");
    let back = read_qdpx(&path, None).unwrap();
    assert_eq!(back["labiiaState"], state);
    assert!(back.get("notKept").is_none(), "{:?}", back["notKept"]);
}

#[test]
fn a_project_with_neither_is_written_without_them() {
    let dir = temp();
    let memos = json!([{ "guid": "A0000000-0000-0000-0000-000000000001", "type": "project", "title": "T", "content": "C", "createdDateTime": "2026-12-24T10:00:00Z" }]);
    let (path, xml) = save(&dir, "Plain", project(memos, Value::Null, json!([])), None);
    assert!(!xml.contains("NoteRef") && !xml.contains("<Link"), "{xml}");
    let back = read_qdpx(&path, None).unwrap();
    assert!(back.get("labiiaState").is_none());
    let (_, again) = save(&dir, "Plain", without_key(back, "notKept"), Some(&path));
    assert_eq!(again.matches("<Code ").count(), xml.matches("<Code ").count());
    assert!(!again.contains("NoteRef") && !again.contains("<Link"));
}
