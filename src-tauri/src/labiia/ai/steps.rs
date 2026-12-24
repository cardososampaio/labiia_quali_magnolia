//! A call of a connected AI app to the steps of the analysis in progress
//! (`next_step`, `read_step`, `submit_step`), on to the helper, which keeps
//! the queue (`src/helper/ai/hosted/`).

use serde_json::{Value, json};
use tauri::AppHandle;

/// What the helper says when there is no analysis (`NONE` in
/// `src/helper/ai/hosted/steps.ts`), for when there is no helper to say it.
const NONE: &str =
    "No analysis is in progress in labiia_quali. Start one with start_analysis, or ask the researcher to resume it in AI Results (Resultados da IA).";

/// Only what the helper reads goes on to it.
fn step_params(params: &Value) -> Value {
    json!({ "session": params["session"], "client": params["client"], "name": params["name"], "input": params["input"] })
}

fn none() -> Value {
    json!({ "status": "none", "text": NONE })
}

/// `{session, client, name, input}` → `{status, text, isError?}`. The helper
/// answers within about 45 s, with a step or saying there is none yet. An
/// analysis only runs inside the helper, so without one there is none in
/// progress, and an app's question is no reason to start it.
#[tauri::command]
pub async fn ai_step(app: AppHandle, params: Value) -> Result<Value, String> {
    if !crate::labiia::helper::is_running() {
        return Ok(none());
    }
    crate::labiia::helper::request(&app, "ai.step", step_params(&params)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_a_helper_the_app_reads_the_same_words_the_helper_would_say() {
        assert!(!crate::labiia::helper::is_running(), "no test starts the helper");
        let steps = include_str!("../../../../src/helper/ai/hosted/steps.ts");
        assert!(steps.contains(&format!("'{NONE}'")), "NONE changed in steps.ts");
        assert_eq!(none()["status"], "none");
        assert!(none().get("isError").is_none());
    }

    #[test]
    fn only_the_fields_of_a_call_reach_the_helper() {
        let sent = step_params(&json!({ "session": "s", "client": "claude-ai", "name": "next_step", "input": { "conversation": "rival" }, "callId": "x", "token": "t" }));
        assert_eq!(sent, json!({ "session": "s", "client": "claude-ai", "name": "next_step", "input": { "conversation": "rival" } }));
    }
}
