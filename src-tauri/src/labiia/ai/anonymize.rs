//! The anonymising tool over the working folder of one analysis. The model
//! points out names; the program replaces them, and the contact data it
//! finds by itself, in a copy of the corpus (`corpus-anonimizado/`), and keeps
//! the replacement table in `anonimizacao.json`. Both are written here, on the
//! program's own path inside the analysis folder, never through the model's
//! write gate, which refuses them.
//!
//! The table undoes the anonymisation, so it is as sensitive as the corpus:
//! the tool's reply carries counts only, and no original name ever reaches a
//! reply, an error or a log line.

use super::workspace::dir_in;
use labiia_atr::anonimizar::{self, NomeIndicado};
use serde_json::Value;
use std::path::{Path, PathBuf};

const MANIFEST: &str = "labiia-manifesto.json";
const TABLE: &str = "anonimizacao.json";
const CORPUS: &str = "corpus";
const OUTPUT: &str = "corpus-anonimizado";

/// The analysis folder, which must exist.
fn analysis_dir(data_dir: &Path, id: &str) -> Result<PathBuf, String> {
    let dir = dir_in(data_dir, id)?;
    if !dir.is_dir() {
        return Err("not-found".into());
    }
    Ok(dir)
}

/// Most texts, and most bytes in all, `ai_unanonymize` takes in one call.
pub const MAX_UNANONYMIZE_TEXTS: usize = 1000;
pub const MAX_UNANONYMIZE_BYTES: usize = 5 * 1024 * 1024;

/// A folder the program owns inside the analysis: a real folder, not a link,
/// whose real location is inside the analysis folder. The output folder may
/// be missing (an interrupted swap); the tool makes it again.
fn own_folder(dir: &Path, name: &str, may_be_missing: bool) -> Result<PathBuf, String> {
    let path = dir.join(name);
    let meta = match std::fs::symlink_metadata(&path) {
        Err(_) if may_be_missing => return Ok(path),
        other => other.map_err(|_| "not-found".to_string())?,
    };
    if meta.is_symlink() || !meta.is_dir() {
        return Err("outside".into());
    }
    let real_dir = std::fs::canonicalize(dir).map_err(|_| "not-found".to_string())?;
    let real = std::fs::canonicalize(&path).map_err(|_| "not-found".to_string())?;
    if !real.starts_with(&real_dir) || real == real_dir {
        return Err("outside".into());
    }
    Ok(path)
}

/// The table file, which may not exist yet; when it does, it must be a plain file.
fn table_path(dir: &Path) -> Result<PathBuf, String> {
    let path = dir.join(TABLE);
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_symlink() || !meta.is_file() => Err("outside".into()),
        _ => Ok(path),
    }
}

/// Whether the researcher checked "Anonymise the output" for this analysis.
fn anonymize_on(dir: &Path) -> bool {
    std::fs::read(dir.join(MANIFEST))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .is_some_and(|m| m.get("anonymize") == Some(&Value::Bool(true)))
}

/// `ai.anonymize`: `{ id, nomes: [{ texto, classe }] }`, with `classe` one of
/// `PESSOA`, `LOCAL`, `ORG`, `CONTATO`. Answers `{ trocas, por_classe,
/// nao_encontrados }`.
pub fn anonymize_in(data_dir: &Path, params: &Value) -> Result<Value, String> {
    let id = params.get("id").and_then(Value::as_str).ok_or("invalid-params")?;
    let nomes: Vec<NomeIndicado> = match params.get("nomes") {
        None | Some(Value::Null) => Vec::new(),
        Some(v) => serde_json::from_value(v.clone()).map_err(|_| "invalid-params".to_string())?,
    };
    let dir = analysis_dir(data_dir, id)?;
    if !anonymize_on(&dir) {
        return Err("anonymize-off".into());
    }
    let corpus = own_folder(&dir, CORPUS, false)?;
    let output = own_folder(&dir, OUTPUT, true)?;
    let table = table_path(&dir)?;
    let resultado = anonimizar::anonimizar_pasta(&corpus, &output, &table, &nomes)?;
    Ok(resultado.resumo())
}

/// The originals put back into texts written over the anonymised corpus.
/// Without a table the texts come back as they are.
/// At most `MAX_UNANONYMIZE_TEXTS` texts and `MAX_UNANONYMIZE_BYTES` in all.
pub fn unanonymize_in(data_dir: &Path, id: &str, texts: Vec<String>) -> Result<Vec<String>, String> {
    if texts.len() > MAX_UNANONYMIZE_TEXTS || texts.iter().map(String::len).sum::<usize>() > MAX_UNANONYMIZE_BYTES {
        return Err("too-large".into());
    }
    let dir = analysis_dir(data_dir, id)?;
    let tabela = anonimizar::ler_tabela(&table_path(&dir)?)?;
    Ok(texts.iter().map(|t| anonimizar::desfazer(t, &tabela)).collect())
}

// labiia_quali: the window brings the names back into the AI's output.
#[tauri::command]
pub fn ai_unanonymize(id: String, texts: Vec<String>) -> Result<Vec<String>, String> {
    unanonymize_in(crate::storage::user_data_dir(), &id, texts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::labiia::ai::workspace::{create_in, AnalysisKind};
    use serde_json::json;

    fn analysis(anonymize: bool) -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        create_in(root.path(), "a1", AnalysisKind::Atr, &json!({ "projectId": "p", "anonymize": anonymize })).unwrap();
        std::fs::write(
            root.path().join("ia-analises/a1/corpus/d1.txt"),
            "Entrevista com Ana Souza, de Curitiba.\r\nContato: ana@exemplo.com\r\n",
        )
        .unwrap();
        root
    }

    fn folder(root: &tempfile::TempDir) -> PathBuf {
        root.path().join("ia-analises/a1")
    }

    #[test]
    fn the_tool_writes_the_copy_and_the_table_and_answers_with_counts_only() {
        let root = analysis(true);
        let params = json!({ "id": "a1", "nomes": [
            { "texto": "Ana Souza", "classe": "PESSOA" },
            { "texto": "Curitiba", "classe": "LOCAL" },
        ] });
        let out = anonymize_in(root.path(), &params).unwrap();
        assert_eq!(
            out,
            json!({ "trocas": 3, "por_classe": { "PESSOA": 1, "LOCAL": 1, "ORG": 0, "CONTATO": 1 }, "nao_encontrados": 0 })
        );
        let reply = out.to_string();
        assert!(!reply.contains("Ana") && !reply.contains("Curitiba") && !reply.contains("exemplo"));
        let copy = std::fs::read_to_string(folder(&root).join("corpus-anonimizado/d1.txt")).unwrap();
        assert_eq!(copy, "Entrevista com [PESSOA_1], de [LOCAL_1].\r\nContato: [CONTATO_1]\r\n");
        assert!(folder(&root).join("anonimizacao.json").is_file());
        // The original corpus is untouched.
        let original = std::fs::read_to_string(folder(&root).join("corpus/d1.txt")).unwrap();
        assert!(original.contains("Ana Souza"));
        // The window gets the names back.
        let back = unanonymize_in(root.path(), "a1", vec!["[PESSOA_1] vive em [LOCAL_1].".into()]).unwrap();
        assert_eq!(back, ["Ana Souza vive em Curitiba."]);
    }

    #[test]
    fn a_missing_output_folder_is_made_again_and_leftovers_never_become_the_copy() {
        let root = analysis(true);
        std::fs::remove_dir(folder(&root).join("corpus-anonimizado")).unwrap();
        std::fs::create_dir_all(folder(&root).join("corpus-anonimizado.tmp")).unwrap();
        std::fs::write(folder(&root).join("corpus-anonimizado.tmp/velho.txt"), "Ana Souza").unwrap();
        let params = json!({ "id": "a1", "nomes": [{ "texto": "Ana Souza", "classe": "PESSOA" }] });
        anonymize_in(root.path(), &params).unwrap();
        let names: Vec<_> = std::fs::read_dir(folder(&root).join("corpus-anonimizado")).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names, ["d1.txt"]);
        assert!(!folder(&root).join("corpus-anonimizado.tmp").exists());
        assert!(!folder(&root).join("corpus-anonimizado.old").exists());
    }

    #[test]
    fn unanonymize_refuses_too_many_texts_or_too_much_text() {
        let root = analysis(true);
        let many = vec![String::new(); MAX_UNANONYMIZE_TEXTS + 1];
        assert_eq!(unanonymize_in(root.path(), "a1", many).unwrap_err(), "too-large");
        let big = vec!["x".repeat(MAX_UNANONYMIZE_BYTES / 2 + 1), "x".repeat(MAX_UNANONYMIZE_BYTES / 2)];
        assert_eq!(unanonymize_in(root.path(), "a1", big).unwrap_err(), "too-large");
        // Without a table the texts come back as they are.
        assert_eq!(unanonymize_in(root.path(), "a1", vec!["[PESSOA_1]".into()]).unwrap(), ["[PESSOA_1]"]);
    }

    #[test]
    fn the_tool_is_refused_when_the_output_is_not_to_be_anonymised() {
        let root = analysis(false);
        let params = json!({ "id": "a1", "nomes": [{ "texto": "Ana Souza", "classe": "PESSOA" }] });
        assert_eq!(anonymize_in(root.path(), &params).unwrap_err(), "anonymize-off");
        assert!(!folder(&root).join("anonimizacao.json").exists());
        assert_eq!(std::fs::read_dir(folder(&root).join("corpus-anonimizado")).unwrap().count(), 0);
    }

    #[test]
    fn bad_params_are_short_codes_without_names() {
        let root = analysis(true);
        for params in [
            json!({ "nomes": [] }),
            json!({ "id": "a1", "nomes": [{ "texto": "Ana Souza", "classe": "AMIGA" }] }),
            json!({ "id": "a1", "nomes": [{ "texto": "Ana Souza", "classe": "pessoa" }] }),
            json!({ "id": "a1", "nomes": [{ "texto": "Ana Souza" }] }),
            json!({ "id": "a1", "nomes": "Ana Souza" }),
        ] {
            let err = anonymize_in(root.path(), &params).unwrap_err();
            assert_eq!(err, "invalid-params", "{params}");
        }
        assert_eq!(anonymize_in(root.path(), &json!({ "id": "../a1" })).unwrap_err(), "invalid-id");
        assert_eq!(anonymize_in(root.path(), &json!({ "id": "b2" })).unwrap_err(), "not-found");
    }

    #[test]
    fn the_model_cannot_write_the_copy_or_the_table_through_its_own_gate() {
        let root = analysis(true);
        use crate::labiia::ai::workspace::write_file_in;
        for rel in [
            "anonimizacao.json",
            "anonimizacao.json.tmp",
            "corpus-anonimizado/d1.txt",
            "ANONIMIZACAO.JSON",
            "corpus-anonimizado.tmp/d1.txt",
            "corpus-anonimizado.old/d1.txt",
        ] {
            assert!(write_file_in(root.path(), "a1", rel, "x").is_err(), "{rel}");
        }
    }
}
