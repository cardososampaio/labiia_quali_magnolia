//! Commands that ask the helper about a service: its models, a connection
//! test, the OpenCode Go usage and one answer to one message. The key is never part of a request or an
//! answer here: the helper asks for it itself (`ai.token`) and returns only
//! model names, an i18n key and a short detail.

use super::vault::ServiceId;
use crate::labiia::helper::request;
use serde_json::{json, Value};
use tauri::AppHandle;

type CmdResult<T> = Result<T, String>;

fn service_params(service: ServiceId) -> Value {
    json!({ "service": service.as_str() })
}

fn test_params(service: ServiceId, model: Option<String>) -> Value {
    let model = model.map(|m| m.trim().to_string()).filter(|m| !m.is_empty());
    match model {
        Some(model) => json!({ "service": service.as_str(), "model": model }),
        None => service_params(service),
    }
}

/// The models the service offers: `[{ id, label, contextTokens? }]`.
#[tauri::command]
pub async fn ai_list_models(app: AppHandle, service: ServiceId) -> CmdResult<Value> {
    request(&app, "ai.listModels", service_params(service)).await
}

/// `{ ok, messageKey?, detail? }`. With a model it also sends a minimal request.
#[tauri::command]
pub async fn ai_test_connection(
    app: AppHandle,
    service: ServiceId,
    model: Option<String>,
) -> CmdResult<Value> {
    request(&app, "ai.testConnection", test_params(service, model)).await
}

/// The three OpenCode Go plan windows.
#[tauri::command]
pub async fn ai_go_usage(app: AppHandle) -> CmdResult<Value> {
    request(&app, "ai.goUsage", Value::Null).await
}

/// One answer to one message, with no tools: `{ text }`. The window sends
/// the model, the system text and the message; the helper checks them.
#[tauri::command]
pub async fn ai_complete(
    app: AppHandle,
    model: Value,
    system: String,
    prompt: String,
) -> CmdResult<Value> {
    request(&app, "ai.complete", complete_params(model, system, prompt)).await
}

fn complete_params(model: Value, system: String, prompt: String) -> Value {
    json!({ "model": model, "system": system, "prompt": prompt })
}

/// Which way of offering tools the ChatGPT plan accepts. Development builds
/// only: the answer lists the HTTP status and error code of each shape.
#[cfg(debug_assertions)]
#[tauri::command]
pub async fn ai_probe_chatgpt_tools(app: AppHandle, model: Option<String>) -> CmdResult<Value> {
    request(&app, "ai.probeChatgptTools", test_params(ServiceId::ChatGpt, model)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_names_the_service_and_never_carries_a_key() {
        let params = service_params(ServiceId::OpenCodeGo);
        assert_eq!(params, json!({ "service": "opencode-go" }));
    }

    #[test]
    fn a_complete_request_carries_only_the_model_system_and_message() {
        let params = complete_params(json!({ "service": "openai", "model": "m" }), "s".into(), "p".into());
        assert_eq!(params, json!({ "model": { "service": "openai", "model": "m" }, "system": "s", "prompt": "p" }));
    }

    #[test]
    fn a_blank_model_is_left_out_of_the_test_request() {
        assert_eq!(test_params(ServiceId::OpenAi, Some("  ".into())), json!({ "service": "openai" }));
        assert_eq!(test_params(ServiceId::OpenAi, None), json!({ "service": "openai" }));
        assert_eq!(
            test_params(ServiceId::OpenAi, Some(" m1 ".into())),
            json!({ "service": "openai", "model": "m1" })
        );
    }
}
