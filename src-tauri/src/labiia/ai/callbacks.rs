//! Calls from the Node helper to this program. The helper asks, the program
//! answers on the helper's stdin:
//!
//!   call   {"call": 3, "method": "ai.token", "params": {"service": "openai"}}
//!   reply  {"reply": 3, "ok": true, "result": ...}  or  {"reply": 3, "ok": false, "error": "..."}
//!
//! A reply is written only to the helper's stdin, through the same writer
//! that sends requests, so a reply and a request never interleave inside a
//! line. A reply never becomes an event or a log line: `ai.token` carries a
//! credential.
//!
//! A call belongs to the helper that asked it. When that helper has gone (a
//! new one may already run), its reply is dropped, and a route that changes
//! an analysis's folder (`changes_state`) is not run at all: a late write
//! must never land in a run the new helper is resuming.
//!
//! Every route but `ai.token` is synchronous file work, sometimes long (a
//! citation check, the anonymisation), so it runs on a blocking thread and
//! never holds up the async workers.

use super::vault::ServiceId;
use serde_json::{json, Value};

/// What the routes need from the rest of the program. Tests replace it.
pub trait Backend {
    async fn chatgpt_token(&self) -> Result<String, String>;
    fn secret(&self, name: &str) -> Result<Option<String>, String>;
    fn ollama_url(&self) -> String;
    fn data_dir(&self) -> std::path::PathBuf;
    /// The file that runs an AI app the program can start.
    fn app_path(&self, service: &str) -> Option<std::path::PathBuf>;
}

/// The real program: the sign-in session, the system vault and the settings file.
struct Production;

impl Backend for Production {
    async fn chatgpt_token(&self) -> Result<String, String> {
        super::chatgpt::access_token()
            .await
            .map_err(|e| e.to_string())
    }
    fn secret(&self, name: &str) -> Result<Option<String>, String> {
        super::vault::get_secret(name)
    }
    fn ollama_url(&self) -> String {
        super::settings::load(crate::storage::user_data_dir()).ollama_url
    }
    fn data_dir(&self) -> std::path::PathBuf {
        crate::storage::user_data_dir().to_path_buf()
    }
    fn app_path(&self, service: &str) -> Option<std::path::PathBuf> {
        super::agents::app_path(service)
    }
}

/// Routes that change an analysis's folder: never run for a helper that has gone.
fn changes_state(method: &str) -> bool {
    matches!(
        method,
        "ai.workspace.write"
            | "ai.state.save"
            | "ai.subagents.append"
            | "ai.calls.append"
            | "ai.program.write"
            | "ai.anonymize"
            | "ai.atr.verificar_citacoes"
            | "ai.atr.auditar"
    )
}

/// The routes. Adding one is one more arm.
async fn route<B: Backend>(backend: &B, method: &str, params: Value) -> Result<Value, String> {
    match method {
        "ai.token" => token(backend, params).await,
        _ => route_sync(backend, method, &params),
    }
}

/// The synchronous routes: settings and the files of an analysis.
fn route_sync<B: Backend>(backend: &B, method: &str, params: &Value) -> Result<Value, String> {
    let params = params.clone();
    match method {
        "ai.settings" => Ok(json!({ "ollamaUrl": backend.ollama_url() })),
        // The helper starts Claude Code and Antigravity, but does not look for
        // them itself, so it runs the same file the window found.
        "ai.appPath" => {
            let service = params["service"].as_str().ok_or("unknown service")?;
            Ok(json!({ "path": backend.app_path(service).and_then(|p| p.to_str().map(str::to_string)) }))
        }
        m if m.starts_with("ai.workspace.") || m.starts_with("ai.state.") || m == "ai.subagents.append" || m == "ai.calls.append" || m == "ai.program.write" => {
            super::workspace::routes::call(&backend.data_dir(), m, &params)
        }
        "ai.atr.verificar_citacoes" => super::atr::verificar_citacoes_in(&backend.data_dir(), &params),
        "ai.atr.auditar" => super::atr::auditar_in(&backend.data_dir(), &params),
        "ai.anonymize" => super::anonymize::anonymize_in(&backend.data_dir(), &params),
        // The descriptions live next to the tools, so the model reads the
        // same text the tools were written against.
        "ai.tools.descriptions" => Ok(json!({
            "auditar_analise": labiia_atr::DESCRICAO_FERRAMENTA,
            "anonimizar": labiia_atr::DESCRICAO_ANONIMIZAR,
        })),
        _ => Err(format!("unknown-method: {method}")),
    }
}

async fn token<B: Backend>(backend: &B, params: Value) -> Result<Value, String> {
    let service: ServiceId = params
        .get("service")
        .cloned()
        .and_then(|v| serde_json::from_value(v).ok())
        .ok_or("unknown service")?;
    match service {
        ServiceId::Ollama | ServiceId::ClaudeCode | ServiceId::Antigravity | ServiceId::ConnectedApp => Ok(json!({ "token": null })),
        ServiceId::ChatGpt => Ok(json!({ "token": backend.chatgpt_token().await? })),
        other => {
            let name = other.key_name().ok_or("unknown service")?;
            match backend.secret(&name)? {
                Some(key) => Ok(json!({ "token": key })),
                None => Err("no key saved".to_string()),
            }
        }
    }
}

fn reply_line(call: u64, outcome: Result<Value, String>) -> String {
    match outcome {
        Ok(result) => json!({ "reply": call, "ok": true, "result": result }),
        Err(error) => json!({ "reply": call, "ok": false, "error": error }),
    }
    .to_string()
}

/// Writes the reply to the helper's stdin, and nowhere else: a reply is
/// never an event or a log line. A failed write is logged without content.
fn deliver(
    write: &dyn Fn(&str) -> Result<(), String>,
    call: u64,
    method: &str,
    outcome: Result<Value, String>,
) {
    if write(&reply_line(call, outcome)).is_err() {
        super::super::helper::log_line(&format!(
            "reply to helper call {call} ({method}) could not be written"
        ));
    }
}

/// Answers one call for the helper that asked it: `alive` says whether that
/// helper still runs. For a helper that has gone, a state-changing route is
/// not run and no reply is written.
async fn answer_for<F: std::future::Future<Output = Result<Value, String>>>(
    alive: impl Fn() -> bool,
    write: impl Fn(&str) -> Result<(), String>,
    call: u64,
    method: &str,
    run: impl FnOnce() -> F,
) {
    if changes_state(method) && !alive() {
        log::warn!("helper call {call} ({method}) not run: the helper that asked has gone");
        return;
    }
    let outcome = run().await;
    if !alive() {
        log::warn!("reply to helper call {call} ({method}) dropped: the helper that asked has gone");
        return;
    }
    deliver(&write, call, method, outcome);
}

/// Answers one call: routes it and writes the reply to the helper.
#[cfg(test)]
async fn answer<B: Backend>(
    backend: &B,
    write: &dyn Fn(&str) -> Result<(), String>,
    call: u64,
    method: &str,
    params: Value,
) {
    answer_for(|| true, write, call, method, || route(backend, method, params)).await;
}

/// The route table over the real program.
pub async fn handle_call(
    _app: &tauri::AppHandle,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    route(&Production, method, params).await
}

/// Runs a call from the helper started as `generation` without blocking the
/// thread that reads its output, and writes the reply back to that helper
/// only. File work runs on a blocking thread.
pub fn spawn_call(app: &tauri::AppHandle, generation: u64, call: u64, method: String, params: Value) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let alive = || super::super::helper::is_current(generation);
        let write = |line: &str| super::super::helper::write_line_to(generation, line);
        let name = method.clone();
        answer_for(alive, write, call, &name, || async move {
            if method == "ai.token" {
                handle_call(&app, &method, params).await
            } else {
                tauri::async_runtime::spawn_blocking(move || route_sync(&Production, &method, &params))
                    .await
                    .unwrap_or_else(|_| Err("internal-error".to_string()))
            }
        })
        .await;
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::path::PathBuf;

    fn run<F: std::future::Future>(future: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(future)
    }

    struct Fake {
        secret: Option<String>,
        dir: PathBuf,
    }

    impl Backend for Fake {
        async fn chatgpt_token(&self) -> Result<String, String> {
            Ok("chatgpt-access".into())
        }
        fn secret(&self, name: &str) -> Result<Option<String>, String> {
            assert_eq!(name, "key:openai");
            Ok(self.secret.clone())
        }
        fn ollama_url(&self) -> String {
            "http://127.0.0.1:11434".into()
        }
        fn data_dir(&self) -> std::path::PathBuf {
            self.dir.clone()
        }
        fn app_path(&self, service: &str) -> Option<PathBuf> {
            (service == "claude-code").then(|| PathBuf::from("C:/pessoa é/claude.exe"))
        }
    }

    #[test]
    fn workspace_routes_go_through_the_data_folder_of_the_backend() {
        run(async {
            let dir = tempfile::tempdir().unwrap();
            let backend = Fake { secret: None, dir: dir.path().to_path_buf() };
            super::super::workspace::create_in(dir.path(), "w1", super::super::workspace::AnalysisKind::Ac, &json!({ "projectId": "p" })).unwrap();
            let wrote = route(
                &backend,
                "ai.workspace.write",
                json!({ "id": "w1", "path": "saida/a.md", "text": "x" }),
            )
            .await;
            assert!(wrote.is_ok());
            assert!(dir.path().join("ia-analises/w1/saida/a.md").exists());
            let refused = route(
                &backend,
                "ai.workspace.write",
                json!({ "id": "w1", "path": "../a.md", "text": "x" }),
            )
            .await;
            assert_eq!(refused.unwrap_err(), "invalid-path");
        })
    }

    #[test]
    fn citation_check_route_works_in_the_analysis_folder_of_the_backend() {
        run(async {
            let dir = tempfile::tempdir().unwrap();
            let backend = Fake { secret: None, dir: dir.path().to_path_buf() };
            super::super::workspace::create_in(dir.path(), "w1", super::super::workspace::AnalysisKind::Atr, &json!({ "projectId": "p" })).unwrap();
            std::fs::write(dir.path().join("ia-analises/w1/corpus/d1.txt"), "uma fala.\n").unwrap();
            let done = route(
                &backend,
                "ai.atr.verificar_citacoes",
                json!({ "id": "w1", "modo": "inventario", "dir": "corpus", "output": "manifesto-corpus.jsonl" }),
            )
            .await
            .unwrap();
            assert_eq!(done, json!({ "exit_code": 0, "linhas": 1, "resumo": { "arquivos": 1 } }));
            assert!(dir.path().join("ia-analises/w1/manifesto-corpus.jsonl").exists());
            let refused = route(
                &backend,
                "ai.atr.verificar_citacoes",
                json!({ "id": "w1", "modo": "inventario", "dir": "corpus", "output": "estado.json" }),
            )
            .await;
            assert_eq!(refused.unwrap_err(), "read-only em output");
        })
    }

    #[test]
    fn audit_route_works_in_the_analysis_folder_of_the_backend() {
        run(async {
            let dir = tempfile::tempdir().unwrap();
            let backend = Fake { secret: None, dir: dir.path().to_path_buf() };
            super::super::workspace::create_in(dir.path(), "w1", super::super::workspace::AnalysisKind::Atr, &json!({ "projectId": "p" })).unwrap();
            std::fs::write(dir.path().join("ia-analises/w1/r.md"), "Texto sem problema.\n").unwrap();
            let done = route(
                &backend,
                "ai.atr.auditar",
                json!({ "id": "w1", "subcomando": "sobrealegacao", "relatorio": ["r.md"], "output": "sobrealegacao.json" }),
            )
            .await
            .unwrap();
            assert_eq!(done, json!({ "exit_code": 0, "resumo": { "itens": 0, "classes": {}, "negados": 0 } }));
            assert!(dir.path().join("ia-analises/w1/sobrealegacao.json").exists());
            let refused = route(
                &backend,
                "ai.atr.auditar",
                json!({ "id": "w1", "subcomando": "sobrealegacao", "relatorio": ["r.md"], "output": "subagentes.jsonl" }),
            )
            .await;
            assert_eq!(refused.unwrap_err(), "read-only em output");
        })
    }

    #[test]
    fn anonymize_route_works_in_the_analysis_folder_of_the_backend_only_when_asked() {
        run(async {
            let dir = tempfile::tempdir().unwrap();
            let backend = Fake { secret: None, dir: dir.path().to_path_buf() };
            let ws = super::super::workspace::AnalysisKind::Atr;
            super::super::workspace::create_in(dir.path(), "w1", ws, &json!({ "projectId": "p", "anonymize": true })).unwrap();
            super::super::workspace::create_in(dir.path(), "w2", ws, &json!({ "projectId": "p" })).unwrap();
            for id in ["w1", "w2"] {
                std::fs::write(dir.path().join(format!("ia-analises/{id}/corpus/d1.txt")), "Fala da Ana.\n").unwrap();
            }
            let nomes = json!([{ "texto": "Ana", "classe": "PESSOA" }]);
            let done = route(&backend, "ai.anonymize", json!({ "id": "w1", "nomes": nomes })).await.unwrap();
            assert_eq!(done, json!({ "trocas": 1, "por_classe": { "PESSOA": 1, "LOCAL": 0, "ORG": 0, "CONTATO": 0 }, "nao_encontrados": 0 }));
            let copy = std::fs::read_to_string(dir.path().join("ia-analises/w1/corpus-anonimizado/d1.txt")).unwrap();
            assert_eq!(copy, "Fala da [PESSOA_1].\n");
            let refused = route(&backend, "ai.anonymize", json!({ "id": "w2", "nomes": nomes })).await;
            assert_eq!(refused.unwrap_err(), "anonymize-off");
        })
    }

    #[test]
    fn tool_descriptions_come_from_the_tools_crate() {
        run(async {
            let backend = Fake { secret: None, dir: PathBuf::new() };
            let got = route(&backend, "ai.tools.descriptions", json!({})).await.unwrap();
            assert_eq!(
                got,
                json!({
                    "auditar_analise": labiia_atr::DESCRICAO_FERRAMENTA,
                    "anonimizar": labiia_atr::DESCRICAO_ANONIMIZAR,
                })
            );
            assert!(got["auditar_analise"].as_str().unwrap().contains("aptidao"));
            assert!(got["anonimizar"].as_str().unwrap().contains("PESSOA"));
        })
    }

    #[test]
    fn a_call_from_a_helper_that_has_gone_changes_nothing_and_gets_no_reply() {
        run(async {
            let dir = tempfile::tempdir().unwrap();
            let backend = Fake { secret: None, dir: dir.path().to_path_buf() };
            super::super::workspace::create_in(dir.path(), "w1", super::super::workspace::AnalysisKind::Ac, &json!({ "projectId": "p" })).unwrap();
            let written = RefCell::new(Vec::<String>::new());
            let write = |l: &str| {
                written.borrow_mut().push(l.to_string());
                Ok(())
            };
            let gone = || false;
            for (method, params) in [
                ("ai.state.save", json!({ "id": "w1", "state": { "k": 9 } })),
                ("ai.workspace.write", json!({ "id": "w1", "path": "saida/tarde.md", "text": "x" })),
                ("ai.subagents.append", json!({ "id": "w1", "line": { "n": 1 } })),
            ] {
                answer_for(gone, &write, 1, method, || route(&backend, method, params.clone())).await;
            }
            assert!(!dir.path().join("ia-analises/w1/saida/tarde.md").exists());
            assert!(!dir.path().join("ia-analises/w1/estado.json").exists());
            // A reading route may run, but its reply is dropped too.
            answer_for(gone, &write, 2, "ai.workspace.list", || route(&backend, "ai.workspace.list", json!({ "id": "w1" }))).await;
            assert!(written.borrow().is_empty());
            // The helper that asked is still there: the reply goes to it.
            let alive = || true;
            answer_for(alive, &write, 3, "ai.state.save", || route(&backend, "ai.state.save", json!({ "id": "w1", "state": { "k": 1 } }))).await;
            assert_eq!(written.borrow().len(), 1);
            assert!(dir.path().join("ia-analises/w1/estado.json").exists());
        })
    }

    #[test]
    fn a_helper_that_goes_while_its_call_runs_gets_no_reply() {
        run(async {
            let dir = tempfile::tempdir().unwrap();
            let backend = Fake { secret: None, dir: dir.path().to_path_buf() };
            super::super::workspace::create_in(dir.path(), "w1", super::super::workspace::AnalysisKind::Ac, &json!({ "projectId": "p" })).unwrap();
            let written = RefCell::new(Vec::<String>::new());
            let write = |l: &str| {
                written.borrow_mut().push(l.to_string());
                Ok(())
            };
            let checks = std::cell::Cell::new(0);
            // Alive when the call starts, gone when it ends.
            let alive = || {
                checks.set(checks.get() + 1);
                checks.get() == 1
            };
            answer_for(alive, &write, 5, "ai.state.save", || route(&backend, "ai.state.save", json!({ "id": "w1", "state": { "k": 1 } }))).await;
            assert_eq!(checks.get(), 2);
            assert!(written.borrow().is_empty());
        })
    }

    #[test]
    fn the_helper_is_told_where_an_app_is_or_that_it_is_not_here() {
        run(async {
            let backend = Fake { secret: None, dir: PathBuf::new() };
            let ask = |service: Value| route(&backend, "ai.appPath", json!({ "service": service }));
            assert_eq!(ask(json!("claude-code")).await.unwrap(), json!({ "path": "C:/pessoa é/claude.exe" }));
            assert_eq!(ask(json!("antigravity")).await.unwrap(), json!({ "path": null }));
            assert!(ask(Value::Null).await.is_err());
            assert!(!changes_state("ai.appPath"));
        })
    }

    #[test]
    fn unknown_method_is_an_error_reply() {
        run(async {
            let backend = Fake { secret: None, dir: PathBuf::new() };
            let err = route(&backend, "no.such", Value::Null).await.unwrap_err();
            assert_eq!(err, "unknown-method: no.such");
            let written = RefCell::new(Vec::<String>::new());
            let write = |l: &str| {
                written.borrow_mut().push(l.to_string());
                Ok(())
            };
            answer(&backend, &write, 9, "no.such", Value::Null).await;
            let sent: Value = serde_json::from_str(&written.borrow()[0]).unwrap();
            assert_eq!(
                sent,
                json!({ "reply": 9, "ok": false, "error": "unknown-method: no.such" })
            );
        })
    }

    #[test]
    fn ai_token_reply_is_written_only_to_helper_stdin() {
        run(async {
            let backend = Fake {
                secret: Some("sk-SECRET".into()),
                dir: PathBuf::new(),
            };
            let written = RefCell::new(Vec::<String>::new());
            let write = |l: &str| {
                written.borrow_mut().push(l.to_string());
                Ok(())
            };
            answer(
                &backend,
                &write,
                4,
                "ai.token",
                json!({ "service": "openai" }),
            )
            .await;
            let sent: Value = serde_json::from_str(&written.borrow()[0]).unwrap();
            assert_eq!(
                sent,
                json!({ "reply": 4, "ok": true, "result": { "token": "sk-SECRET" } })
            );
            assert_eq!(written.borrow().len(), 1);
            assert!(
                written.borrow()[0].ends_with('}'),
                "one line, no newline inside"
            );
        })
    }

    #[test]
    fn token_cases_never_put_a_value_in_an_error() {
        run(async {
            let none = Fake { secret: None, dir: PathBuf::new() };
            assert_eq!(
                route(&none, "ai.token", json!({ "service": "ollama" }))
                    .await
                    .unwrap(),
                json!({ "token": null })
            );
            // An AI app signs in by itself: there is nothing to look for.
            for service in ["claude-code", "antigravity", "connected-app"] {
                assert_eq!(route(&none, "ai.token", json!({ "service": service })).await.unwrap(), json!({ "token": null }));
            }
            assert_eq!(
                route(&none, "ai.token", json!({ "service": "openai" }))
                    .await
                    .unwrap_err(),
                "no key saved"
            );
            assert_eq!(
                route(&none, "ai.token", json!({ "service": "chatgpt" }))
                    .await
                    .unwrap(),
                json!({ "token": "chatgpt-access" })
            );
            assert!(route(&none, "ai.token", json!({ "service": "nope" }))
                .await
                .is_err());
            assert_eq!(
                route(&none, "ai.settings", Value::Null).await.unwrap(),
                json!({ "ollamaUrl": "http://127.0.0.1:11434" })
            );
        })
    }
}
