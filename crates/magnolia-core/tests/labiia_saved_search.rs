//! A saved query keeps how its text is searched: the mode, the accents, the
//! language and the forms resolved for it, so it gives the same results
//! wherever it is opened.
use magnolia_core::qdpx::{reader::read_qdpx, writer::{WriteOptions, write_qdpx}};
use serde_json::{Map, json};

#[test]
fn the_way_of_searching_survives_saving_and_reopening() {
    let search = json!({
        "mode": "lemma", "foldAccents": true, "language": "pt", "forms": ["fazer", "fez", "fizeram"]
    });
    let condition = |extra: &serde_json::Value| {
        let mut c = json!({ "type": "text", "searchText": "fazer" });
        c.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        c
    };
    let mut node = json!({ "id": "n1", "kind": "text", "x": 10, "y": 20, "searchText": "fazer" });
    node.as_object_mut().unwrap().extend(search.as_object().unwrap().clone());
    let queries = json!([{
        "guid": "7A000000-0000-4000-8000-000000000001",
        "name": "Flexões de fazer",
        "query": { "documentFilter": {}, "codeCondition": {
            "type": "or",
            "conditions": [condition(&search), condition(&json!({ "mode": "wildcard" })), condition(&json!({ "mode": "regex", "foldAccents": true }))]
        } },
        "graphLayout": { "nodes": [node], "wires": [] }
    }]);

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("busca.qdpx");
    let mut project = json!({
        "name": "Busca", "origin": "labiia_quali", "users": [], "sources": [], "sets": [], "notes": [], "codes": [],
        "savedQueries": queries
    });
    write_qdpx(&path, &mut project, &Map::new(), &WriteOptions { app_version: "0.5.1", ..Default::default() }).unwrap();

    assert_eq!(read_qdpx(&path, None).unwrap()["savedQueries"], queries);
}
