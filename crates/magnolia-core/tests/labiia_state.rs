//! The state labiia_quali adds to a project (`labiia-projeto/`): it survives
//! saving and reopening, and a version that would lose it opens the project
//! read-only.
mod common;

use magnolia_core::qdpx::format::FORMAT;
use magnolia_core::qdpx::{reader::read_qdpx, writer::{WriteOptions, write_qdpx}};
use serde_json::{Map, Value, json};
use std::io::Read;
use std::path::Path;

const CASES: &str = "1AB11A00-CA5E-4000-8000-000000000001";
const ANA: &str = "50000000-0000-0000-0000-000000000001";

fn entry(path: &Path, name: &str) -> Option<Value> {
    let mut zip = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
    let mut out = Vec::new();
    zip.by_name(name).ok()?.read_to_end(&mut out).unwrap();
    serde_json::from_slice(&out).ok()
}

fn project(state: Value) -> Value {
    json!({
        "name": "Estado", "origin": "labiia_quali", "users": [], "sources": [], "sets": [], "notes": [],
        "codes": [{ "guid": CASES, "name": "Casos", "isCodable": false, "children": [
            { "guid": ANA, "name": "Ana", "isCodable": true, "color": "#112233", "children": [] }
        ] }],
        "labiiaState": state
    })
}

fn save(state: Value) -> (tempfile::TempDir, std::path::PathBuf) {
    let d = tempfile::tempdir().unwrap();
    let path = d.path().join("estado.qdpx");
    write_qdpx(&path, &mut project(state), &Map::new(), &WriteOptions { app_version: "0.5.1", ..Default::default() }).unwrap();
    (d, path)
}

fn full() -> Value {
    json!({
        "format": 1,
        "cases": { ANA: { "codeGuid": ANA, "role": "participant", "aliases": ["Ana", "ANÁ"], "wholeSourceGuids": [] } },
        "attributeMeta": { "C1": { "cardinality": "one", "description": "idade em anos" } },
        "recordTypes": [{ "guid": "T1", "name": "Política", "codeGuid": "R1", "fields": [] }],
        "records": [{ "guid": "F1", "typeGuid": "T1", "values": {}, "evidence": [], "createdAt": "2026-12-23T00:00:00Z", "origin": "manual" }],
        "linkTypes": [{ "guid": "L", "key": "causes", "direction": "directed" }],
        "links": [{ "guid": "K", "typeGuid": "L", "from": { "kind": "code", "guid": ANA }, "to": { "kind": "code", "guid": CASES }, "createdAt": "2026-12-23T00:00:00Z" }],
        "redaction": { "sensitiveCodeGuids": [ANA], "terms": [{ "text": "Recife", "replacement": "Cidade A" }] },
        "events": [{ "id": "e", "at": "2026-12-23T00:00:00Z", "user": "Bia", "scope": "case", "action": "created", "origin": "edit" }],
        "defaults": { "corpusLanguage": "es" },
        "tables": { "S1": { "lexicalUnit": "row" } }
    })
}

#[test]
fn every_part_survives_saving_and_reopening() {
    let (_d, path) = save(full());
    let back = read_qdpx(&path, None).unwrap();
    assert_eq!(back["labiiaState"], full());
    // The codes the state points at keep their guids, and the root stays uncodable.
    assert_eq!(back["codes"][0]["guid"], CASES);
    assert_eq!(back["codes"][0]["isCodable"], false);
    assert_eq!(back["codes"][0]["children"][0]["guid"], ANA);
    // The program that wrote it can go on editing it.
    assert!(back.get("newerFormat").is_none());
    assert_eq!(entry(&path, "labiia-projeto/formato.json").unwrap()["format"], 1);
}

#[test]
fn a_project_with_nothing_of_it_is_saved_as_before() {
    for state in [Value::Null, json!({}), json!({ "format": 1, "cases": {}, "records": [], "redaction": { "sensitiveCodeGuids": [], "terms": [] }, "events": [], "defaults": {} })] {
        let (_d, path) = save(state);
        let zip = zip::ZipArchive::new(std::fs::File::open(&path).unwrap()).unwrap();
        assert!(!zip.file_names().any(|n| n.unwrap().starts_with("labiia-projeto/")));
        assert_eq!(entry(&path, "magnolia-format.json").unwrap()["format"], FORMAT);
        assert!(read_qdpx(&path, None).unwrap().get("labiiaState").is_none());
    }
}

/// Versions before 0.5.1 drop `labiia-projeto/` when they save. They compare
/// only the number in `format` with theirs, 1.
#[test]
fn older_versions_are_kept_from_saving_over_researchers_work_and_from_nothing_else() {
    for part in ["cases", "attributeMeta", "recordTypes", "records", "links", "redaction"] {
        let (_d, path) = save(json!({ part: full()[part] }));
        let format = entry(&path, "magnolia-format.json").unwrap();
        assert!(format["format"].as_u64().unwrap() > FORMAT, "{part}");
        assert_eq!(format["savedBy"], "labiia_quali 0.5.1");
        // Saving again over it, by this version, works.
        write_qdpx(&path, &mut project(full()), &Map::new(), &WriteOptions { app_version: "0.5.1", ..Default::default() }).unwrap();
    }
    for part in ["events", "defaults", "tables", "linkTypes"] {
        let (_d, path) = save(json!({ part: full()[part] }));
        assert_eq!(entry(&path, "magnolia-format.json").unwrap()["format"], FORMAT, "{part}");
        assert_eq!(read_qdpx(&path, None).unwrap()["labiiaState"][part], full()[part]);
    }
}

/// Importing a spreadsheet or marking a document as read only sets how an
/// attribute works; that alone must not close the project to older versions.
#[test]
fn how_an_attribute_works_does_not_close_the_project_but_what_was_said_of_it_does() {
    let format = |meta: Value| {
        let (_d, path) = save(json!({ "attributeMeta": { "C1": meta } }));
        entry(&path, "magnolia-format.json").unwrap()["format"].as_u64().unwrap()
    };
    assert_eq!(format(json!({ "cardinality": "one", "role": "reading", "appliesTo": ["document"], "display": "boolean" })), u64::from(FORMAT));
    assert_eq!(format(json!({ "cardinality": "one", "description": "", "absent": {} })), u64::from(FORMAT));
    assert!(format(json!({ "cardinality": "one", "absent": { "document:D1": "missing" } })) > u64::from(FORMAT));
    assert!(format(json!({ "cardinality": "one", "description": "idade em anos" })) > u64::from(FORMAT));
}

/// Rows by case are in the Framework Matrix, saved or only open in a tab.
/// Versions up to 0.5.3 read format 1, and must not save over them; without
/// such a row the project stays theirs to edit.
#[test]
fn a_matrix_with_rows_by_case_asks_for_a_newer_version_and_nothing_else_does() {
    let written = |rows: Value, saved: bool| {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("matriz.qdpx");
        let config = json!({ "rows": rows, "codeGuids": ["C"], "summaries": {}, "collapsed": [] });
        let mut p = project(full());
        if saved {
            p["savedAnalyses"] = json!([{ "guid": "A", "name": "M", "toolType": "framework-matrix", "config": config }]);
        } else {
            p["tabState"] = json!({ "openTabs": [{ "id": "t", "kind": "analysis", "toolType": "framework-matrix", "title": "M", "adhocConfig": config }], "activeTabId": null, "perToolCounters": {} });
        }
        write_qdpx(&path, &mut p, &Map::new(), &WriteOptions { app_version: "0.6.0", ..Default::default() }).unwrap();
        // This version goes on editing what it wrote.
        assert!(read_qdpx(&path, None).unwrap().get("newerFormat").is_none());
        let format = |name: &str, key: &str| entry(&path, name).unwrap()[key].as_u64().unwrap();
        assert_eq!(format("magnolia-format.json", "labiiaFormat"), format("labiia-projeto/formato.json", "format"));
        format("magnolia-format.json", "labiiaFormat")
    };
    for saved in [true, false] {
        for kind in ["case", "caseTag", "caseCategory"] {
            assert_eq!(written(json!([{ "kind": "doc", "sourceGuid": "S" }, { "kind": kind }]), saved), 2, "{kind} {saved}");
        }
        assert_eq!(written(json!([{ "kind": "doc", "sourceGuid": "S" }, { "kind": "category", "categoryGuid": "K" }]), saved), 1);
    }
}

/// The rows can outlive the cases: the texts are still there to lose.
#[test]
fn rows_by_case_are_protected_even_without_a_case_left() {
    let d = tempfile::tempdir().unwrap();
    let path = d.path().join("matriz.qdpx");
    let mut p = project(Value::Null);
    p["savedAnalyses"] = json!([{ "guid": "A", "name": "M", "toolType": "framework-matrix", "config": { "rows": [{ "kind": "case", "caseGuid": ANA }], "codeGuids": [], "summaries": {} } }]);
    write_qdpx(&path, &mut p, &Map::new(), &WriteOptions { app_version: "0.6.0", ..Default::default() }).unwrap();
    let format = entry(&path, "magnolia-format.json").unwrap();
    assert!(format["format"].as_u64().unwrap() > FORMAT);
    assert_eq!(format["labiiaFormat"], 2);
}

/// A text the AI proposes for a cell waits among the proposals, which older
/// versions keep as they are; and whose words a text has is only a note on it.
/// Neither closes the project to them.
#[test]
fn a_draft_waiting_and_the_origin_of_a_text_close_the_project_to_nobody() {
    let d = tempfile::tempdir().unwrap();
    let path = d.path().join("rascunho.qdpx");
    let mut p = project(json!({}));
    let ai = json!({ "sessions": [], "refs": {}, "createdCodes": {}, "proposals": [{
        "id": "1", "sessionId": "s", "app": "Rascunhos", "model": "modelo-x", "createdAt": "2026-12-26T00:00:00Z", "status": "pending", "reason": "",
        "change": { "type": "draftSummary", "matrixGuid": "A", "cell": "doc:S|C", "row": "Relato", "codeGuid": "C", "text": "Falta ônibus.", "language": "pt",
            "quotes": [{ "sourceGuid": "S", "start": 3, "end": 9, "text": "ônibus", "selectionGuid": "P" }], "unfound": ["não está lá"], "problem": "quote" }
    }] });
    let matrix = json!([{ "guid": "A", "name": "M", "toolType": "framework-matrix", "config": {
        "rows": [{ "kind": "doc", "sourceGuid": "S" }], "codeGuids": ["C"], "summaries": { "doc:S|C": "Falta ônibus." }, "collapsed": [],
        "written": { "doc:S|C": { "at": "2026-12-26T00:00:00Z", "passages": {}, "ai": "modelo-x" } }
    } }]);
    p["ai"] = ai.clone();
    p["savedAnalyses"] = matrix.clone();
    write_qdpx(&path, &mut p, &Map::new(), &WriteOptions { app_version: "0.6.0", ..Default::default() }).unwrap();
    assert_eq!(entry(&path, "magnolia-format.json").unwrap()["format"].as_u64().unwrap(), u64::from(FORMAT));
    let back = read_qdpx(&path, None).unwrap();
    assert_eq!(back["ai"]["proposals"], ai["proposals"]);
    assert_eq!(back["savedAnalyses"][0]["config"], matrix[0]["config"]);
}

/// Versions up to 0.5.3 drop the passages cited in a matrix's cells when they
/// save. The date and the passages a text was written with are in the matrix
/// itself: losing them loses no work, so they close the project to nobody.
#[test]
fn passages_cited_in_a_matrix_ask_for_a_newer_version_and_the_date_of_a_text_does_not() {
    let citation = json!({
        "guid": "Q", "matrixGuid": "A", "cell": "doc:S|C", "role": "contradicts", "note": "só aqui", "createdAt": "2026-12-26T00:00:00Z",
        "evidence": { "sourceGuid": "S", "selectionGuid": "P", "start": 3, "end": 9, "text": "ônibus" }
    });
    let matrix = json!([{ "guid": "A", "name": "M", "toolType": "framework-matrix", "config": {
        "rows": [{ "kind": "doc", "sourceGuid": "S" }], "codeGuids": ["C"], "summaries": { "doc:S|C": "Falta transporte" }, "collapsed": [],
        "written": { "doc:S|C": { "at": "2026-12-26T00:00:00Z", "passages": { "S": ["P@3-9"] } } }
    } }]);
    for (citations, format) in [(json!([citation]), 2), (json!([]), 1)] {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("citacoes.qdpx");
        let mut p = project(json!({ "citations": citations }));
        p["savedAnalyses"] = matrix.clone();
        write_qdpx(&path, &mut p, &Map::new(), &WriteOptions { app_version: "0.6.0", ..Default::default() }).unwrap();
        assert_eq!(entry(&path, "magnolia-format.json").unwrap()["format"].as_u64().unwrap() > FORMAT, format == 2);
        let back = read_qdpx(&path, None).unwrap();
        assert!(back.get("newerFormat").is_none());
        assert_eq!(back["savedAnalyses"][0]["config"], matrix[0]["config"]);
        if format == 2 {
            assert_eq!(back["labiiaState"]["citations"], citations);
            assert_eq!(entry(&path, "magnolia-format.json").unwrap()["labiiaFormat"], 2);
            assert_eq!(entry(&path, "labiia-projeto/formato.json").unwrap()["format"], 2);
        }
    }
}
