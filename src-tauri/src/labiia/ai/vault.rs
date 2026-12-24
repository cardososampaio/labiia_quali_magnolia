//! Credentials for the AI services, kept in the system vault (Windows
//! Credential Manager, macOS Keychain). Nothing here writes a secret to a
//! file, an event, an error message or a log, and no command returns one
//! to the window.
//!
//! The Windows vault takes at most 2560 bytes per entry, counted after it
//! converts the secret to UTF-16, and the ChatGPT tokens are longer, so on
//! Windows a secret is stored in chunks. The macOS Keychain has no such
//! limit, and each item of an ad-hoc signed build may ask the researcher for
//! permission, so there a secret is one item; the chunked form is still read
//! when it exists.

use serde::{Deserialize, Serialize};
#[cfg(test)]
use std::collections::HashMap;
use std::path::Path;
#[cfg(test)]
use std::sync::Mutex;

/// The vault entry's service name.
const SERVICE: &str = "labiia_quali";
/// Largest chunk, in UTF-16 code units. The Windows vault refuses entries
/// over 2560 bytes of UTF-16 (1280 units); 1200 leaves a margin.
const CHUNK_UTF16_UNITS: usize = 1200;
/// Whether this system stores secrets in chunks (see the module comment).
const CHUNKED: bool = cfg!(windows);
/// Name of ChatGPT's saved sign-in in the vault.
const CHATGPT_TOKENS: &str = "chatgpt:tokens";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ServiceId {
    #[serde(rename = "chatgpt")]
    ChatGpt,
    #[serde(rename = "openai")]
    OpenAi,
    #[serde(rename = "anthropic")]
    Anthropic,
    #[serde(rename = "gemini")]
    Gemini,
    #[serde(rename = "openrouter")]
    OpenRouter,
    #[serde(rename = "opencode-go")]
    OpenCodeGo,
    #[serde(rename = "ollama")]
    Ollama,
    /// Claude Code, started by the program; the sign-in is the app's own.
    #[serde(rename = "claude-code")]
    ClaudeCode,
    /// Antigravity, started by the program; the sign-in is the app's own.
    #[serde(rename = "antigravity")]
    Antigravity,
    /// An app the researcher has open, connected through MCP.
    #[serde(rename = "connected-app")]
    ConnectedApp,
}

impl ServiceId {
    pub fn as_str(self) -> &'static str {
        match self {
            ServiceId::ChatGpt => "chatgpt",
            ServiceId::OpenAi => "openai",
            ServiceId::Anthropic => "anthropic",
            ServiceId::Gemini => "gemini",
            ServiceId::OpenRouter => "openrouter",
            ServiceId::OpenCodeGo => "opencode-go",
            ServiceId::Ollama => "ollama",
            ServiceId::ClaudeCode => "claude-code",
            ServiceId::Antigravity => "antigravity",
            ServiceId::ConnectedApp => "connected-app",
        }
    }

    /// Vault name of the API key. ChatGPT signs in (its tokens have their
    /// own name), Ollama has no key, and an AI app keeps its own sign-in,
    /// which the program never sees.
    pub fn key_name(self) -> Option<String> {
        match self {
            ServiceId::ChatGpt | ServiceId::Ollama | ServiceId::ClaudeCode | ServiceId::Antigravity | ServiceId::ConnectedApp => None,
            other => Some(format!("key:{}", other.as_str())),
        }
    }

    /// The services that keep a credential in the vault.
    const WITH_CREDENTIALS: [ServiceId; 6] = [
        ServiceId::ChatGpt,
        ServiceId::OpenAi,
        ServiceId::Anthropic,
        ServiceId::Gemini,
        ServiceId::OpenRouter,
        ServiceId::OpenCodeGo,
    ];
}

/// A place that keeps small text values by account name.
pub trait Store: Send + Sync {
    fn set(&self, account: &str, value: &str) -> Result<(), String>;
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

/// The system vault.
pub struct SystemStore;

impl SystemStore {
    fn entry(account: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, account).map_err(|e| e.to_string())
    }
}

impl Store for SystemStore {
    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        Self::entry(account)?.set_password(value).map_err(|e| e.to_string())
    }

    fn get(&self, account: &str) -> Result<Option<String>, String> {
        match Self::entry(account)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        match Self::entry(account)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

/// A vault in memory, for tests: they never touch the real one.
#[cfg(test)]
#[derive(Default)]
pub struct MemoryStore {
    values: Mutex<HashMap<String, String>>,
}

#[cfg(test)]
impl MemoryStore {
    pub fn accounts(&self) -> Vec<String> {
        let mut names: Vec<String> = self.values.lock().unwrap().keys().cloned().collect();
        names.sort();
        names
    }

    pub fn value(&self, account: &str) -> Option<String> {
        self.values.lock().unwrap().get(account).cloned()
    }
}

#[cfg(test)]
impl Store for MemoryStore {
    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        self.values.lock().unwrap().insert(account.to_string(), value.to_string());
        Ok(())
    }

    fn get(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self.values.lock().unwrap().get(account).cloned())
    }

    fn delete(&self, account: &str) -> Result<(), String> {
        self.values.lock().unwrap().remove(account);
        Ok(())
    }
}

/// The vault account for a secret. With a test data folder the account
/// carries a suffix from that folder, so tests never read or overwrite the
/// researcher's real credentials.
fn base_account(name: &str, test_dir: Option<&Path>) -> String {
    match test_dir {
        None => format!("ai:{name}"),
        Some(dir) => {
            let digest = ring::digest::digest(&ring::digest::SHA256, dir.to_string_lossy().as_bytes());
            let hex: String = digest.as_ref().iter().take(4).map(|b| format!("{b:02x}")).collect();
            format!("ai:{name}:{hex}")
        }
    }
}

fn chunk_account(base: &str, index: usize) -> String {
    format!("{base}#{index}")
}

fn count_account(base: &str) -> String {
    format!("{base}#n")
}

/// Cuts text into pieces of at most `CHUNK_UTF16_UNITS` UTF-16 code units,
/// never inside a character.
fn split_chunks(value: &str) -> Vec<&str> {
    let mut chunks = Vec::new();
    let mut start = 0;
    let mut units = 0;
    for (index, ch) in value.char_indices() {
        let width = ch.len_utf16();
        if units + width > CHUNK_UTF16_UNITS {
            chunks.push(&value[start..index]);
            start = index;
            units = 0;
        }
        units += width;
    }
    if start < value.len() {
        chunks.push(&value[start..]);
    }
    chunks
}

fn sha256_hex(text: &str) -> String {
    let digest = ring::digest::digest(&ring::digest::SHA256, text.as_bytes());
    digest.as_ref().iter().map(|b| format!("{b:02x}")).collect()
}

/// The counter entry reads `<chunk count>:<SHA-256 of the whole value>`.
fn stored_count(store: &dyn Store, base: &str) -> Result<Option<(usize, String)>, String> {
    match store.get(&count_account(base))? {
        None => Ok(None),
        Some(text) => {
            let (count, hash) = text.split_once(':').ok_or("the vault entry is damaged")?;
            let count = count.parse::<usize>().map_err(|_| "the vault entry is damaged".to_string())?;
            Ok(Some((count, hash.to_string())))
        }
    }
}

pub fn write_secret(store: &dyn Store, test_dir: Option<&Path>, name: &str, value: &str) -> Result<(), String> {
    write_secret_as(store, test_dir, name, value, CHUNKED)
}

fn write_secret_as(
    store: &dyn Store,
    test_dir: Option<&Path>,
    name: &str,
    value: &str,
    chunked: bool,
) -> Result<(), String> {
    let base = base_account(name, test_dir);
    // A damaged counter only means there is no old value to clean up.
    let old = stored_count(store, &base).ok().flatten().map_or(0, |(n, _)| n);
    if !chunked {
        // One item. A chunked value left by an older version is removed
        // afterwards; the single item is read first, so a failed cleanup
        // never brings the old value back.
        store.set(&base, value)?;
        for i in 0..old {
            let _ = store.delete(&chunk_account(&base, i));
        }
        let _ = store.delete(&count_account(&base));
        return Ok(());
    }
    let chunks = split_chunks(value);
    // Chunks first, then the counter. A failure in between can leave new
    // chunks beside the old counter; the counter's hash of the whole value
    // then no longer matches what is read, so the entry reads as an error
    // and never as a mix of old and new chunks.
    for (i, chunk) in chunks.iter().enumerate() {
        store.set(&chunk_account(&base, i), chunk)?;
    }
    store.set(&count_account(&base), &format!("{}:{}", chunks.len(), sha256_hex(value)))?;
    // The new value is committed by now: failing to remove leftover chunks
    // of a longer old value, or a single item, must not make the save look
    // failed. A single item would be read before the chunks, so it goes.
    for i in chunks.len()..old {
        let _ = store.delete(&chunk_account(&base, i));
    }
    if store.get(&base).ok().flatten().is_some() {
        store.delete(&base)?;
    }
    Ok(())
}

// Read by the services' sign-in and requests, not yet by a command.
#[allow(dead_code)]
pub fn read_secret(store: &dyn Store, test_dir: Option<&Path>, name: &str) -> Result<Option<String>, String> {
    let base = base_account(name, test_dir);
    if let Some(value) = store.get(&base)? {
        return Ok(Some(value));
    }
    let Some((count, hash)) = stored_count(store, &base)? else {
        return Ok(None);
    };
    let mut value = String::new();
    for i in 0..count {
        match store.get(&chunk_account(&base, i))? {
            Some(chunk) => value.push_str(&chunk),
            None => return Err("the vault entry is incomplete".to_string()),
        }
    }
    if sha256_hex(&value) != hash {
        return Err("the vault entry is damaged".to_string());
    }
    Ok(Some(value))
}

pub fn remove_secret(store: &dyn Store, test_dir: Option<&Path>, name: &str) -> Result<(), String> {
    let base = base_account(name, test_dir);
    let count = stored_count(store, &base).ok().flatten().map_or(0, |(n, _)| n);
    for i in 0..count {
        store.delete(&chunk_account(&base, i))?;
    }
    store.delete(&count_account(&base))?;
    store.delete(&base)
}

fn test_dir() -> Option<std::path::PathBuf> {
    crate::labiia::data_dir_override()
}

pub fn set_secret(name: &str, value: &str) -> Result<(), String> {
    write_secret(&SystemStore, test_dir().as_deref(), name, value)
}

pub fn get_secret(name: &str) -> Result<Option<String>, String> {
    read_secret(&SystemStore, test_dir().as_deref(), name)
}

pub fn delete_secret(name: &str) -> Result<(), String> {
    remove_secret(&SystemStore, test_dir().as_deref(), name)
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct KeyStatus {
    pub service: ServiceId,
    pub saved: bool,
}

/// Which services have a credential saved: a key, or for ChatGPT its
/// sign-in. Only whether it exists, never the value.
pub fn key_status(store: &dyn Store, test_dir: Option<&Path>) -> Result<Vec<KeyStatus>, String> {
    ServiceId::WITH_CREDENTIALS
        .iter()
        .map(|&service| {
            let name = service.key_name().unwrap_or_else(|| CHATGPT_TOKENS.to_string());
            let base = base_account(&name, test_dir);
            let saved = store.get(&base)?.is_some() || stored_count(store, &base)?.is_some();
            Ok(KeyStatus { service, saved })
        })
        .collect()
}

/// The vault line of the diagnostics report: whether the vault works, found
/// by saving and deleting a test entry, and which services have a
/// credential saved (never the credentials).
pub fn diagnostics_line(store: &dyn Store, test_dir: Option<&Path>) -> String {
    use crate::i18n::{t, t_with};
    let probe = write_secret(store, test_dir, "diagnostics-probe", "ok")
        .and_then(|_| remove_secret(store, test_dir, "diagnostics-probe"));
    match probe {
        Err(error) => t_with("labiia.ai.vaultUnavailable", &[("error", &error)]),
        Ok(()) => {
            let saved: Vec<&str> = key_status(store, test_dir)
                .unwrap_or_default()
                .into_iter()
                .filter(|s| s.saved)
                .map(|s| s.service.as_str())
                .collect();
            let list = if saved.is_empty() { t("labiia.ai.vaultNoKeys") } else { saved.join(", ") };
            t_with("labiia.ai.vaultAvailable", &[("list", &list)])
        }
    }
}

/// Saves an API key. The key goes to the vault only.
#[tauri::command]
pub fn ai_set_key(service: ServiceId, key: String) -> Result<(), String> {
    let name = service
        .key_name()
        .ok_or_else(|| crate::i18n::t("labiia.ai.noKeyForService"))?;
    let key = key.trim();
    if key.is_empty() {
        return Err(crate::i18n::t("labiia.ai.emptyKey"));
    }
    set_secret(&name, key)
}

#[tauri::command]
pub fn ai_delete_key(service: ServiceId) -> Result<(), String> {
    match service.key_name() {
        Some(name) => delete_secret(&name),
        None => Ok(()),
    }
}

#[tauri::command]
pub fn ai_key_status() -> Result<Vec<KeyStatus>, String> {
    key_status(&SystemStore, test_dir().as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_saved_key_is_read_back_and_deleted() {
        let store = MemoryStore::default();
        write_secret(&store, None, "key:openai", "sk-abc").unwrap();
        assert_eq!(read_secret(&store, None, "key:openai").unwrap().as_deref(), Some("sk-abc"));
        remove_secret(&store, None, "key:openai").unwrap();
        assert_eq!(read_secret(&store, None, "key:openai").unwrap(), None);
        assert!(store.accounts().is_empty());
    }

    #[test]
    fn status_never_contains_the_key() {
        let store = MemoryStore::default();
        write_secret(&store, None, "key:anthropic", "sk-ant-SECRETVALUE").unwrap();
        let status = key_status(&store, None).unwrap();
        let json = serde_json::to_string(&status).unwrap();
        assert!(!json.contains("SECRETVALUE"));
        assert!(status.contains(&KeyStatus { service: ServiceId::Anthropic, saved: true }));
        assert!(status.contains(&KeyStatus { service: ServiceId::OpenAi, saved: false }));
    }

    #[test]
    fn service_ids_use_the_names_the_window_sends() {
        let json = serde_json::to_string(&[ServiceId::ChatGpt, ServiceId::OpenCodeGo, ServiceId::Ollama]).unwrap();
        assert_eq!(json, r#"["chatgpt","opencode-go","ollama"]"#);
        assert_eq!(serde_json::from_str::<ServiceId>(r#""openrouter""#).unwrap(), ServiceId::OpenRouter);
    }

    #[test]
    fn the_ai_apps_have_no_key_and_never_count_as_a_saved_credential() {
        for (name, service) in [("claude-code", ServiceId::ClaudeCode), ("antigravity", ServiceId::Antigravity), ("connected-app", ServiceId::ConnectedApp)] {
            assert_eq!(serde_json::from_str::<ServiceId>(&format!("\"{name}\"")).unwrap(), service);
            assert_eq!(serde_json::to_string(&service).unwrap(), format!("\"{name}\""));
            assert_eq!(service.as_str(), name);
            assert_eq!(service.key_name(), None);
            assert!(ai_set_key(service, "sk-x".into()).is_err(), "a key for {name} has nowhere to go");
            assert!(key_status(&MemoryStore::default(), None).unwrap().iter().all(|s| s.service != service));
        }
    }

    #[test]
    fn test_data_dir_uses_its_own_vault_entries() {
        let store = MemoryStore::default();
        let dir = Path::new("C:/temp/labiia-test");
        write_secret(&store, Some(dir), "key:openai", "test-key").unwrap();
        // The researcher's real entry is not the test one.
        assert_eq!(read_secret(&store, None, "key:openai").unwrap(), None);
        let account = base_account("key:openai", Some(dir));
        let suffix = account.rsplit(':').next().unwrap();
        assert_eq!(suffix.len(), 8);
        assert!(suffix.chars().all(|c| c.is_ascii_hexdigit()));
        assert!(store.accounts().iter().all(|a| a.starts_with("ai:key:openai:")));
        assert_ne!(account, base_account("key:openai", Some(Path::new("C:/temp/other"))));
    }

    /// The Windows vault converts a secret to UTF-16 and refuses more than
    /// 2560 bytes per entry.
    fn fits_the_windows_vault(chunk: &str) -> bool {
        chunk.encode_utf16().count() * 2 <= 2560
    }

    /// A ChatGPT sign-in as it is saved: JSON with long JWT-like tokens.
    fn realistic_token_json() -> String {
        let jwt = |seed: usize, len: usize| -> String {
            let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
            (0..len).map(|i| char::from(alphabet[(i * 7 + seed) % alphabet.len()])).collect()
        };
        format!(
            r#"{{"id_token":"{}.{}.{}","access_token":"{}.{}.{}","refresh_token":"rt_{}","account_id":"acc-1234","expires_at":1893456000}}"#,
            jwt(1, 36),
            jwt(2, 1400),
            jwt(3, 342),
            jwt(4, 36),
            jwt(5, 2200),
            jwt(6, 342),
            jwt(7, 64)
        )
    }

    #[test]
    fn every_chunk_of_a_chatgpt_sign_in_fits_the_windows_vault() {
        let store = MemoryStore::default();
        let secret = realistic_token_json();
        assert!(secret.len() > 4000, "a multi-KB sign-in");
        write_secret_as(&store, None, "chatgpt:tokens", &secret, true).unwrap();
        for chunk in split_chunks(&secret) {
            assert!(fits_the_windows_vault(chunk), "{} UTF-16 units", chunk.encode_utf16().count());
        }
        for account in store.accounts() {
            assert!(fits_the_windows_vault(&store.value(&account).unwrap()), "{account}");
        }
        assert_eq!(read_secret(&store, None, "chatgpt:tokens").unwrap().as_deref(), Some(secret.as_str()));
    }

    #[test]
    fn a_6000_byte_secret_survives_in_chunks_of_at_most_1200_utf16_units() {
        let store = MemoryStore::default();
        let secret: String = (0..6000).map(|i| char::from(b'a' + (i % 26) as u8)).collect();
        write_secret_as(&store, None, "chatgpt:tokens", &secret, true).unwrap();
        for account in store.accounts() {
            assert!(store.value(&account).unwrap().encode_utf16().count() <= 1200, "{account}");
        }
        assert_eq!(store.accounts().len(), 6, "five chunks and the counter");
        assert_eq!(read_secret(&store, None, "chatgpt:tokens").unwrap().as_deref(), Some(secret.as_str()));
    }

    #[test]
    fn a_secret_with_wide_characters_is_never_cut_inside_a_character() {
        let store = MemoryStore::default();
        // "ç" is one UTF-16 unit and two bytes; the emoji is two units.
        let secret = "ç😀".repeat(1500);
        write_secret_as(&store, None, "chatgpt:tokens", &secret, true).unwrap();
        for account in store.accounts() {
            assert!(fits_the_windows_vault(&store.value(&account).unwrap()));
        }
        assert_eq!(read_secret(&store, None, "chatgpt:tokens").unwrap().as_deref(), Some(secret.as_str()));
    }

    #[test]
    fn without_chunking_a_secret_is_one_vault_item() {
        let store = MemoryStore::default();
        let secret = realistic_token_json();
        write_secret_as(&store, None, "chatgpt:tokens", &secret, false).unwrap();
        assert_eq!(store.accounts(), vec!["ai:chatgpt:tokens".to_string()]);
        assert_eq!(read_secret(&store, None, "chatgpt:tokens").unwrap().as_deref(), Some(secret.as_str()));
        assert!(key_status(&store, None).unwrap().contains(&KeyStatus { service: ServiceId::ChatGpt, saved: true }));
        remove_secret(&store, None, "chatgpt:tokens").unwrap();
        assert!(store.accounts().is_empty());
    }

    #[test]
    fn a_chunked_secret_saved_earlier_is_still_read_and_replaced_by_one_item() {
        let store = MemoryStore::default();
        let old = "o".repeat(5000);
        write_secret_as(&store, None, "chatgpt:tokens", &old, true).unwrap();
        // A system that keeps one item still reads the chunked form.
        assert_eq!(read_secret(&store, None, "chatgpt:tokens").unwrap().as_deref(), Some(old.as_str()));
        write_secret_as(&store, None, "chatgpt:tokens", "new", false).unwrap();
        assert_eq!(store.accounts(), vec!["ai:chatgpt:tokens".to_string()], "the old chunks are removed");
        assert_eq!(read_secret(&store, None, "chatgpt:tokens").unwrap().as_deref(), Some("new"));
    }

    #[test]
    fn a_chunked_save_removes_a_single_item_that_would_be_read_first() {
        let store = MemoryStore::default();
        write_secret_as(&store, None, "key:openai", "old", false).unwrap();
        write_secret_as(&store, None, "key:openai", "new", true).unwrap();
        assert!(!store.accounts().contains(&"ai:key:openai".to_string()));
        assert_eq!(read_secret(&store, None, "key:openai").unwrap().as_deref(), Some("new"));
    }

    #[test]
    fn a_shorter_value_removes_the_old_extra_chunks() {
        let store = MemoryStore::default();
        write_secret_as(&store, None, "chatgpt:tokens", &"x".repeat(6000), true).unwrap();
        write_secret_as(&store, None, "chatgpt:tokens", "short", true).unwrap();
        assert_eq!(store.accounts().len(), 2, "one chunk and the counter");
        assert_eq!(read_secret(&store, None, "chatgpt:tokens").unwrap().as_deref(), Some("short"));
    }

    #[test]
    fn an_incomplete_entry_is_an_error_not_a_short_value() {
        let store = MemoryStore::default();
        write_secret_as(&store, None, "chatgpt:tokens", &"x".repeat(4000), true).unwrap();
        store.delete("ai:chatgpt:tokens#1").unwrap();
        assert!(read_secret(&store, None, "chatgpt:tokens").is_err());
    }

    #[test]
    fn an_interrupted_overwrite_reads_as_an_error_never_a_mixed_value() {
        let store = MemoryStore::default();
        write_secret_as(&store, None, "chatgpt:tokens", &"o".repeat(7000), true).unwrap();
        // A new, shorter value reached chunk 0 only; the counter is the old one.
        store.set("ai:chatgpt:tokens#0", &"n".repeat(1200)).unwrap();
        assert!(read_secret(&store, None, "chatgpt:tokens").is_err());
    }

    /// Saves and reads a multi-KB secret in the real Windows vault, under an
    /// account with a test suffix. It touches the system vault, so it runs
    /// only when asked for (`cargo test -- --ignored`).
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn a_chatgpt_sign_in_fits_the_real_windows_vault() {
        let dir = std::env::temp_dir().join("labiia-vault-test");
        let secret = realistic_token_json();
        write_secret(&SystemStore, Some(&dir), "chatgpt:tokens:test", &secret).unwrap();
        let back = read_secret(&SystemStore, Some(&dir), "chatgpt:tokens:test");
        remove_secret(&SystemStore, Some(&dir), "chatgpt:tokens:test").unwrap();
        assert_eq!(back.unwrap().as_deref(), Some(secret.as_str()));
    }

    #[test]
    fn a_failed_cleanup_of_old_chunks_does_not_fail_the_save() {
        struct NoDeleteStore(MemoryStore);
        impl Store for NoDeleteStore {
            fn set(&self, a: &str, v: &str) -> Result<(), String> {
                self.0.set(a, v)
            }
            fn get(&self, a: &str) -> Result<Option<String>, String> {
                self.0.get(a)
            }
            fn delete(&self, _: &str) -> Result<(), String> {
                Err("cannot delete".into())
            }
        }
        let store = NoDeleteStore(MemoryStore::default());
        write_secret_as(&store, None, "key:openai", &"x".repeat(6000), true).unwrap();
        write_secret_as(&store, None, "key:openai", "short", true).unwrap();
        assert_eq!(read_secret(&store, None, "key:openai").unwrap().as_deref(), Some("short"));
    }

    struct BrokenStore;

    impl Store for BrokenStore {
        fn set(&self, _: &str, _: &str) -> Result<(), String> {
            Err("vault locked".into())
        }
        fn get(&self, _: &str) -> Result<Option<String>, String> {
            Err("vault locked".into())
        }
        fn delete(&self, _: &str) -> Result<(), String> {
            Err("vault locked".into())
        }
    }

    #[test]
    fn diagnostics_reports_vault_without_values() {
        let store = MemoryStore::default();
        write_secret(&store, None, "key:openai", "sk-SECRETVALUE").unwrap();
        let line = diagnostics_line(&store, None);
        assert!(line.contains("openai"), "{line}");
        assert!(!line.contains("SECRETVALUE"), "{line}");
        assert!(store.accounts().iter().all(|a| !a.contains("diagnostics-probe")), "the test entry is removed");

        let broken = diagnostics_line(&BrokenStore, None);
        assert!(broken.contains("vault locked"), "{broken}");
    }
}
