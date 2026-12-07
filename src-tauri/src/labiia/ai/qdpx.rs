//! The AI analyses in the project file, on the program's side.
//!
//! The project file (magnolia-core `qdpx/labiia_ai.rs`) reads each
//! analysis's working files from the folder named in `dir`. Only the program
//! names that folder: `stamp_dirs` replaces whatever the window sent with the
//! analysis's folder in the data folder, so a page can never make a save read
//! files from elsewhere. `ai_analysis_restore` brings the files of analyses
//! that are not on this machine back from the project file.
//!
//! Files of an analysis that did not fit in the project file stay only on
//! this machine: `after_save` writes how many, and the first names (never
//! their contents), to the app log, and `ai_save_skipped` gives the window
//! the same so it can say so after the save.

use super::workspace;
use magnolia_core::qdpx::archive::Archive;
use magnolia_core::qdpx::labiia_ai;
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;

fn data_dir() -> &'static Path {
    crate::storage::user_data_dir()
}

/// The project a working folder belongs to, from its manifest.
fn folder_project_id(dir: &Path) -> Option<String> {
    let path = dir.join("labiia-manifesto.json");
    if std::fs::metadata(&path).ok()?.len() > 1024 * 1024 {
        return None;
    }
    let manifest: Value = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    manifest.get("projectId")?.as_str().map(str::to_string)
}

fn stamp_dirs_in(data_dir: &Path, project: &mut Value) {
    let Some(ai) = project.get_mut(labiia_ai::FIELD) else { return };
    let project_id = ai.get("projectId").and_then(Value::as_str).map(str::to_string);
    let Some(list) = ai.get_mut("analyses").and_then(Value::as_array_mut) else { return };
    for analysis in list.iter_mut() {
        let Some(fields) = analysis.as_object_mut() else { continue };
        fields.remove("dir");
        let Some(id) = fields.get("id").and_then(Value::as_str) else { continue };
        let Ok(dir) = workspace::dir_in(data_dir, id) else { continue };
        // Only a folder of this project is saved with it; otherwise the
        // project file's own entries for the analysis are carried forward.
        if project_id.is_some() && folder_project_id(&dir) == project_id {
            fields.insert("dir".into(), dir.to_string_lossy().into_owned().into());
        }
    }
}

/// Before a save: each analysis gets its working folder in the data folder,
/// when that folder belongs to this project; a `dir` sent by the window is
/// discarded.
pub fn stamp_dirs(project: &mut Value) {
    stamp_dirs_in(data_dir(), project)
}

/// Most names of left-out files written to the log or given to the window.
const SKIPPED_SHOWN: usize = 5;

/// The count and the first names of what the last save of `file` left out.
fn skipped_summary(file: &Path) -> Value {
    let skipped = labiia_ai::skipped_for(file);
    let first: Vec<&String> = skipped.iter().take(SKIPPED_SHOWN).collect();
    serde_json::json!({ "count": skipped.len(), "first": first })
}

/// After a save of `file`: logs what the AI analyses left out, if anything.
pub fn after_save(file: &Path) {
    let skipped = labiia_ai::skipped_for(file);
    if !skipped.is_empty() {
        let first: Vec<&String> = skipped.iter().take(SKIPPED_SHOWN).collect();
        log::warn!("ai save: {} analysis file(s) did not fit in the project file and stay on this machine: {first:?}", skipped.len());
    }
}

/// What the last save of the project at `file_path` left out of its AI
/// analyses: `{ count, first }`, with at most five `<id>/<path>` names.
#[tauri::command]
pub fn ai_save_skipped(file_path: String) -> Value {
    skipped_summary(Path::new(&file_path))
}

/// Folders the workspace expects in every analysis (its real-location check
/// relies on them existing), recreated empty after a restore.
const EMPTY_FOLDERS: [&str; 5] = ["corpus", "corpus-anonimizado", "skill", "contexto", "programa"];

fn restore_in(data_dir: &Path, file: &Path, ids: &[String]) -> Result<Vec<String>, String> {
    let mut zip = Archive::open(file).map_err(|_| "io-error".to_string())?;
    let index = labiia_ai::unpack(&mut zip).unwrap_or_default();
    let project_id = index.get("projectId").and_then(Value::as_str).map(str::to_string);
    let listed: HashSet<String> = index
        .get("analyses")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|a| a.get("id").and_then(Value::as_str).map(str::to_string))
        .collect();
    let mut restored = Vec::new();
    for id in ids {
        if !listed.contains(id) || restored.contains(id) {
            continue;
        }
        let Ok(dir) = workspace::dir_in(data_dir, id) else { continue };
        // An analysis already on this machine is never overwritten. A folder
        // with the same id from another project is not this analysis: it is
        // left alone too, and the id is not reported as restored.
        if dir.exists() {
            if folder_project_id(&dir) != project_id {
                log::warn!("ai restore: an analysis folder belongs to another project");
            }
            continue;
        }
        let Some(root) = dir.parent() else { continue };
        // Extracted beside, then moved into place, so a failure part-way
        // never leaves a half-restored analysis. The name starts with a dot,
        // which no analysis id can.
        let staging = root.join(format!(".restaurando-{id}"));
        let _ = std::fs::remove_dir_all(&staging);
        let mut attempt = || -> Result<bool, String> {
            std::fs::create_dir_all(&staging).map_err(|_| "io-error".to_string())?;
            let count = labiia_ai::extract(&mut zip, id, &staging).map_err(|_| "io-error".to_string())?;
            if count == 0 {
                return Ok(false);
            }
            for folder in EMPTY_FOLDERS {
                std::fs::create_dir_all(staging.join(folder)).map_err(|_| "io-error".to_string())?;
            }
            std::fs::rename(&staging, &dir).map_err(|_| "io-error".to_string())?;
            Ok(true)
        };
        match attempt() {
            Ok(true) => restored.push(id.clone()),
            _ => {
                let _ = std::fs::remove_dir_all(&staging);
            }
        }
    }
    Ok(restored)
}

/// After opening a project: brings back from the project file every listed
/// analysis whose working folder is not on this machine, and returns the ids
/// restored. The window marks a restored analysis that was running as
/// interrupted: its running state is not in the project file, so it cannot
/// resume.
#[tauri::command]
pub async fn ai_analysis_restore(file_path: String, ids: Vec<String>) -> Result<Vec<String>, String> {
    crate::access::check_writable_project(&file_path)?;
    tauri::async_runtime::spawn_blocking(move || restore_in(data_dir(), Path::new(&file_path), &ids))
        .await
        .map_err(|_| "io-error".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use magnolia_core::qdpx::writer::{WriteOptions, write_qdpx};
    use serde_json::{Map, json};

    fn analysis(id: &str, status: &str) -> Value {
        json!({ "id": id, "kind": "ac", "createdAt": "2026-12-05T10:00:00Z", "service": "anthropic",
                "model": "m", "question": "Q?", "status": status, "anonymize": false,
                "proposalsDelivered": false })
    }

    #[test]
    fn a_dir_sent_by_the_window_is_discarded() {
        let root = tempfile::tempdir().unwrap();
        workspace::create_in(root.path(), "a1", workspace::AnalysisKind::Atr, &json!({ "projectId": "p" })).unwrap();
        let mut project = json!({ "labiiaAi": { "projectId": "p", "analyses": [
            { "id": "a1", "kind": "atr", "dir": "C:\\Windows" },
            { "id": "../x", "kind": "atr", "dir": "C:\\Windows" },
            { "id": "a2", "kind": "ac", "dir": "C:\\Windows" }
        ] } });
        stamp_dirs_in(root.path(), &mut project);
        let list = project["labiiaAi"]["analyses"].as_array().unwrap();
        let expected = |id: &str| root.path().join("ia-analises").join(id).to_string_lossy().into_owned();
        assert_eq!(list[0]["dir"], expected("a1"));
        assert!(list[1].get("dir").is_none());
        // No folder on this machine: the project file's entries are carried forward.
        assert!(list[2].get("dir").is_none());
        // A project without AI analyses is left as it is.
        let mut plain = json!({ "name": "x" });
        stamp_dirs_in(root.path(), &mut plain);
        assert_eq!(plain, json!({ "name": "x" }));
    }

    fn saved_project(root: &Path) -> std::path::PathBuf {
        let mut project = json!({
            "name": "IA", "origin": "test", "users": [], "codes": [], "sources": [], "sets": [], "notes": [],
            "labiiaAi": { "projectId": "p", "analyses": [analysis("a1", "running"), analysis("a2", "done")] }
        });
        let source = root.join("origem");
        workspace::create_in(&source, "a1", workspace::AnalysisKind::Ac, &json!({ "projectId": "p" })).unwrap();
        std::fs::create_dir_all(source.join("ia-analises/a1/saida")).unwrap();
        std::fs::write(source.join("ia-analises/a1/saida/resultado.md"), "resultado").unwrap();
        std::fs::write(source.join("ia-analises/a1/estado.json"), "{}").unwrap();
        workspace::create_in(&source, "a2", workspace::AnalysisKind::Ac, &json!({ "projectId": "p" })).unwrap();
        stamp_dirs_in(&source, &mut project);
        let file = root.join("ia.qdpx");
        let opts = WriteOptions { app_version: "0.0.0-test", editor_name: "", ..Default::default() };
        write_qdpx(&file, &mut project, &Map::new(), &opts).unwrap();
        file
    }

    #[test]
    fn qdpx_restore_brings_back_missing_analyses_and_keeps_existing_ones() {
        let root = tempfile::tempdir().unwrap();
        let file = saved_project(root.path());
        let here = root.path().join("aqui");
        // a2 already exists on this machine, with its own content.
        workspace::create_in(&here, "a2", workspace::AnalysisKind::Ac, &json!({ "projectId": "p", "local": true })).unwrap();
        let local = std::fs::read(here.join("ia-analises/a2/labiia-manifesto.json")).unwrap();

        let ids = vec!["a1".to_string(), "a2".to_string(), "nao-listada".to_string(), "../x".to_string()];
        assert_eq!(restore_in(&here, &file, &ids).unwrap(), ["a1"]);
        let a1 = here.join("ia-analises/a1");
        assert_eq!(std::fs::read_to_string(a1.join("saida/resultado.md")).unwrap(), "resultado");
        assert!(a1.join("labiia-manifesto.json").is_file());
        assert!(a1.join("subagentes.jsonl").is_file());
        // The running state stays on the machine that ran it.
        assert!(!a1.join("estado.json").exists());
        for folder in EMPTY_FOLDERS {
            assert!(a1.join(folder).is_dir());
        }
        assert_eq!(std::fs::read(here.join("ia-analises/a2/labiia-manifesto.json")).unwrap(), local);
        assert!(!here.join("ia-analises/.restaurando-a1").exists());
        // A second call finds everything in place.
        assert!(restore_in(&here, &file, &ids).unwrap().is_empty());
    }

    #[test]
    fn a_save_that_leaves_files_out_gives_the_window_their_count_and_first_names() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("origem");
        workspace::create_in(&source, "a1", workspace::AnalysisKind::Ac, &json!({ "projectId": "p" })).unwrap();
        let big = vec![b'a'; labiia_ai::MAX_FILE_BYTES as usize + 1];
        for n in 0..7 {
            std::fs::write(source.join(format!("ia-analises/a1/grande-{n}.bin")), &big).unwrap();
        }
        let mut project = json!({
            "name": "IA", "origin": "test", "users": [], "codes": [], "sources": [], "sets": [], "notes": [],
            "labiiaAi": { "projectId": "p", "analyses": [analysis("a1", "done")] }
        });
        stamp_dirs_in(&source, &mut project);
        let file = root.path().join("aviso.qdpx");
        let opts = WriteOptions { app_version: "0.0.0-test", editor_name: "", allow_empty: true, ..Default::default() };
        write_qdpx(&file, &mut project, &Map::new(), &opts).unwrap();
        after_save(&file);
        let summary = ai_save_skipped(file.to_string_lossy().into_owned());
        assert_eq!(summary["count"], 7);
        assert_eq!(summary["first"].as_array().unwrap().len(), SKIPPED_SHOWN);
        assert_eq!(summary["first"][0], "a1/grande-0.bin");
        // Another project file has nothing to report.
        assert_eq!(ai_save_skipped(root.path().join("outro.qdpx").to_string_lossy().into_owned())["count"], 0);
    }

    #[test]
    fn qdpx_a_folder_of_another_project_is_neither_saved_nor_taken_as_restored() {
        let root = tempfile::tempdir().unwrap();
        let file = saved_project(root.path());
        // On this machine, a1 is a folder of another project.
        let here = root.path().join("aqui");
        workspace::create_in(&here, "a1", workspace::AnalysisKind::Ac, &json!({ "projectId": "outro" })).unwrap();
        std::fs::write(here.join("ia-analises/a1/alheio.md"), "alheio").unwrap();
        let ids = vec!["a1".to_string(), "a2".to_string()];
        assert_eq!(restore_in(&here, &file, &ids).unwrap(), ["a2"]);
        assert!(!here.join("ia-analises/a1/saida").exists());

        // Saving here keeps the project's own a1 files and leaves the other folder out.
        let mut project = json!({
            "name": "IA", "origin": "test", "users": [], "codes": [], "sources": [], "sets": [], "notes": [],
            "labiiaAi": { "projectId": "p", "analyses": [analysis("a1", "done"), analysis("a2", "done")] }
        });
        stamp_dirs_in(&here, &mut project);
        assert!(project["labiiaAi"]["analyses"][0].get("dir").is_none());
        assert!(project["labiiaAi"]["analyses"][1].get("dir").is_some());
        let opts = WriteOptions { app_version: "0.0.0-test", editor_name: "", allow_empty: true, ..Default::default() };
        write_qdpx(&file, &mut project, &Map::new(), &opts).unwrap();
        let mut zip = Archive::open(&file).unwrap();
        assert!(zip.read("labiia-ia/a1/saida/resultado.md").is_some());
        assert!(zip.read("labiia-ia/a1/alheio.md").is_none());
    }
}
