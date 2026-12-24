//! labiia_quali among the MCP servers of ChatGPT for desktop, the Codex CLI
//! and Codex's editor extension. The three read one file, `config.toml` in
//! Codex's folder, so one entry connects them all:
//!
//! ```toml
//! [mcp_servers.labiia_quali]
//! command = 'C:\…\labiia_quali.exe'
//! args = ["--mcp"]
//! tool_timeout_sec = 130
//! ```
//!
//! The file belongs to the person and may hold other servers, keys and
//! comments: only labiia_quali's entry changes, everything else keeps its
//! text and order, and the change is made with the same care as Claude
//! Desktop's settings (`mcp_setup::replace_file`). Which tools ChatGPT asks
//! about before using them is the person's setting there, and stays as it is.

use super::mcp_setup::{ARGS, DATA_DIR_VAR, Registration, connector_data_dir, connector_program, registration_of, replace_file, same_data_dir, same_program};
use std::path::{Path, PathBuf};
use toml_edit::{Array, DocumentMut, InlineTable, Item, Table, TableLike, Value, value};

const SERVERS: &str = "mcp_servers";

/// How long ChatGPT waits for an answer, in seconds. Its own default (60)
/// is shorter than the time labiia_quali gives its window to answer (120),
/// so a slow search would be cut off while still running.
const TOOL_TIMEOUT: i64 = 130;

/// Codex's settings file: in `CODEX_HOME` when it is set, as Codex does,
/// else in `.codex` in the person's folder.
pub fn config_file() -> Option<PathBuf> {
    let home = std::env::var_os("CODEX_HOME").filter(|v| !v.is_empty()).map(PathBuf::from);
    Some(home.or_else(|| dirs::home_dir().map(|h| h.join(".codex")))?.join("config.toml"))
}

fn parse(bytes: &[u8]) -> Result<DocumentMut, Registration> {
    let text = std::str::from_utf8(bytes).map_err(|_| Registration::BadSettings)?;
    let doc: DocumentMut = text.strip_prefix('\u{feff}').unwrap_or(text).parse().map_err(|_| Registration::BadSettings)?;
    // A list or a text where the servers go is not something to write over.
    if doc.get(SERVERS).is_some_and(|s| !s.is_table_like()) {
        return Err(Registration::BadSettings);
    }
    Ok(doc)
}

/// Reads the settings. `Ok(None)` when the file does not exist yet.
fn read_settings(path: &Path) -> Result<Option<(Vec<u8>, DocumentMut)>, Registration> {
    match std::fs::read(path) {
        Ok(bytes) => parse(&bytes).map(|doc| Some((bytes, doc))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(Registration::Unreadable),
    }
}

fn entry_of(doc: &DocumentMut) -> Option<&dyn TableLike> {
    doc.get(SERVERS)?.as_table_like()?.get(crate::labiia::MCP_SERVER_NAME)?.as_table_like()
}

fn text_of<'a>(entry: &'a dyn TableLike, key: &str) -> Option<&'a str> {
    entry.get(key)?.as_str()
}

fn starts(entry: &dyn TableLike, program: &str, data_dir: Option<&str>) -> bool {
    let args_ok = entry
        .get("args")
        .and_then(Item::as_array)
        .is_some_and(|a| a.len() == ARGS.len() && a.iter().zip(ARGS).all(|(x, y)| x.as_str() == Some(y)));
    let entry_dir = entry.get("env").and_then(Item::as_table_like).and_then(|env| text_of(env, DATA_DIR_VAR));
    args_ok && same_data_dir(entry_dir, data_dir) && text_of(entry, "command").is_some_and(|c| same_program(c, program))
}

/// The person can turn a server off in ChatGPT, which keeps its entry.
fn turned_off(entry: &dyn TableLike) -> bool {
    entry.get("enabled").and_then(Item::as_bool) == Some(false)
}

/// What the settings at `path` say about the connector of `program`.
pub fn registration(path: Option<&Path>, program: &str, data_dir: Option<&str>) -> Registration {
    let Some(path) = path.filter(|p| p.parent().is_some_and(Path::is_dir)) else { return Registration::NotInstalled };
    let doc = match read_settings(path) {
        Ok(Some((_, doc))) => doc,
        Ok(None) => return Registration::Missing,
        Err(state) => return state,
    };
    let Some(entry) = entry_of(&doc) else { return Registration::Missing };
    match registration_of(starts(entry, program, data_dir), text_of(entry, "command")) {
        Registration::Current if turned_off(entry) => Registration::TurnedOff,
        state => state,
    }
}

fn settings_for_change(path: &Path) -> Result<(PathBuf, Option<Vec<u8>>, DocumentMut), String> {
    if !path.parent().is_some_and(Path::is_dir) {
        return Err("notInstalled".into());
    }
    // Someone who keeps their settings elsewhere has a link here: the file it
    // leads to is the one to change, not the link.
    let path = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    match read_settings(&path) {
        Ok(Some((bytes, doc))) => Ok((path, Some(bytes), doc)),
        Ok(None) => Ok((path, None, DocumentMut::new())),
        Err(Registration::Unreadable) => Err("unreadableSettings".into()),
        Err(_) => Err("badSettings".into()),
    }
}

/// Points labiia_quali's entry at `program`, turned on, keeping every other
/// entry, setting and comment. `alreadyCurrent` when nothing had to change.
pub fn register(path: &Path, program: &str, data_dir: Option<&str>) -> Result<&'static str, String> {
    let (path, original, mut doc) = settings_for_change(path)?;
    if entry_of(&doc).is_some_and(|e| starts(e, program, data_dir) && !turned_off(e)) {
        return Ok("alreadyCurrent");
    }
    if doc.get(SERVERS).is_none() {
        // Only the entry's own heading is written, not an empty [mcp_servers].
        let mut servers = Table::new();
        servers.set_implicit(true);
        doc.insert(SERVERS, Item::Table(servers));
    }
    let servers = doc.get_mut(SERVERS).and_then(Item::as_table_like_mut).ok_or("badSettings")?;
    let name = crate::labiia::MCP_SERVER_NAME;
    if !servers.get(name).is_some_and(Item::is_table_like) {
        servers.insert(name, Item::Table(Table::new()));
    }
    // Written as `mcp_servers = { … }`, the list takes its entries inline.
    let entry = servers.get_mut(name).and_then(Item::as_table_like_mut).ok_or("badSettings")?;
    entry.insert("command", value(program));
    entry.insert("args", value(ARGS.iter().copied().collect::<Array>()));
    // Only the data folder is labiia_quali's: other variables are the person's.
    if let Some(dir) = data_dir {
        if !entry.get("env").is_some_and(Item::is_table_like) {
            entry.insert("env", value(InlineTable::new()));
        }
        entry.get_mut("env").and_then(Item::as_table_like_mut).ok_or("badSettings")?.insert(DATA_DIR_VAR, value(dir));
    } else if let Some(env) = entry.get_mut("env").and_then(Item::as_table_like_mut) {
        env.remove(DATA_DIR_VAR);
        if env.is_empty() {
            entry.remove("env");
        }
    }
    entry.remove("enabled");
    if !entry.contains_key("tool_timeout_sec") {
        entry.insert("tool_timeout_sec", Item::Value(Value::from(TOOL_TIMEOUT)));
    }
    replace_file(&path, original.as_deref(), &doc.to_string(), |bytes| {
        parse(bytes).is_ok_and(|d| entry_of(&d).is_some_and(|e| starts(e, program, data_dir) && !turned_off(e)))
    })?;
    Ok("added")
}

/// Takes labiia_quali's entry out of the settings, and nothing else.
pub fn unregister(path: &Path) -> Result<&'static str, String> {
    let (path, original, mut doc) = settings_for_change(path)?;
    let servers = doc.get_mut(SERVERS).and_then(Item::as_table_like_mut);
    if servers.and_then(|s| s.remove(crate::labiia::MCP_SERVER_NAME)).is_none() {
        return Ok("notPresent");
    }
    replace_file(&path, original.as_deref(), &doc.to_string(), |bytes| parse(bytes).is_ok_and(|d| entry_of(&d).is_none()))?;
    Ok("removed")
}

/// AI Assistance → ChatGPT and Codex → Connect.
#[tauri::command]
pub async fn mcp_add_to_codex() -> Result<String, String> {
    let program = connector_program()?;
    register(&config_file().ok_or("notInstalled")?, &program, connector_data_dir().as_deref()).map(str::to_string)
}

/// AI Assistance → ChatGPT and Codex → Remove.
#[tauri::command]
pub async fn mcp_remove_from_codex() -> Result<String, String> {
    unregister(&config_file().ok_or("notInstalled")?).map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::super::mcp_setup::test_support::{program_in, temp};
    use super::super::mcp_setup::{BACKUP_SUFFIX, with_suffix};
    use super::*;

    const PERSONS_OWN: &str = r#"# minhas configurações
model = "gpt-5"   # não mexer

[mcp_servers.outro]
command = "npx"
args = ["-y", "pacote"]
# comentário dentro do servidor
[mcp_servers.outro.env]
TOKEN_DE_TERCEIRO = "valor-inventado"

[projects.'C:\Users\pessoa\tese']
trust_level = "trusted"
"#;

    #[test]
    fn connecting_adds_only_labiia_quali_and_keeps_every_other_line() {
        let (d, file) = temp("config.toml");
        let me = program_in(&d.0);
        std::fs::write(&file, PERSONS_OWN).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::Missing);
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert_eq!(registration(Some(&file), &me, None), Registration::Current);

        let after = std::fs::read_to_string(&file).unwrap();
        let mut left = after.as_str();
        for line in PERSONS_OWN.lines() {
            let at = left.find(line).unwrap_or_else(|| panic!("lost or moved: {line}\n{after}"));
            left = &left[at + line.len()..];
        }
        let doc: DocumentMut = after.parse().unwrap();
        let entry = &doc["mcp_servers"]["labiia_quali"];
        assert_eq!(entry["command"].as_str(), Some(me.as_str()));
        assert_eq!(entry["args"].as_array().unwrap().iter().filter_map(Value::as_str).collect::<Vec<_>>(), ["--mcp"]);
        assert_eq!(entry["tool_timeout_sec"].as_integer(), Some(130));
        assert_eq!(std::fs::read_to_string(with_suffix(&file, BACKUP_SUFFIX)).unwrap(), PERSONS_OWN);
        assert!(!with_suffix(&file, "labiia_quali-tmp").exists());

        assert_eq!(register(&file, &me, None), Ok("alreadyCurrent"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), after);

        assert_eq!(unregister(&file), Ok("removed"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), PERSONS_OWN);
        assert_eq!(unregister(&file), Ok("notPresent"));
    }

    #[test]
    fn a_computer_without_codex_or_with_no_settings_yet() {
        let (d, file) = temp("config.toml");
        let me = program_in(&d.0);
        let nowhere = d.0.join("nada").join("config.toml");
        assert_eq!(registration(None, &me, None), Registration::NotInstalled);
        assert_eq!(registration(Some(&nowhere), &me, None), Registration::NotInstalled);
        assert_eq!(register(&nowhere, &me, None), Err("notInstalled".into()));
        assert!(!nowhere.parent().unwrap().exists());

        assert_eq!(registration(Some(&file), &me, None), Registration::Missing);
        assert_eq!(register(&file, &me, None), Ok("added"));
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.trim_start().starts_with("[mcp_servers.labiia_quali]"), "{text}");
    }

    #[test]
    fn settings_that_are_not_valid_are_left_exactly_as_they_were() {
        let (d, file) = temp("config.toml");
        let me = program_in(&d.0);
        for broken in ["model = ", "[mcp_servers", "mcp_servers = [\"lista\"]\n", "a = 1\na = 2\n"] {
            std::fs::write(&file, broken).unwrap();
            assert_eq!(registration(Some(&file), &me, None), Registration::BadSettings, "{broken}");
            assert_eq!(register(&file, &me, None), Err("badSettings".into()), "{broken}");
            assert_eq!(unregister(&file), Err("badSettings".into()), "{broken}");
            assert_eq!(std::fs::read_to_string(&file).unwrap(), broken);
        }
        assert!(!with_suffix(&file, BACKUP_SUFFIX).exists());
    }

    #[test]
    fn an_entry_of_another_copy_is_repaired_and_keeps_the_persons_choices() {
        let (d, file) = temp("config.toml");
        let me = program_in(&d.0);
        let entry = |command: &str, more: &str| format!("[mcp_servers.labiia_quali]\ncommand = '{command}'\nargs = [\"--mcp\"]\n{more}");
        std::fs::write(&file, entry(r"C:\sumiu\labiia_quali.exe", "tool_timeout_sec = 300\ndefault_tools_approval_mode = \"prompt\"\n")).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::ProgramMissing);
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert_eq!(registration(Some(&file), &me, None), Registration::Current);
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("tool_timeout_sec = 300") && text.contains("default_tools_approval_mode = \"prompt\""), "{text}");

        let other = d.0.join("outra.exe");
        std::fs::write(&other, b"").unwrap();
        std::fs::write(&file, entry(&other.to_string_lossy(), "")).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::OtherProgram);
    }

    #[test]
    fn a_server_turned_off_in_chatgpt_says_so_and_connecting_turns_it_on() {
        let (d, file) = temp("config.toml");
        let me = program_in(&d.0);
        register(&file, &me, None).unwrap();
        let off = std::fs::read_to_string(&file).unwrap() + "enabled = false\n";
        std::fs::write(&file, off).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::TurnedOff);
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert_eq!(registration(Some(&file), &me, None), Registration::Current);
    }

    #[test]
    fn servers_written_on_one_line_are_understood() {
        let (d, file) = temp("config.toml");
        let me = program_in(&d.0);
        std::fs::write(&file, "mcp_servers = { outro = { command = \"npx\" } }\nmodel = \"m\"\n").unwrap();
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert_eq!(registration(Some(&file), &me, None), Registration::Current);
        let doc: DocumentMut = std::fs::read_to_string(&file).unwrap().parse().unwrap();
        assert_eq!(doc["mcp_servers"]["outro"]["command"].as_str(), Some("npx"));
        assert_eq!(doc["model"].as_str(), Some("m"));
    }

    #[test]
    fn a_copy_with_its_own_data_folder_says_where_it_is_and_keeps_other_variables() {
        let (d, file) = temp("config.toml");
        let me = program_in(&d.0);
        let data = d.0.join("dados de teste").to_string_lossy().into_owned();
        assert_eq!(register(&file, &me, Some(&data)), Ok("added"));
        assert_eq!(registration(Some(&file), &me, Some(&data)), Registration::Current);
        assert_eq!(registration(Some(&file), &me, None), Registration::OtherProgram);
        assert_eq!(register(&file, &me, None), Ok("added"));
        assert!(!std::fs::read_to_string(&file).unwrap().contains("env"));

        std::fs::write(&file, "[mcp_servers.labiia_quali]\ncommand = 'x'\n[mcp_servers.labiia_quali.env]\nOUTRA = \"1\"\n").unwrap();
        assert_eq!(register(&file, &me, Some(&data)), Ok("added"));
        assert_eq!(registration(Some(&file), &me, Some(&data)), Registration::Current);
        assert_eq!(register(&file, &me, None), Ok("added"));
        let doc: DocumentMut = std::fs::read_to_string(&file).unwrap().parse().unwrap();
        let env = doc["mcp_servers"]["labiia_quali"]["env"].as_table_like().unwrap();
        assert_eq!(env.iter().map(|(k, _)| k).collect::<Vec<_>>(), ["OUTRA"]);
    }
}
