//! labiia_quali among the MCP servers of Claude Code, the command line, for
//! this person in every folder (its "user" scope):
//!
//! ```json
//! { "mcpServers": { "labiia_quali": { "type": "stdio", "command": "C:\\…\\labiia_quali.exe", "args": ["--mcp"], "env": {} } } }
//! ```
//!
//! The entry is in `.claude.json`, which Claude Code rewrites all the time
//! with much else in it (its sign-in, the person's projects). So the program
//! only reads that file, and every change is made by Claude Code itself,
//! with its own `claude mcp add` and `claude mcp remove`. What a change did
//! is told by reading the file again, not by what the command said.

use super::mcp_setup::{ARGS, DATA_DIR_VAR, Registration, connector_data_dir, connector_program, entry_of, read_settings, registration_of, starts};
use crate::labiia::MCP_SERVER_NAME;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// How long one command may take; it normally takes a second or two.
const TIMEOUT: Duration = Duration::from_secs(60);

const CONFIG_DIR_VAR: &str = "CLAUDE_CONFIG_DIR";

/// Claude Code's settings file: in `CLAUDE_CONFIG_DIR` when it is set, as
/// Claude Code does, else in the person's folder.
fn config_file() -> Option<PathBuf> {
    let dir = std::env::var_os(CONFIG_DIR_VAR).filter(|v| !v.is_empty()).map(PathBuf::from);
    Some(dir.or_else(dirs::home_dir)?.join(".claude.json"))
}

fn claude() -> Option<PathBuf> {
    super::ai::agents::app_path("claude-code")
}

/// What the settings at `path` say about the connector of `program`.
fn registration(path: &Path, program: &str, data_dir: Option<&str>) -> Registration {
    match read_settings(path) {
        Ok(Some((_, config))) => match entry_of(&config).filter(|e| e.is_object()) {
            Some(entry) => registration_of(starts(entry, program, data_dir), entry["command"].as_str()),
            None => Registration::Missing,
        },
        Ok(None) => Registration::Missing,
        Err(state) => state,
    }
}

/// What this computer's Claude Code says.
pub fn current(program: &str, data_dir: Option<&str>) -> Registration {
    match (claude(), config_file()) {
        (Some(_), Some(file)) => registration(&file, program, data_dir),
        _ => Registration::NotInstalled,
    }
}

/// labiia_quali's entry at `path`, if there is one; an error when the file
/// is not one to work on.
fn entry_at(path: &Path) -> Result<Option<Value>, String> {
    match read_settings(path) {
        Ok(config) => Ok(config.and_then(|(_, c)| entry_of(&c).cloned())),
        Err(Registration::Unreadable) => Err("unreadableSettings".into()),
        Err(_) => Err("badSettings".into()),
    }
}

/// The variables of the new entry: the person's own from the old one, and
/// the data folder, when this copy has its own.
fn env_of(old: Option<&Value>, data_dir: Option<&str>) -> Vec<String> {
    let named = |k: &str| !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    let kept = old.and_then(|e| e["env"].as_object()).into_iter().flatten();
    kept.filter(|(k, _)| *k != DATA_DIR_VAR && named(k))
        .filter_map(|(k, v)| v.as_str().map(|v| format!("{k}={v}")))
        .chain(data_dir.map(|d| format!("{DATA_DIR_VAR}={d}")))
        .collect()
}

fn words(list: &[&str]) -> Vec<String> {
    list.iter().map(|w| w.to_string()).collect()
}

fn add_args(program: &str, env: &[String]) -> Vec<String> {
    let mut args = words(&["mcp", "add", "--scope", "user", MCP_SERVER_NAME]);
    for pair in env {
        args.extend(["-e".to_string(), pair.clone()]);
    }
    // After `--` nothing is an option of Claude Code's.
    args.extend(["--".to_string(), program.to_string()]);
    args.extend(words(&ARGS));
    args
}

fn remove_args() -> Vec<String> {
    words(&["mcp", "remove", "--scope", "user", MCP_SERVER_NAME])
}

/// Points labiia_quali's entry at `program`; `run` runs Claude Code with
/// some arguments. `alreadyCurrent` when nothing had to change.
///
/// Claude Code does not change an entry that exists, so one that points
/// elsewhere is removed first. `removedNotAdded` says that only that half
/// was done: the old entry is gone and there is no new one.
fn register(path: &Path, program: &str, data_dir: Option<&str>, run: impl Fn(&[String])) -> Result<&'static str, String> {
    let old = entry_at(path)?;
    let right = |e: &Option<Value>| e.as_ref().is_some_and(|e| starts(e, program, data_dir));
    if right(&old) {
        return Ok("alreadyCurrent");
    }
    if old.is_some() {
        run(&remove_args());
        if entry_at(path)?.is_some() {
            return Err("writeFailed".into());
        }
    }
    run(&add_args(program, &env_of(old.as_ref(), data_dir)));
    match entry_at(path)? {
        now if right(&now) => Ok("added"),
        Some(_) => Err("notConfirmed".into()),
        None if old.is_some() => Err("removedNotAdded".into()),
        None => Err("writeFailed".into()),
    }
}

/// Takes labiia_quali's entry out of the settings, and nothing else.
fn unregister(path: &Path, run: impl Fn(&[String])) -> Result<&'static str, String> {
    if entry_at(path)?.is_none() {
        return Ok("notPresent");
    }
    run(&remove_args());
    if entry_at(path)?.is_some() { Err("writeFailed".into()) } else { Ok("removed") }
}

/// Whether a variable of the program's environment stays out of the
/// command's: labiia_quali may itself have been started from Claude Code,
/// whose variables would make the command act as part of that conversation.
fn left_out(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    (name.starts_with("CLAUDE") || name.starts_with("ANTHROPIC_")) && name != CONFIG_DIR_VAR && name != "CLAUDE_CODE_GIT_BASH_PATH"
}

fn command(claude: &Path, args: &[String]) -> Command {
    let mut cmd = Command::new(claude);
    // Not in whatever folder the program is in, whose own settings Claude
    // Code would read.
    cmd.args(args).current_dir(std::env::temp_dir());
    for (name, _) in std::env::vars_os() {
        if left_out(&name.to_string_lossy()) {
            cmd.env_remove(&name);
        }
    }
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    super::helper::hide_window(&mut cmd);
    cmd
}

/// Runs the command to its end, or stops it after `timeout`. The log gets
/// only how it ended: its arguments and output name the person's folders.
fn run_to_end(mut cmd: Command, timeout: Duration) {
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(e) => return log::warn!("Claude Code could not be started: {:?}", e.kind()),
    };
    let until = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(end)) if end.success() => return,
            Ok(Some(end)) => return log::warn!("claude mcp ended with {:?}", end.code()),
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(50)),
            _ => {
                log::warn!("claude mcp did not end in time");
                let _ = child.kill();
                let _ = child.wait();
                return;
            }
        }
    }
}

/// One change at a time, off the async threads: a command may take a while.
async fn change(what: impl FnOnce(&Path, &dyn Fn(&[String])) -> Result<&'static str, String> + Send + 'static) -> Result<String, String> {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let claude = claude().ok_or("notInstalled")?;
        let file = config_file().ok_or("notInstalled")?;
        what(&file, &|args| run_to_end(command(&claude, args), TIMEOUT)).map(str::to_string)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// AI Assistance → Claude Code → Connect.
#[tauri::command]
pub async fn mcp_add_to_claude_code() -> Result<String, String> {
    let program = connector_program()?;
    change(move |file, run| register(file, &program, connector_data_dir().as_deref(), run)).await
}

/// AI Assistance → Claude Code → Remove.
#[tauri::command]
pub async fn mcp_remove_from_claude_code() -> Result<String, String> {
    change(|file, run| unregister(file, run)).await
}

#[cfg(test)]
mod tests {
    use super::super::mcp_setup::test_support::{program_in, temp};
    use super::*;
    use serde_json::json;
    use std::cell::RefCell;

    fn read(file: &Path) -> Value {
        serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
    }

    /// Does to the file what Claude Code's commands do, unless told to fail.
    struct Fake<'a> {
        file: &'a Path,
        fails: Option<&'static str>,
        ran: RefCell<Vec<Vec<String>>>,
    }

    impl<'a> Fake<'a> {
        fn new(file: &'a Path, fails: Option<&'static str>) -> Self {
            Fake { file, fails, ran: RefCell::default() }
        }

        fn run(&self, args: &[String]) {
            self.ran.borrow_mut().push(args.to_vec());
            if self.fails == Some(args[1].as_str()) {
                return;
            }
            let mut config = if self.file.exists() { read(self.file) } else { json!({}) };
            if args[1] == "remove" {
                config["mcpServers"].as_object_mut().unwrap().shift_remove("labiia_quali");
            } else {
                let at = args.iter().position(|a| a == "--").unwrap();
                let env: serde_json::Map<String, Value> = args[5..at]
                    .chunks(2)
                    .map(|p| p[1].split_once('=').map(|(k, v)| (k.to_string(), json!(v))).unwrap())
                    .collect();
                config["mcpServers"]["labiia_quali"] = json!({ "type": "stdio", "command": args[at + 1], "args": args[at + 2..], "env": env });
            }
            std::fs::write(self.file, config.to_string()).unwrap();
        }
    }

    #[test]
    fn connecting_for_the_first_time_uses_only_the_add_command() {
        let (d, file) = temp(".claude.json");
        let me = program_in(&d.0);
        assert_eq!(registration(&file, &me, None), Registration::Missing);
        let fake = Fake::new(&file, None);
        assert_eq!(register(&file, &me, None, |a| fake.run(a)), Ok("added"));
        assert_eq!(*fake.ran.borrow(), [words(&["mcp", "add", "--scope", "user", "labiia_quali", "--", &me, "--mcp"])]);
        assert_eq!(registration(&file, &me, None), Registration::Current);
        // An entry already right runs nothing.
        assert_eq!(register(&file, &me, None, |_| panic!("nothing to run")), Ok("alreadyCurrent"));
    }

    #[test]
    fn an_entry_that_points_elsewhere_is_removed_first_and_keeps_the_persons_variables() {
        let (d, file) = temp(".claude.json");
        let me = program_in(&d.0);
        let data = d.0.join("dados de teste").to_string_lossy().into_owned();
        let old = json!({ "type": "stdio", "command": "C:\\sumiu\\labiia_quali.exe", "args": ["--mcp"], "env": { "OUTRA": "a=b", "LABIIA_DATA_DIR": "velha" } });
        std::fs::write(&file, json!({ "mcpServers": { "outro": { "command": "x" }, "labiia_quali": old }, "projects": { "p": 1 } }).to_string()).unwrap();
        assert_eq!(registration(&file, &me, Some(&data)), Registration::ProgramMissing);
        let fake = Fake::new(&file, None);
        assert_eq!(register(&file, &me, Some(&data), |a| fake.run(a)), Ok("added"));
        assert_eq!(fake.ran.borrow()[0], words(&["mcp", "remove", "--scope", "user", "labiia_quali"]));
        let now = read(&file);
        assert_eq!(now["mcpServers"]["labiia_quali"]["env"], json!({ "OUTRA": "a=b", "LABIIA_DATA_DIR": data }));
        assert_eq!(now["mcpServers"]["outro"], json!({ "command": "x" }));
        assert_eq!(registration(&file, &me, Some(&data)), Registration::Current);
        // Another data folder would look for the program in the wrong place.
        assert_eq!(registration(&file, &me, None), Registration::OtherProgram);
    }

    #[test]
    fn a_command_that_does_nothing_is_never_reported_as_done() {
        let (d, file) = temp(".claude.json");
        let me = program_in(&d.0);
        let add_fails = Fake::new(&file, Some("add"));
        assert_eq!(register(&file, &me, None, |a| add_fails.run(a)), Err("writeFailed".into()));

        let other = json!({ "mcpServers": { "labiia_quali": { "command": "sumiu.exe", "args": ["--mcp"] } } });
        std::fs::write(&file, other.to_string()).unwrap();
        let remove_fails = Fake::new(&file, Some("remove"));
        assert_eq!(register(&file, &me, None, |a| remove_fails.run(a)), Err("writeFailed".into()));
        assert_eq!(remove_fails.ran.borrow().len(), 1, "no second entry is tried over the old one");
        assert_eq!(unregister(&file, |a| remove_fails.run(a)), Err("writeFailed".into()));
        assert_eq!(read(&file), other);

        // The old entry went and the new one did not come: said as it is.
        assert_eq!(register(&file, &me, None, |a| add_fails.run(a)), Err("removedNotAdded".into()));
        assert_eq!(registration(&file, &me, None), Registration::Missing);
    }

    #[test]
    fn removing_runs_only_when_there_is_an_entry() {
        let (d, file) = temp(".claude.json");
        let me = program_in(&d.0);
        assert_eq!(unregister(&file, |_| panic!("nothing to run")), Ok("notPresent"));
        let fake = Fake::new(&file, None);
        register(&file, &me, None, |a| fake.run(a)).unwrap();
        assert_eq!(unregister(&file, |a| fake.run(a)), Ok("removed"));
        assert_eq!(registration(&file, &me, None), Registration::Missing);
    }

    #[test]
    fn settings_that_are_not_valid_run_no_command() {
        let (d, file) = temp(".claude.json");
        let me = program_in(&d.0);
        for broken in ["{ \"mcpServers\": ", "{\"mcpServers\": [1]}"] {
            std::fs::write(&file, broken).unwrap();
            assert_eq!(registration(&file, &me, None), Registration::BadSettings);
            assert_eq!(register(&file, &me, None, |_| panic!("nothing to run")), Err("badSettings".into()));
            assert_eq!(unregister(&file, |_| panic!("nothing to run")), Err("badSettings".into()));
            assert_eq!(std::fs::read_to_string(&file).unwrap(), broken);
        }
    }

    #[test]
    fn the_variables_of_a_claude_code_around_the_program_stay_out() {
        for name in ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "claude_code_x", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"] {
            assert!(left_out(name), "{name}");
        }
        for name in ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_GIT_BASH_PATH", "PATH", "HTTPS_PROXY", "ANTHROPIC"] {
            assert!(!left_out(name), "{name}");
        }
    }

    #[test]
    fn a_command_that_never_ends_is_stopped() {
        let mut cmd = if cfg!(windows) { Command::new("ping") } else { Command::new("sleep") };
        cmd.args(if cfg!(windows) { &["-n", "30", "127.0.0.1"][..] } else { &["30"][..] });
        cmd.stdin(Stdio::null()).stdout(Stdio::null());
        super::super::helper::hide_window(&mut cmd);
        let started = Instant::now();
        run_to_end(cmd, Duration::from_millis(300));
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    /// The real commands of the Claude Code on this computer, on settings in
    /// a temporary folder. It starts another program, so it runs only when
    /// asked for (`cargo test -- --ignored`).
    #[test]
    #[ignore]
    fn the_real_claude_code_adds_repairs_and_removes() {
        let claude = claude().expect("Claude Code on this computer");
        let (d, file) = temp(".claude.json");
        let me = program_in(&d.0);
        let data = d.0.join("dados é").to_string_lossy().into_owned();
        let run = |args: &[String]| {
            let mut cmd = command(&claude, args);
            cmd.env(CONFIG_DIR_VAR, &d.0);
            run_to_end(cmd, TIMEOUT);
        };
        assert_eq!(register(&file, "C:\\sumiu\\labiia_quali.exe", None, run), Ok("added"));
        assert_eq!(registration(&file, &me, None), Registration::ProgramMissing);
        assert_eq!(register(&file, &me, Some(&data), run), Ok("added"));
        assert_eq!(registration(&file, &me, Some(&data)), Registration::Current);
        assert_eq!(unregister(&file, run), Ok("removed"));
        assert_eq!(registration(&file, &me, None), Registration::Missing);
    }
}
