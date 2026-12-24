//! The AI settings: where Ollama runs, this computer's id and which notices
//! the researcher has seen. They live in `<data>/ai/config.json`. A key
//! never goes in there; keys belong to the vault (`vault.rs`).

use super::vault::ServiceId;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const DEFAULT_OLLAMA_URL: &str = "http://127.0.0.1:11434";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiSettings {
    pub ollama_url: String,
    /// Identifies this computer to the services that ask for it.
    pub host_id: String,
    /// Services whose first-send notice the researcher has confirmed.
    pub first_send_seen: Vec<ServiceId>,
    pub chatgpt_welcome_seen: bool,
}

impl Default for AiSettings {
    fn default() -> Self {
        AiSettings {
            ollama_url: DEFAULT_OLLAMA_URL.to_string(),
            host_id: String::new(),
            first_send_seen: Vec::new(),
            chatgpt_welcome_seen: false,
        }
    }
}

/// The settings as they are in the file. The AI apps have a list of their own
/// there: versions 0.5.0 and 0.5.1 refuse the whole file when
/// `firstSendSeen` names a service they do not know, and would lose Ollama's
/// address, but they pass over a field they do not know. For the same
/// reason, a service added from now on belongs in the second list, where a
/// name this version does not know is passed over.
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Stored {
    #[serde(flatten)]
    settings: AiSettings,
    first_send_seen_apps: Vec<serde_json::Value>,
}

/// The services that versions 0.5.0 and 0.5.1 know.
fn known_since_0_5_0(service: &ServiceId) -> bool {
    use ServiceId::*;
    match service {
        ChatGpt | OpenAi | Anthropic | Gemini | OpenRouter | OpenCodeGo | Ollama => true,
        ClaudeCode | Antigravity | ConnectedApp => false,
    }
}

impl Stored {
    fn of(settings: &AiSettings) -> Stored {
        let mut settings = settings.clone();
        let (known, apps): (Vec<_>, Vec<_>) = settings.first_send_seen.into_iter().partition(known_since_0_5_0);
        settings.first_send_seen = known;
        Stored { settings, first_send_seen_apps: apps.iter().map(|s| s.as_str().into()).collect() }
    }

    fn into_settings(self) -> AiSettings {
        let mut settings = self.settings;
        for name in self.first_send_seen_apps {
            if let Ok(service) = serde_json::from_value::<ServiceId>(name)
                && !settings.first_send_seen.contains(&service)
            {
                settings.first_send_seen.push(service);
            }
        }
        settings
    }
}

/// The fields the window may change; absent ones stay as they are. The
/// computer's id is not among them.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiSettingsPatch {
    pub ollama_url: Option<String>,
    pub first_send_seen: Option<Vec<ServiceId>>,
    pub chatgpt_welcome_seen: Option<bool>,
}

fn config_path(data_dir: &Path) -> PathBuf {
    data_dir.join("ai").join("config.json")
}

/// Reads the settings. Only a file that does not exist gives the defaults,
/// with a new computer id, and is saved. Any other failure (a file the
/// antivirus holds for a moment, a damaged file) is the error
/// `settings-unreadable` and leaves the file as it is, so a passing failure
/// never resets the researcher's settings.
pub fn try_load(data_dir: &Path) -> Result<AiSettings, String> {
    let mut settings: AiSettings = match std::fs::read(config_path(data_dir)) {
        Ok(bytes) => serde_json::from_slice::<Stored>(&bytes).map_err(|_| "settings-unreadable".to_string())?.into_settings(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => AiSettings::default(),
        Err(_) => return Err("settings-unreadable".to_string()),
    };
    if settings.host_id.is_empty() {
        settings.host_id = uuid::Uuid::new_v4().to_string();
        let _ = save(data_dir, &settings);
    }
    Ok(settings)
}

/// The settings for the program's own use: when the file cannot be read,
/// the defaults for this moment only, never saved over the file.
pub fn load(data_dir: &Path) -> AiSettings {
    try_load(data_dir).unwrap_or_else(|_| AiSettings { host_id: uuid::Uuid::new_v4().to_string(), ..AiSettings::default() })
}

/// Writes the file whole or not at all: a temporary file, then a rename.
pub fn save(data_dir: &Path, settings: &AiSettings) -> Result<(), String> {
    let path = config_path(data_dir);
    let folder = path.parent().ok_or("no folder")?;
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let temporary = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(&Stored::of(settings)).map_err(|e| e.to_string())?;
    std::fs::write(&temporary, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&temporary, &path).map_err(|e| {
        let _ = std::fs::remove_file(&temporary);
        e.to_string()
    })
}

fn valid_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://")) && lower.len() > "https://".len()
}

pub fn apply_patch(data_dir: &Path, patch: AiSettingsPatch) -> Result<AiSettings, String> {
    // Never written over a file that could not be read.
    let mut settings = try_load(data_dir)?;
    if let Some(url) = patch.ollama_url {
        let url = url.trim().trim_end_matches('/').to_string();
        if !valid_url(&url) {
            return Err("invalid-url".to_string());
        }
        settings.ollama_url = url;
    }
    if let Some(seen) = patch.first_send_seen {
        let mut unique: Vec<ServiceId> = Vec::new();
        for service in seen {
            if !unique.contains(&service) {
                unique.push(service);
            }
        }
        settings.first_send_seen = unique;
    }
    if let Some(seen) = patch.chatgpt_welcome_seen {
        settings.chatgpt_welcome_seen = seen;
    }
    save(data_dir, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn ai_settings_get() -> Result<AiSettings, String> {
    try_load(crate::storage::user_data_dir())
}

#[tauri::command]
pub fn ai_settings_set(patch: AiSettingsPatch) -> Result<AiSettings, String> {
    apply_patch(crate::storage::user_data_dir(), patch)
}

#[cfg(test)]
mod tests {
    use super::super::vault::{MemoryStore, write_secret};
    use super::*;

    #[test]
    fn settings_file_never_holds_a_key() {
        let dir = tempfile::tempdir().unwrap();
        let store = MemoryStore::default();
        write_secret(&store, None, "key:openai", "sk-SECRETVALUE").unwrap();
        apply_patch(
            dir.path(),
            AiSettingsPatch {
                ollama_url: Some("http://192.168.0.5:11434/".into()),
                first_send_seen: Some(vec![ServiceId::OpenAi]),
                chatgpt_welcome_seen: Some(true),
            },
        )
        .unwrap();
        let text = std::fs::read_to_string(dir.path().join("ai").join("config.json")).unwrap();
        assert!(!text.contains("SECRETVALUE"));
        assert!(text.contains("192.168.0.5"));
    }

    #[test]
    fn the_first_send_notice_of_an_ai_app_is_remembered() {
        let dir = tempfile::tempdir().unwrap();
        let seen: AiSettingsPatch = serde_json::from_str(r#"{"firstSendSeen":["claude-code","antigravity","connected-app"]}"#).unwrap();
        apply_patch(dir.path(), seen).unwrap();
        assert_eq!(load(dir.path()).first_send_seen, [ServiceId::ClaudeCode, ServiceId::Antigravity, ServiceId::ConnectedApp]);
    }

    #[test]
    fn the_file_stays_readable_by_the_versions_without_ai_apps() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ai").join("config.json");
        let seen = [ServiceId::OpenAi, ServiceId::ClaudeCode, ServiceId::Ollama, ServiceId::ConnectedApp];
        apply_patch(dir.path(), AiSettingsPatch { first_send_seen: Some(seen.to_vec()), ..Default::default() }).unwrap();
        let file: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(file["firstSendSeen"], serde_json::json!(["openai", "ollama"]), "the only names 0.5.1 may meet there");
        assert_eq!(file["firstSendSeenApps"], serde_json::json!(["claude-code", "connected-app"]));
        let now = load(dir.path()).first_send_seen;
        assert!(now.len() == seen.len() && seen.iter().all(|s| now.contains(s)));
    }

    #[test]
    fn a_later_versions_app_does_not_cost_the_rest_of_the_settings() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("ai")).unwrap();
        let path = dir.path().join("ai").join("config.json");
        std::fs::write(&path, r#"{"ollamaUrl":"http://10.0.0.5:11434","hostId":"h","firstSendSeen":["openai"],"firstSendSeenApps":["antigravity","some-app"]}"#).unwrap();
        let settings = try_load(dir.path()).unwrap();
        assert_eq!(settings.ollama_url, "http://10.0.0.5:11434");
        assert_eq!(settings.first_send_seen, [ServiceId::OpenAi, ServiceId::Antigravity]);
    }

    #[test]
    fn defaults_point_ollama_at_this_computer_and_create_a_host_id_once() {
        let dir = tempfile::tempdir().unwrap();
        let first = load(dir.path());
        assert_eq!(first.ollama_url, "http://127.0.0.1:11434");
        assert!(!first.host_id.is_empty());
        assert_eq!(load(dir.path()).host_id, first.host_id);
    }

    #[test]
    fn a_patch_changes_only_what_it_names_and_rejects_a_bad_address() {
        let dir = tempfile::tempdir().unwrap();
        let before = load(dir.path());
        let after = apply_patch(
            dir.path(),
            AiSettingsPatch { chatgpt_welcome_seen: Some(true), ..Default::default() },
        )
        .unwrap();
        assert_eq!(after.ollama_url, before.ollama_url);
        assert_eq!(after.host_id, before.host_id);
        assert!(after.chatgpt_welcome_seen);
        let bad = apply_patch(
            dir.path(),
            AiSettingsPatch { ollama_url: Some("file:///etc".into()), ..Default::default() },
        );
        assert!(bad.is_err());
        assert_eq!(load(dir.path()).ollama_url, before.ollama_url);
    }

    #[test]
    fn a_settings_file_that_cannot_be_read_is_an_error_and_is_left_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        apply_patch(dir.path(), AiSettingsPatch { ollama_url: Some("http://192.168.0.5:11434".into()), ..Default::default() }).unwrap();
        let path = dir.path().join("ai").join("config.json");
        // A damaged file.
        std::fs::write(&path, b"{ \"ollamaUrl\": ").unwrap();
        assert_eq!(try_load(dir.path()).unwrap_err(), "settings-unreadable");
        assert!(apply_patch(dir.path(), AiSettingsPatch { chatgpt_welcome_seen: Some(true), ..Default::default() }).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"{ \"ollamaUrl\": ");
        // The program still gets usable settings, and the file is still not touched.
        assert_eq!(load(dir.path()).ollama_url, DEFAULT_OLLAMA_URL);
        assert_eq!(std::fs::read(&path).unwrap(), b"{ \"ollamaUrl\": ");
        // A path that is not a file (it cannot be read, but it exists).
        let other = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(other.path().join("ai").join("config.json")).unwrap();
        assert_eq!(try_load(other.path()).unwrap_err(), "settings-unreadable");
        assert!(other.path().join("ai").join("config.json").is_dir());
    }
}
