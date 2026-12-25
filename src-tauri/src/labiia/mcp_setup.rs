//! labiia_quali's side of the AI-app connector (`mcp.rs`):
//!
//! - whether Claude Desktop's settings start *this* program's connector, so
//!   the AI Assistance tab can tell an entry that works from one left by another copy
//!   of the program (a development build, a moved or removed installation);
//! - adding or removing that entry without losing anything else in the
//!   file: an unreadable file is left as it is, a copy is kept before any
//!   change, the new file replaces the old in one step and is read back,
//!   and an entry that is already right is not rewritten;
//! - the state of the local connection as the researcher sees it, step by
//!   step, without the address's token or any project content.

use serde::Serialize;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The arguments that start the connector.
pub(super) const ARGS: [&str; 1] = ["--mcp"];

/// Where a copy started with its own data folder keeps its address: the
/// connector, started by the AI app, only finds it if the entry says so.
pub(super) const DATA_DIR_VAR: &str = "LABIIA_DATA_DIR";

/// The copy of an AI app's settings kept before labiia_quali changes them,
/// beside the file.
pub(super) const BACKUP_SUFFIX: &str = "before-labiia_quali";

/// What an AI app's settings say about labiia_quali.
#[derive(Serialize, Debug, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum Registration {
    /// The app's settings folder is not on this computer.
    NotInstalled,
    /// The settings could not be read (permission, antivirus).
    Unreadable,
    /// The settings are not valid; labiia_quali does not touch them.
    BadSettings,
    /// No labiia_quali entry.
    Missing,
    /// The entry starts this program's connector.
    Current,
    /// The entry starts another copy of labiia_quali that exists.
    OtherProgram,
    /// The entry starts a program that is no longer there, so the app
    /// cannot start the connector.
    ProgramMissing,
    /// The entry is right, but the person turned it off in the app.
    TurnedOff,
}

/// The state of an entry that is there: `starts` says whether it starts
/// this program's connector, `command` is the program it names.
pub(super) fn registration_of(starts: bool, command: Option<&str>) -> Registration {
    match command {
        _ if starts => Registration::Current,
        Some(c) if Path::new(c).is_file() || super::package::is_alias(Path::new(c)) => Registration::OtherProgram,
        _ => Registration::ProgramMissing,
    }
}

/// Whether two program paths name the same file. Windows paths ignore case.
pub(super) fn same_program(a: &str, b: &str) -> bool {
    let norm = |s: &str| s.replace('/', "\\");
    if cfg!(windows) { norm(a).eq_ignore_ascii_case(&norm(b)) } else { a == b }
}

/// Whether an entry reaches the data folder in use: none for the usual one.
/// An entry with another folder would look for the program in the wrong place.
pub(super) fn same_data_dir(entry: Option<&str>, in_use: Option<&str>) -> bool {
    match (entry, in_use) {
        (Some(a), Some(b)) => same_program(a, b),
        (a, b) => a.is_none() && b.is_none(),
    }
}

pub(super) fn entry_of(config: &Value) -> Option<&Value> {
    config.get("mcpServers")?.get(crate::labiia::MCP_SERVER_NAME)
}

pub(super) fn starts(entry: &Value, program: &str, data_dir: Option<&str>) -> bool {
    let args_ok = entry["args"].as_array().is_some_and(|a| a.len() == ARGS.len() && a.iter().zip(ARGS).all(|(x, y)| x == y));
    args_ok && same_data_dir(entry["env"][DATA_DIR_VAR].as_str(), data_dir) && entry["command"].as_str().is_some_and(|c| same_program(c, program))
}

/// Reads the settings. `Ok(None)` when the file does not exist yet.
pub(super) fn read_settings(path: &Path) -> Result<Option<(Vec<u8>, Value)>, Registration> {
    match std::fs::read(path) {
        Ok(bytes) => parse(&bytes).map(|v| Some((bytes, v))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(Registration::Unreadable),
    }
}

fn parse(bytes: &[u8]) -> Result<Value, Registration> {
    let text = String::from_utf8_lossy(bytes);
    let value = if text.trim().is_empty() { json!({}) } else { serde_json::from_str(&text).map_err(|_| Registration::BadSettings)? };
    let servers_ok = value.get("mcpServers").is_none_or(Value::is_object);
    if !value.is_object() || !servers_ok {
        return Err(Registration::BadSettings);
    }
    Ok(value)
}

/// What the settings at `path` (Claude Desktop's, if it has a folder) say
/// about the connector of `program`.
pub fn registration(path: Option<&Path>, program: &str, data_dir: Option<&str>) -> Registration {
    let Some(path) = path.filter(|p| p.parent().is_some_and(Path::is_dir)) else { return Registration::NotInstalled };
    let config = match read_settings(path) {
        Ok(Some((_, v))) => v,
        Ok(None) => return Registration::Missing,
        Err(state) => return state,
    };
    let Some(entry) = entry_of(&config).filter(|e| e.is_object()) else { return Registration::Missing };
    registration_of(starts(entry, program, data_dir), entry["command"].as_str())
}

pub(super) fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".");
    name.push(suffix);
    path.with_file_name(name)
}

pub(super) fn replace_settings(path: &Path, original: Option<&[u8]>, config: &Value, holds: impl Fn(&Value) -> bool) -> Result<(), String> {
    let text = serde_json::to_string_pretty(config).map_err(|_| "writeFailed".to_string())?;
    replace_file(path, original, &text, |bytes| parse(bytes).is_ok_and(|v| holds(&v)))
}

/// Writes `text` over an AI app's settings at `path` in one step, after
/// keeping a copy of `original`, and only if nobody changed the file since
/// it was read. Read back afterwards; if it does not hold what was meant,
/// the original is put back.
///
/// In the Microsoft Store's version, a file made or replaced in AppData is
/// one only this program sees, and the AI app would go on without it. There
/// the text is written into the app's own file, which has to exist.
pub(super) fn replace_file(path: &Path, original: Option<&[u8]>, text: &str, holds: impl Fn(&[u8]) -> bool) -> Result<(), String> {
    let in_place = super::package::hides(path);
    if in_place && !super::package::shared(path) {
        return Err("settingsMissing".into());
    }
    // These settings can hold other services' keys: a copy is as closed to
    // other people on the computer as the file itself.
    let same_access = |copy: &Path| {
        #[cfg(unix)]
        if let Ok(m) = std::fs::metadata(path) {
            let _ = std::fs::set_permissions(copy, m.permissions());
        }
        #[cfg(not(unix))]
        let _ = copy;
    };
    if let Some(bytes) = original {
        // Reconnecting or removing the connector must preserve the first settings.
        use std::io::{ErrorKind, Write};
        let backup = with_suffix(path, BACKUP_SUFFIX);
        match std::fs::File::create_new(&backup) {
            Ok(mut file) => {
                same_access(&backup);
                if file.write_all(bytes).and_then(|_| file.sync_all()).is_err() {
                    drop(file);
                    let _ = std::fs::remove_file(backup);
                    return Err("backupFailed".into());
                }
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists && backup.is_file() => {}
            Err(_) => return Err("backupFailed".into()),
        }
    }
    let tmp = with_suffix(path, "labiia_quali-tmp");
    let write = || -> std::io::Result<()> {
        use std::io::Write;
        let mut f = std::fs::File::create(&tmp)?;
        same_access(&tmp);
        f.write_all(text.as_bytes())?;
        f.sync_all()
    };
    if write().is_err() {
        let _ = std::fs::remove_file(&tmp);
        return Err("writeFailed".into());
    }
    // The app may have saved its own settings meanwhile: theirs win.
    let now = std::fs::read(path).ok();
    if now.as_deref() != original {
        let _ = std::fs::remove_file(&tmp);
        return Err("changedMeanwhile".into());
    }
    let replaced = if in_place { std::fs::write(path, text) } else { std::fs::rename(&tmp, path) };
    if in_place || replaced.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    if replaced.is_err() {
        // Written in place, it may have stopped halfway.
        if let Some(bytes) = original.filter(|_| in_place) {
            let _ = std::fs::write(path, bytes);
        }
        return Err("writeFailed".into());
    }
    match std::fs::read(path) {
        Ok(bytes) if holds(&bytes) => Ok(()),
        _ => {
            match original {
                Some(bytes) => {
                    let _ = std::fs::write(path, bytes);
                }
                None => {
                    let _ = std::fs::remove_file(path);
                }
            }
            Err("verifyFailed".into())
        }
    }
}

pub(super) fn settings_for_change(path: &Path) -> Result<(Option<Vec<u8>>, Value), String> {
    if !path.parent().is_some_and(Path::is_dir) {
        return Err("notInstalled".into());
    }
    match read_settings(path) {
        Ok(Some((bytes, v))) => Ok((Some(bytes), v)),
        Ok(None) => Ok((None, json!({}))),
        Err(Registration::Unreadable) => Err("unreadableSettings".into()),
        Err(_) => Err("badSettings".into()),
    }
}

/// labiia_quali's entry in an AI app's settings.
pub fn entry(program: &str, data_dir: Option<&str>) -> Value {
    let mut entry = json!({ "command": program, "args": ARGS });
    if let Some(dir) = data_dir {
        entry["env"] = json!({ (DATA_DIR_VAR): dir });
    }
    entry
}

/// Points labiia_quali's entry in the settings at `program`, keeping every
/// other entry and setting. `alreadyCurrent` when nothing had to change.
pub fn register(path: &Path, program: &str, data_dir: Option<&str>) -> Result<&'static str, String> {
    let (original, mut config) = settings_for_change(path)?;
    if entry_of(&config).is_some_and(|e| starts(e, program, data_dir)) {
        return Ok("alreadyCurrent");
    }
    if config.get("mcpServers").is_none() {
        config["mcpServers"] = json!({});
    }
    config["mcpServers"][crate::labiia::MCP_SERVER_NAME] = entry(program, data_dir);
    replace_settings(path, original.as_deref(), &config, |v| entry_of(v).is_some_and(|e| starts(e, program, data_dir)))?;
    Ok("added")
}

/// Takes labiia_quali's entry out of the settings, and nothing else.
pub fn unregister(path: &Path) -> Result<&'static str, String> {
    let (original, mut config) = settings_for_change(path)?;
    let removed = config.get_mut("mcpServers").and_then(Value::as_object_mut).and_then(|s| s.shift_remove(crate::labiia::MCP_SERVER_NAME));
    if removed.is_none() {
        return Ok("notPresent");
    }
    replace_settings(path, original.as_deref(), &config, |v| entry_of(v).is_none())?;
    Ok("removed")
}

// ─── The local connection, step by step ──────────────────────────────

#[derive(Default)]
struct Seen {
    /// Why the listener could not start, if it could not.
    listen_error: Option<&'static str>,
    /// When an AI app last reached the window.
    last_app_call: Option<String>,
}

fn seen() -> &'static Mutex<Seen> {
    static S: std::sync::OnceLock<Mutex<Seen>> = std::sync::OnceLock::new();
    S.get_or_init(Default::default)
}

/// The listener started (`Ok`) or could not (`Err` with its reason).
pub fn note_listen(outcome: Result<(), &'static str>) {
    seen().lock().unwrap().listen_error = outcome.err();
}

/// An AI app's call reached the window.
pub fn note_app_call() {
    seen().lock().unwrap().last_app_call = Some(chrono::Local::now().to_rfc3339());
}

/// Whether something answers on `port` as labiia_quali's listener does:
/// a call without the token is refused with a line of JSON.
fn answers(port: u16) -> bool {
    use std::io::{BufRead, Write};
    let Ok(mut sock) = std::net::TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), std::time::Duration::from_secs(2)) else {
        return false;
    };
    let _ = sock.set_read_timeout(Some(std::time::Duration::from_secs(3)));
    if writeln!(sock, "{}", json!({ "token": "" })).is_err() {
        return false;
    }
    let mut line = String::new();
    std::io::BufReader::new(std::io::Read::take(sock, 4096)).read_line(&mut line).is_ok()
        && serde_json::from_str::<Value>(&line).is_ok_and(|v| v["isError"] == true)
}

/// The port in an `mcp.json`, if it holds one.
fn endpoint_port(dir: &Path) -> Option<u16> {
    let text = std::fs::read_to_string(dir.join("mcp.json")).ok()?;
    let v: Value = serde_json::from_str(&text).ok()?;
    u16::try_from(v["port"].as_u64()?).ok()
}

/// Each step of the connection the program can check by itself. The last
/// one, an AI app reaching the program, is only known after a real call.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub enabled: bool,
    pub listening: bool,
    pub listen_error: Option<&'static str>,
    /// The connector reads the address from the folder the program wrote it to.
    pub same_folder: bool,
    pub endpoint_found: bool,
    pub reachable: bool,
    /// Claude Desktop's settings.
    pub claude: Registration,
    /// The settings ChatGPT for desktop and Codex share.
    pub codex: Registration,
    /// Google Antigravity's settings.
    pub antigravity: Registration,
    /// Claude Code's settings (the command line, not Claude Desktop).
    pub claude_code: Registration,
    pub dev_build: bool,
    pub last_app_call: Option<String>,
}

pub fn status(listening: bool, app_dir: &Path, connector_dir: Option<&Path>, claude: Registration, codex: Registration, antigravity: Registration, claude_code: Registration) -> McpStatus {
    let enabled = crate::storage::load_preferences().get("aiAppsEnabled") == Some(&Value::Bool(true));
    let same_folder = connector_dir.is_some_and(|d| d == app_dir);
    let port = connector_dir.and_then(endpoint_port);
    let s = seen().lock().unwrap();
    McpStatus {
        enabled,
        listening,
        listen_error: if listening { None } else { s.listen_error },
        same_folder,
        endpoint_found: port.is_some(),
        reachable: port.is_some_and(answers),
        claude,
        codex,
        antigravity,
        claude_code,
        dev_build: cfg!(debug_assertions),
        last_app_call: s.last_app_call.clone(),
    }
}

/// The path of `path` as every program on the computer sees it. A
/// development copy started by another app may be in a folder Windows
/// redirects for that app alone, which an AI app would not find.
pub(super) fn real_path(path: &Path) -> String {
    let real = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let text = real.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(plain) if !plain.starts_with("UNC") => plain.to_string(),
        _ => text.into_owned(),
    }
}

/// This program, to put in an AI app's settings.
pub(super) fn connector_program() -> Result<String, String> {
    let program = crate::mcp::connector_command()?;
    Ok(if cfg!(debug_assertions) { real_path(Path::new(&program)) } else { program })
}

/// The data folder to put beside it, when this copy has its own.
pub(super) fn connector_data_dir() -> Option<String> {
    crate::labiia::data_dir_override().map(|d| real_path(&d))
}

/// labiia_quali's entry, for the person to copy into another app's settings.
pub fn connector_entry() -> Result<Value, String> {
    Ok(entry(&connector_program()?, connector_data_dir().as_deref()))
}

/// AI Assistance → Claude Desktop → Connect.
pub fn add_to_claude_desktop() -> Result<&'static str, String> {
    let program = connector_program()?;
    register(&crate::mcp::claude_desktop_config().ok_or("notInstalled")?, &program, connector_data_dir().as_deref())
}

/// AI Assistance → Claude Desktop → Remove: takes out only labiia_quali's entry.
#[tauri::command]
pub async fn mcp_remove_from_claude_desktop() -> Result<String, String> {
    let path = crate::mcp::claude_desktop_config().ok_or("notInstalled")?;
    unregister(&path).map(str::to_string)
}

/// The AI Assistance tab: each step of the connection the program can check
/// by itself.
#[tauri::command]
pub async fn mcp_status() -> Result<McpStatus, String> {
    let claude = crate::mcp::claude_desktop_config();
    let program = connector_program().unwrap_or_default();
    let data_dir = connector_data_dir();
    let connector_dir = crate::mcp::data_dir();
    Ok(status(
        crate::mcp::is_listening(),
        crate::storage::user_data_dir(),
        connector_dir.as_deref(),
        registration(claude.as_deref(), &program, data_dir.as_deref()),
        super::mcp_codex::registration(super::mcp_codex::config_file().as_deref(), &program, data_dir.as_deref()),
        super::mcp_antigravity::current(&program, data_dir.as_deref()),
        super::mcp_claude_code::current(&program, data_dir.as_deref()),
    ))
}

// ─── In the connector, started by the AI app ─────────────────────────

/// Protocol versions this connector speaks, newest first. It only offers
/// tools and prompts, which these versions describe the same way.
const PROTOCOL_VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// The version to answer `initialize` with: the one asked, if spoken here,
/// otherwise the newest, as the protocol's lifecycle says, so the app can
/// tell it does not speak this one instead of being told it does.
pub fn protocol_version(asked: Option<&str>) -> &'static str {
    asked.and_then(|a| PROTOCOL_VERSIONS.iter().find(|v| **v == a).copied()).unwrap_or(PROTOCOL_VERSIONS[0])
}

/// A line in the AI app's log of this connector (its standard error, which
/// Claude Desktop keeps as `mcp-server-labiia_quali.log`). Only the step,
/// its kind and how long it took: never a path, a project, a document or the
/// address's token.
pub fn connector_log(line: &str) {
    use std::io::Write;
    let _ = writeln!(std::io::stderr(), "labiia_quali {} connector: {line}", env!("CARGO_PKG_VERSION"));
}

/// The kind of answer a tool call got, for the log.
fn answer_kind(answer: &Value) -> &'static str {
    if answer["isError"] != true {
        return "ok";
    }
    let text = answer["content"].as_str().unwrap_or("");
    [
        ("labiia_quali isn't open", "program closed or AI apps not allowed"),
        ("labiia_quali isn't running", "out-of-date address"),
        ("labiia_quali refused", "address token refused"),
        ("No project is open", "no project open"),
        ("The user hasn't yet let", "waiting for the user to allow the project"),
        ("labiia_quali didn't answer in time", "window did not answer in time"),
        ("labiia_quali didn't answer", "no answer"),
        ("labiia_quali has no project window", "no project window"),
    ]
    .iter()
    .find(|(start, _)| text.starts_with(start))
    .map_or("tool error", |(_, kind)| kind)
}

/// Logs one tool call: its name if it is one of the tools, the kind of
/// answer and the time taken.
pub fn log_call(name: &str, answer: &Value, took: std::time::Duration) {
    let known: Vec<Value> = serde_json::from_str(include_str!("../../../src/renderer/utils/ai/tool-specs.json")).unwrap_or_default();
    let name = if known.iter().any(|t| t["name"] == name) { name } else { "(unknown tool)" };
    connector_log(&format!("tools/call {name}: {} in {} ms", answer_kind(answer), took.as_millis()));
}

/// The address in `mcp.json` led nowhere: the program is closed but did
/// not tidy up when it quit, or it stopped listening.
pub fn stale_address() -> Value {
    json!({
        "content": "labiia_quali isn't running: the address it left is out of date (it may have closed without tidying up). Ask the user to open labiia_quali and their project; if it is already open, to turn AI apps off and on again in its AI Assistance tab (Assistência de IA in Portuguese, Asistencia de IA in Spanish), then try again.",
        "isError": true
    })
}

/// The listener refuses a call whose token is not the one it wrote: the
/// address read was left by an earlier start of the program.
pub fn explain_refusal(answer: Value) -> Value {
    if answer["content"] == "Refused." && answer["isError"] == true {
        return json!({
            "content": "labiia_quali refused this call: the address the connector read is out of date. Ask the user to close and reopen labiia_quali, then try again.",
            "isError": true
        });
    }
    answer
}

/// A folder for an app's settings, and a program in a folder with a space
/// and an accent in its name.
#[cfg(test)]
pub(super) mod test_support {
    use std::path::{Path, PathBuf};

    pub struct Dir(pub PathBuf);
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    pub fn temp(file: &str) -> (Dir, PathBuf) {
        let dir = std::env::temp_dir().join(format!("labiia-mcp-setup-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join(file);
        (Dir(dir), file)
    }
    pub fn program_in(dir: &Path) -> String {
        let exe = dir.join("Programas com acento é espaço").join("labiia_quali.exe");
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::write(&exe, b"").unwrap();
        exe.to_string_lossy().into_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::program_in;
    use super::*;

    #[test]
    fn the_protocol_version_is_one_this_connector_speaks() {
        assert_eq!(protocol_version(Some("2025-06-18")), "2025-06-18");
        assert_eq!(protocol_version(Some("2024-11-05")), "2024-11-05");
        assert_eq!(protocol_version(Some("2099-01-01")), "2025-11-25");
        assert_eq!(protocol_version(None), "2025-11-25");
    }

    #[test]
    fn each_failure_has_its_own_kind_in_the_log() {
        assert_eq!(answer_kind(&json!({ "content": "D1 | x", "isError": false })), "ok");
        assert_eq!(answer_kind(&stale_address()), "out-of-date address");
        assert_eq!(answer_kind(&explain_refusal(json!({ "content": "Refused.", "isError": true }))), "address token refused");
        assert_eq!(answer_kind(&json!({ "content": "labiia_quali didn't answer in time.", "isError": true })), "window did not answer in time");
        assert_eq!(answer_kind(&json!({ "content": "Unknown tool", "isError": true })), "tool error");
        // A tool's own answer that happens to read "Refused." is not touched.
        assert_eq!(explain_refusal(json!({ "content": "Refused.", "isError": false }))["content"], "Refused.");
    }

    fn temp() -> (test_support::Dir, PathBuf) {
        test_support::temp("claude_desktop_config.json")
    }

    #[test]
    fn an_entry_for_a_program_that_is_gone_is_told_apart_from_one_that_works() {
        let (d, file) = temp();
        let me = program_in(&d.0);
        assert_eq!(registration(None, &me, None), Registration::NotInstalled);
        assert_eq!(registration(Some(&d.0.join("nada").join("x.json")), &me, None), Registration::NotInstalled);
        assert_eq!(registration(Some(&file), &me, None), Registration::Missing);

        let gone = d.0.join("target-live").join("debug").join("magnolia.exe");
        std::fs::write(&file, json!({ "mcpServers": { "labiia_quali": { "command": gone, "args": ["--mcp"] } } }).to_string()).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::ProgramMissing);

        let other = d.0.join("outra.exe");
        std::fs::write(&other, b"").unwrap();
        std::fs::write(&file, json!({ "mcpServers": { "labiia_quali": { "command": other, "args": ["--mcp"] } } }).to_string()).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::OtherProgram);

        // Magnolia's own entry is not labiia_quali's.
        std::fs::write(&file, json!({ "mcpServers": { "magnolia": { "command": me, "args": ["--mcp"] } } }).to_string()).unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::Missing);

        std::fs::write(&file, "{ not json").unwrap();
        assert_eq!(registration(Some(&file), &me, None), Registration::BadSettings);
    }

    #[test]
    fn reconnecting_and_removing_preserve_the_first_copy_for_recovery() {
        let (d, file) = temp();
        let before = br#"{"other":true}"#;
        std::fs::write(&file, before).unwrap();
        register(&file, &program_in(&d.0), None).unwrap();
        register(&file, "another-install", None).unwrap();
        unregister(&file).unwrap();
        assert_eq!(std::fs::read(with_suffix(&file, BACKUP_SUFFIX)).unwrap(), before);
    }

    #[test]
    fn adding_keeps_every_other_setting_in_its_order_and_a_copy_of_the_file() {
        let (d, file) = temp();
        let me = program_in(&d.0);
        let before = r#"{
  "zeta": 1,
  "mcpServers": {
    "outro": { "command": "x.exe", "args": [], "env": { "TOKEN_DE_TERCEIRO": "valor-inventado" } },
    "magnolia": { "command": "m.exe", "args": ["--mcp"] },
    "labiia_quali": { "command": "C:\\sumiu\\magnolia.exe", "args": ["--mcp"] }
  },
  "alfa": { "b": 2, "a": 1 }
}"#;
        std::fs::write(&file, before).unwrap();
        assert_eq!(register(&file, &me, None), Ok("added"));
        let after: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        let old: Value = serde_json::from_str(before).unwrap();
        assert_eq!(after.as_object().unwrap().keys().collect::<Vec<_>>(), vec!["zeta", "mcpServers", "alfa"]);
        assert_eq!(after["alfa"], old["alfa"]);
        assert_eq!(after["mcpServers"]["outro"], old["mcpServers"]["outro"]);
        assert_eq!(after["mcpServers"]["magnolia"], old["mcpServers"]["magnolia"]);
        assert_eq!(after["mcpServers"]["labiia_quali"], json!({ "command": me, "args": ["--mcp"] }));
        assert_eq!(std::fs::read_to_string(with_suffix(&file, BACKUP_SUFFIX)).unwrap(), before);
        assert_eq!(registration(Some(&file), &me, None), Registration::Current);
        assert!(!with_suffix(&file, "labiia_quali-tmp").exists());
    }

    #[test]
    fn an_entry_that_is_already_right_is_not_rewritten() {
        let (d, file) = temp();
        let me = program_in(&d.0);
        let text = format!("{{\"mcpServers\":{{\"labiia_quali\":{{\"command\":{},\"args\":[\"--mcp\"]}}}}}}", json!(me));
        std::fs::write(&file, &text).unwrap();
        assert_eq!(register(&file, &me, None), Ok("alreadyCurrent"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), text);
        assert!(!with_suffix(&file, BACKUP_SUFFIX).exists());
    }

    #[test]
    fn settings_that_cannot_be_read_as_json_are_left_exactly_as_they_were() {
        let (d, file) = temp();
        let me = program_in(&d.0);
        for broken in ["{ \"mcpServers\": ", "[1, 2]", "{\"mcpServers\": [\"não é objeto\"]}"] {
            std::fs::write(&file, broken).unwrap();
            assert_eq!(register(&file, &me, None), Err("badSettings".to_string()));
            assert_eq!(unregister(&file), Err("badSettings".to_string()));
            assert_eq!(std::fs::read_to_string(&file).unwrap(), broken);
        }
        assert!(!with_suffix(&file, BACKUP_SUFFIX).exists());
        assert_eq!(register(&d.0.join("sem-pasta").join("c.json"), &me, None), Err("notInstalled".to_string()));
    }

    #[test]
    fn a_copy_with_its_own_data_folder_says_where_it_is() {
        let (d, file) = temp();
        let me = program_in(&d.0);
        let data = d.0.join("dados de teste").to_string_lossy().into_owned();
        assert_eq!(register(&file, &me, Some(&data)), Ok("added"));
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(v["mcpServers"]["labiia_quali"], json!({ "command": me, "args": ["--mcp"], "env": { "LABIIA_DATA_DIR": data } }));
        assert_eq!(registration(Some(&file), &me, Some(&data)), Registration::Current);
        // Without a folder of its own, the program is not looked for in the
        // test data, and connecting takes that folder out.
        assert_eq!(registration(Some(&file), &me, None), Registration::OtherProgram);
        assert_eq!(register(&file, &me, None), Ok("added"));
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(v["mcpServers"]["labiia_quali"], json!({ "command": me, "args": ["--mcp"] }));
    }

    #[test]
    fn a_missing_file_gets_only_labiia_quali() {
        let (d, file) = temp();
        let me = program_in(&d.0);
        assert_eq!(register(&file, &me, None), Ok("added"));
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(v, json!({ "mcpServers": { "labiia_quali": { "command": me, "args": ["--mcp"] } } }));
    }

    #[test]
    fn removing_takes_out_only_labiia_quali_and_keeps_later_changes_by_others() {
        let (d, file) = temp();
        let me = program_in(&d.0);
        std::fs::write(&file, json!({ "mcpServers": { "magnolia": { "command": "m.exe", "args": ["--mcp"] } } }).to_string()).unwrap();
        register(&file, &me, None).unwrap();
        // Another app adds its own entry after labiia_quali's.
        let mut v: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        v["mcpServers"]["depois"] = json!({ "command": "d.exe" });
        v["preferencia"] = json!(true);
        std::fs::write(&file, v.to_string()).unwrap();

        assert_eq!(unregister(&file), Ok("removed"));
        let after: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert!(after["mcpServers"].get("labiia_quali").is_none());
        assert_eq!(after["mcpServers"]["magnolia"], json!({ "command": "m.exe", "args": ["--mcp"] }));
        assert_eq!(after["mcpServers"]["depois"], json!({ "command": "d.exe" }));
        assert_eq!(after["preferencia"], true);
        assert_eq!(unregister(&file), Ok("notPresent"));
    }

    #[test]
    fn a_closed_port_is_not_taken_for_the_program() {
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = free.local_addr().unwrap().port();
        drop(free);
        assert!(!answers(port));
        // Something else listening that does not answer as the program does.
        let other = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = other.local_addr().unwrap().port();
        let t = std::thread::spawn(move || {
            use std::io::Write;
            let (mut s, _) = other.accept().unwrap();
            let _ = writeln!(s, "HTTP/1.1 400 Bad Request");
        });
        assert!(!answers(port));
        t.join().unwrap();
    }
}
