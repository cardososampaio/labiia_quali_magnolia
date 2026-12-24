//! labiia_quali among the MCP servers of Google Antigravity. Its app, its
//! editor and its command line share one file, `mcp_config.json` in
//! `.gemini/config` in the person's folder, so one entry connects them all:
//!
//! ```json
//! { "mcpServers": { "labiia_quali": { "command": "C:\\…\\labiia_quali.exe", "args": ["--mcp"] } } }
//! ```
//!
//! The file belongs to the person and may hold other servers and keys: only
//! labiia_quali's entry changes, with the same care as Claude Desktop's
//! settings (`mcp_setup::replace_file`). The tools the person turned off in
//! Antigravity stay off, and other variables of the entry stay as they are.

use super::mcp_setup::{
    ARGS, DATA_DIR_VAR, Registration, connector_data_dir, connector_program, entry_of, read_settings, registration_of, replace_settings, settings_for_change, starts, unregister as unregister_at,
};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

/// The settings file, given the person's `.gemini` folder. That folder is
/// also used by Google's other tools, so it alone does not mean Antigravity
/// is here: one of Antigravity's own folders does.
fn config_in(gemini: &Path) -> Option<PathBuf> {
    let file = gemini.join("config").join("mcp_config.json");
    let ours = ["antigravity", "antigravity-ide", "antigravity-cli"].iter().any(|d| gemini.join(d).is_dir());
    (ours || file.is_file()).then_some(file)
}

fn config_file() -> Option<PathBuf> {
    config_in(&dirs::home_dir()?.join(".gemini"))
}

/// The person can turn a server off in Antigravity, which keeps its entry.
fn turned_off(entry: &Value) -> bool {
    entry["disabled"] == true
}

/// What Antigravity's settings at `path` say about the connector of `program`.
pub fn registration(path: Option<&Path>, program: &str, data_dir: Option<&str>) -> Registration {
    let Some(path) = path else { return Registration::NotInstalled };
    let config = match read_settings(path) {
        Ok(Some((_, v))) => v,
        Ok(None) => return Registration::Missing,
        Err(state) => return state,
    };
    let Some(entry) = entry_of(&config).filter(|e| e.is_object()) else { return Registration::Missing };
    match registration_of(starts(entry, program, data_dir), entry["command"].as_str()) {
        Registration::Current if turned_off(entry) => Registration::TurnedOff,
        state => state,
    }
}

/// Someone who keeps their settings elsewhere has a link here: the file it
/// leads to is the one to change, not the link.
fn linked(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// Points labiia_quali's entry at `program`, turned on, keeping every other
/// entry and setting. `alreadyCurrent` when nothing had to change.
pub fn register(path: &Path, program: &str, data_dir: Option<&str>) -> Result<&'static str, String> {
    // Antigravity makes this folder only when its settings are first opened.
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|_| "writeFailed")?;
    }
    let path = linked(path);
    let (original, mut config) = settings_for_change(&path)?;
    let right = |v: &Value| entry_of(v).is_some_and(|e| starts(e, program, data_dir) && !turned_off(e));
    if right(&config) {
        return Ok("alreadyCurrent");
    }
    if config.get("mcpServers").is_none() {
        config["mcpServers"] = json!({});
    }
    let entry = &mut config["mcpServers"][crate::labiia::MCP_SERVER_NAME];
    if !entry.is_object() {
        *entry = json!({});
    }
    entry["command"] = json!(program);
    entry["args"] = json!(ARGS);
    if let Some(e) = entry.as_object_mut() {
        e.shift_remove("disabled");
        // An address of a server elsewhere would compete with the program.
        e.shift_remove("serverUrl");
        e.shift_remove("url");
        // Only the data folder is labiia_quali's: other variables are the person's.
        let mut env = e.shift_remove("env").and_then(|v| v.as_object().cloned()).unwrap_or_default();
        match data_dir {
            Some(dir) => {
                env.insert(DATA_DIR_VAR.into(), json!(dir));
            }
            None => {
                env.shift_remove(DATA_DIR_VAR);
            }
        }
        if !env.is_empty() {
            e.insert("env".into(), Value::Object(env));
        }
    }
    replace_settings(&path, original.as_deref(), &config, right)?;
    Ok("added")
}

/// Takes labiia_quali's entry out of the settings, and nothing else.
pub fn unregister(path: &Path) -> Result<&'static str, String> {
    unregister_at(&linked(path))
}

/// What this computer's Antigravity settings say.
pub fn current(program: &str, data_dir: Option<&str>) -> Registration {
    registration(config_file().as_deref(), program, data_dir)
}

/// AI Assistance → Antigravity → Connect.
#[tauri::command]
pub async fn mcp_add_to_antigravity() -> Result<String, String> {
    let program = connector_program()?;
    register(&config_file().ok_or("notInstalled")?, &program, connector_data_dir().as_deref()).map(str::to_string)
}

/// AI Assistance → Antigravity → Remove.
#[tauri::command]
pub async fn mcp_remove_from_antigravity() -> Result<String, String> {
    unregister(&config_file().ok_or("notInstalled")?).map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::super::mcp_setup::test_support::{program_in, temp};
    use super::super::mcp_setup::{BACKUP_SUFFIX, with_suffix};
    use super::*;

    fn read(file: &Path) -> Value {
        serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
    }

    #[test]
    fn googles_other_tools_alone_do_not_count_as_antigravity() {
        let (d, _) = temp("x");
        let gemini = d.0.join(".gemini");
        std::fs::create_dir_all(gemini.join("tmp")).unwrap();
        assert_eq!(config_in(&gemini), None);
        assert_eq!(registration(None, "p", None), Registration::NotInstalled);
        std::fs::create_dir_all(gemini.join("antigravity")).unwrap();
        assert_eq!(config_in(&gemini), Some(gemini.join("config").join("mcp_config.json")));
    }

    #[test]
    fn connecting_for_the_first_time_makes_the_folder_and_only_labiia_qualis_entry() {
        let (d, _) = temp("x");
        let me = program_in(&d.0);
        let file = d.0.join("config").join("mcp_config.json");
        assert_eq!(registration(Some(&file), &me, None), Registration::Missing);
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert_eq!(read(&file), json!({ "mcpServers": { "labiia_quali": { "command": me, "args": ["--mcp"] } } }));
        assert_eq!(registration(Some(&file), &me, None), Registration::Current);
        assert_eq!(register(&file, &me, None), Ok("alreadyCurrent"));
    }

    #[test]
    fn other_servers_stay_as_they_were_after_connecting_and_removing() {
        let (d, file) = temp("mcp_config.json");
        let me = program_in(&d.0);
        let before = json!({ "mcpServers": { "outro": { "command": "x.exe", "env": { "CHAVE": "valor-inventado" } } }, "z": 1 });
        std::fs::write(&file, before.to_string()).unwrap();
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert_eq!(read(&file)["mcpServers"]["outro"], before["mcpServers"]["outro"]);
        assert_eq!(std::fs::read_to_string(with_suffix(&file, BACKUP_SUFFIX)).unwrap(), before.to_string());
        assert_eq!(unregister(&file), Ok("removed"));
        assert_eq!(read(&file), before);
        assert_eq!(unregister(&file), Ok("notPresent"));
    }

    #[test]
    fn repairing_turns_the_server_on_and_keeps_the_persons_choices() {
        let (d, file) = temp("mcp_config.json");
        let me = program_in(&d.0);
        let data = d.0.join("dados").to_string_lossy().into_owned();
        let old = json!({ "command": "C:\\sumiu\\labiia_quali.exe", "args": ["--mcp"], "disabledTools": ["propose_coding"], "env": { "OUTRA": "1" } });
        std::fs::write(&file, json!({ "mcpServers": { "labiia_quali": old } }).to_string()).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::ProgramMissing);
        assert_eq!(register(&file, &me, Some(&data)), Ok("added"));
        let mut now = read(&file);
        assert_eq!(now["mcpServers"]["labiia_quali"]["disabledTools"], json!(["propose_coding"]));
        assert_eq!(now["mcpServers"]["labiia_quali"]["env"], json!({ "OUTRA": "1", "LABIIA_DATA_DIR": data }));

        now["mcpServers"]["labiia_quali"]["disabled"] = json!(true);
        std::fs::write(&file, now.to_string()).unwrap();
        assert_eq!(registration(Some(&file), &me, Some(&data)), Registration::TurnedOff);
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert_eq!(registration(Some(&file), &me, None), Registration::Current);
        assert_eq!(read(&file)["mcpServers"]["labiia_quali"]["env"], json!({ "OUTRA": "1" }));
    }

    #[test]
    fn settings_that_are_not_valid_are_left_exactly_as_they_were() {
        let (d, file) = temp("mcp_config.json");
        let me = program_in(&d.0);
        for broken in ["{ \"mcpServers\": ", "{\"mcpServers\": [1]}"] {
            std::fs::write(&file, broken).unwrap();
            assert_eq!(registration(Some(&file), &me, None), Registration::BadSettings);
            assert_eq!(register(&file, &me, None), Err("badSettings".into()));
            assert_eq!(unregister(&file), Err("badSettings".into()));
            assert_eq!(std::fs::read_to_string(&file).unwrap(), broken);
        }
    }
}
