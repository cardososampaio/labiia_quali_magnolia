//! Starts and talks to labiia_quali's Node helper, which runs the lexical
//! analyses (TypeScript code calling R). One message per line on its
//! stdin/stdout:
//!
//!   request   {"id": 7, "method": "lexical.run", "params": {...}}
//!   response  {"id": 7, "ok": true, "result": ...}  or  {"id": 7, "ok": false, "error": "..."}
//!   event     {"event": "lexical:run-progress", "payload": {...}}
//!
//! The helper starts on the first request. If it exits (cancelled analysis
//! that took it down, antivirus, a crash), every request waiting on it fails
//! with `helper-exited` and the next request starts a new one. Its stderr
//! goes to `<user data>/logs/helper.log`, so a researcher's report can say
//! why it failed. When the app quits, the helper and everything it started
//! (R included) are stopped.

use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

type Reply = Result<Value, String>;
type Pending = Arc<Mutex<HashMap<u64, mpsc::Sender<Reply>>>>;

struct Running {
    child: Child,
    stdin: ChildStdin,
    pending: Pending,
    /// Which start this helper came from (labiia_quali: so the thread that
    /// reads it knows whether the slot still holds it).
    generation: u64,
}

static RUNNING: OnceLock<Mutex<Option<Running>>> = OnceLock::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);
static GENERATION: AtomicU64 = AtomicU64::new(1);

fn running() -> &'static Mutex<Option<Running>> {
    RUNNING.get_or_init(|| Mutex::new(None))
}

/// The helper's log keeps the latest run's output; it is emptied once it
/// grows past this, so it never fills the disk.
const LOG_LIMIT: u64 = 1024 * 1024;

#[cfg(windows)]
pub(crate) fn hide_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}
/// Outside Windows there is no console window to hide; on Linux the
/// program started gets the person's own system, not the AppImage's.
#[cfg(not(windows))]
pub(crate) fn hide_window(cmd: &mut Command) {
    super::system_env::use_system(cmd);
}

/// Removes the `\\?\` prefix Windows uses for long paths. R cannot open a
/// file under such a path ("Invalid argument"), and the helper passes the
/// resource folder on to R's `source()`.
fn plain_path(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        p
    }
}

fn first_existing(candidates: Vec<PathBuf>) -> Option<PathBuf> {
    candidates.into_iter().find(|p| p.exists())
}

/// Development builds run from `target/debug`, where the bundled files may
/// not have been copied; they fall back to the repository's own folders.
fn repo_root() -> Option<PathBuf> {
    cfg!(debug_assertions).then(|| Path::new(env!("CARGO_MANIFEST_DIR")).join(".."))
}

/// Where the bundled Node is looked for, in order: next to the program (the
/// installed app; on a Mac that is `Contents/MacOS`), then, in development
/// builds, where `npm run prepare:helper` put it for this system.
pub(crate) fn node_candidates() -> Vec<PathBuf> {
    let mut c = Vec::new();
    if let Some(exe_dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) {
        c.push(exe_dir.join(NODE_NAME));
    }
    if let Some(root) = repo_root() {
        c.push(root.join(format!("src-tauri/binaries/labiia-node-{}{}", TARGET_TRIPLE, std::env::consts::EXE_SUFFIX)));
    }
    c
}

const NODE_NAME: &str = if cfg!(windows) { "labiia-node.exe" } else { "labiia-node" };

/// The system this program was built for, in Tauri's sidecar naming.
const TARGET_TRIPLE: &str = if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
    "aarch64-apple-darwin"
} else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
    "x86_64-apple-darwin"
} else if cfg!(windows) {
    "x86_64-pc-windows-msvc"
} else {
    "x86_64-unknown-linux-gnu"
};

fn node_exe() -> Option<PathBuf> {
    first_existing(node_candidates())
}

/// The folder that holds `helper/` and `lexical/` in an installed app.
fn resource_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = app.path().resource_dir().ok().into_iter().collect();
    if let Some(root) = repo_root() {
        dirs.push(root);
    }
    dirs
}

pub(crate) fn helper_script(app: &AppHandle) -> Option<PathBuf> {
    first_existing(
        resource_dirs(app)
            .into_iter()
            .flat_map(|d| [d.join("helper/labiia-helper.cjs"), d.join("helper/dist/labiia-helper.cjs")])
            .collect(),
    )
}

pub(crate) fn lexical_resources(app: &AppHandle) -> Option<PathBuf> {
    first_existing(
        resource_dirs(app)
            .into_iter()
            .flat_map(|d| [d.clone(), d.join("resources")])
            .filter(|d| d.join("lexical").is_dir())
            .collect(),
    )
}

/// The packaged folder `rel` (e.g. `ai/analise-tematica-reflexiva`), looked
/// for in the same places as `lexical/`. A place that has only part of the
/// path (a stale `ai/` without that folder) is skipped for the next one.
pub(crate) fn resource_folder(app: &AppHandle, rel: &str) -> Option<PathBuf> {
    resource_dirs(app)
        .into_iter()
        .flat_map(|d| [d.join(rel), d.join("resources").join(rel)])
        .find(|p| p.is_dir())
}

pub(crate) fn log_path() -> PathBuf {
    crate::storage::user_data_dir().join("logs").join("helper.log")
}

fn open_log() -> Option<std::fs::File> {
    let path = log_path();
    let _ = std::fs::create_dir_all(path.parent()?);
    let too_big = std::fs::metadata(&path).map(|m| m.len() > LOG_LIMIT).unwrap_or(false);
    std::fs::OpenOptions::new()
        .create(true)
        .append(!too_big)
        .write(true)
        .truncate(too_big)
        .open(path)
        .ok()
}

pub(crate) fn log_line(text: &str) {
    if let Some(mut f) = open_log() {
        let _ = writeln!(f, "[{}] {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"), text);
    }
}

fn start(app: &AppHandle) -> Result<Running, String> {
    let node = node_exe().ok_or_else(|| {
        let msg = format!(
            "helper-unavailable: {NODE_NAME} not found (looked in: {})",
            node_candidates().iter().map(|p| p.display().to_string()).collect::<Vec<_>>().join("; ")
        );
        log_line(&msg);
        msg
    })?;
    let looked = || resource_dirs(app).iter().map(|p| p.display().to_string()).collect::<Vec<_>>().join("; ");
    let script = plain_path(helper_script(app).ok_or_else(|| {
        let msg = format!("helper-unavailable: helper/labiia-helper.cjs not found (looked in: {})", looked());
        log_line(&msg);
        msg
    })?);
    let resources = plain_path(lexical_resources(app).ok_or_else(|| {
        let msg = format!("helper-unavailable: lexical resources not found (looked in: {})", looked());
        log_line(&msg);
        msg
    })?);
    let data = plain_path(crate::storage::user_data_dir().to_path_buf());

    let mut cmd = Command::new(&node);
    cmd.arg(&script)
        .arg("--resources")
        .arg(&resources)
        .arg("--data")
        .arg(&data)
        .arg("--app-version")
        .arg(env!("CARGO_PKG_VERSION"));
    // labiia_quali: development builds also get the ChatGPT tool-format probe.
    if cfg!(debug_assertions) {
        cmd.arg("--dev");
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_window(&mut cmd);
    // Outside Windows the helper leads its own process group, so quitting
    // can stop it and everything it started (see `shutdown`).
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    log_line(&format!("starting helper: {} {}", node.display(), script.display()));
    let mut child = cmd.spawn().map_err(|e| {
        let msg = format!("helper-unavailable: {e}");
        log_line(&msg);
        msg
    })?;
    // labiia_quali: no AI run is alive in a new helper; stale `running` states become `interrupted`.
    super::ai::runs::reconcile(app);
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst);

    let stdin = child.stdin.take().ok_or("helper-unavailable: no stdin")?;
    let stdout = child.stdout.take().ok_or("helper-unavailable: no stdout")?;
    let stderr = child.stderr.take().ok_or("helper-unavailable: no stderr")?;
    let pending: Pending = Arc::default();

    // Replies and progress events.
    let reader_pending = pending.clone();
    let handle = app.clone();
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => dispatch(&handle, &reader_pending, generation, line.trim()),
            }
        }
        // The helper has gone: nobody waiting on it should hang.
        let waiting: Vec<_> = reader_pending.lock().unwrap().drain().collect();
        for (_, tx) in waiting {
            let _ = tx.send(Err("helper-exited".into()));
        }
        log_line("helper exited");
        let mut slot = running().lock().unwrap();
        // labiia_quali: the end of its output means this helper is gone, even before the system reports
        // its exit (the pipes may close first); a newer helper in the slot is left alone.
        if slot.as_ref().is_some_and(|r| r.generation == generation) {
            if let Some(mut gone) = slot.take() {
                let _ = gone.child.kill();
                let _ = gone.child.wait();
            }
            drop(slot); super::ai::runs::on_helper_exit(&handle); // labiia_quali: its AI run is interrupted, and the window hears it
        }
    });

    // Diagnostics, to the log.
    std::thread::spawn(move || {
        let mut text = String::new();
        let mut reader = BufReader::new(stderr);
        let mut buf = [0u8; 4096];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 {
                break;
            }
            text.push_str(&String::from_utf8_lossy(&buf[..n]));
            while let Some(i) = text.find('\n') {
                let l: String = text.drain(..=i).collect();
                log_line(l.trim_end());
            }
        }
    });

    Ok(Running { child, stdin, pending, generation })
}

/// What a line from the helper is. A call is a question for the app: it is
/// answered on the helper's stdin and never turned into an event.
#[derive(Debug, PartialEq)]
enum Line {
    Call { call: u64, method: String, params: Value },
    Event { name: String, payload: Value },
    Response { id: u64, reply: Reply },
    Other,
}

fn classify(msg: &Value) -> Line {
    if let Some(call) = msg.get("call").and_then(Value::as_u64) {
        return Line::Call {
            call,
            method: msg.get("method").and_then(Value::as_str).unwrap_or_default().to_string(),
            params: msg.get("params").cloned().unwrap_or(Value::Null),
        };
    }
    if let Some(event) = msg.get("event").and_then(Value::as_str) {
        // `lexical:run-progress` -> `lexical-run-progress`, the style of
        // Magnolia's other events.
        return Line::Event { name: event.replace(':', "-"), payload: msg.get("payload").cloned().unwrap_or(Value::Null) };
    }
    let Some(id) = msg.get("id").and_then(Value::as_u64) else { return Line::Other };
    let reply = if msg.get("ok").and_then(Value::as_bool) == Some(true) {
        Ok(msg.get("result").cloned().unwrap_or(Value::Null))
    } else {
        Err(msg.get("error").and_then(Value::as_str).unwrap_or("helper-error").to_string())
    };
    Line::Response { id, reply }
}

fn dispatch(app: &AppHandle, pending: &Pending, generation: u64, line: &str) {
    if line.is_empty() {
        return;
    }
    let Ok(msg) = serde_json::from_str::<Value>(line) else {
        // Only its length: a line from the helper may carry a credential or corpus text.
        log_line(&format!("unreadable message from helper ({} characters)", line.chars().count()));
        return;
    };
    match classify(&msg) {
        Line::Call { call, method, params } => super::ai::callbacks::spawn_call(app, generation, call, method, params),
        Line::Event { name, payload } => {
            if name == "labiia-transcription-started" {
                if let Some(pid) = payload.get("pid").and_then(Value::as_u64).and_then(|p| u32::try_from(p).ok()) {
                    super::awake::full_speed(pid);
                }
                return;
            }
            if name == "ai-run-progress" {
                super::ai::notify::on_progress(app, &payload);
            }
            let _ = app.emit(&name, payload);
        }
        Line::Response { id, reply } => {
            if let Some(tx) = pending.lock().unwrap().remove(&id) {
                let _ = tx.send(reply);
            }
        }
        Line::Other => {}
    }
}

/// Whether a helper is running, without starting one.
pub(crate) fn is_running() -> bool {
    running().lock().unwrap().as_mut().is_some_and(|r| matches!(r.child.try_wait(), Ok(None)))
}

/// Whether the helper started as `generation` is the one running now.
pub(crate) fn is_current(generation: u64) -> bool {
    running().lock().unwrap().as_ref().is_some_and(|r| r.generation == generation)
}

/// Writes one line to the stdin of the helper started as `generation`, under
/// the lock `request` holds while writing, so lines never interleave. Fails
/// when that helper no longer runs: a newer one never gets its replies.
pub(crate) fn write_line_to(generation: u64, line: &str) -> Result<(), String> {
    let mut slot = running().lock().unwrap();
    let r = slot.as_mut().filter(|r| r.generation == generation).ok_or("helper-exited")?;
    writeln!(r.stdin, "{line}").and_then(|_| r.stdin.flush()).map_err(|e| format!("helper-exited: {e}"))
}

/// Sends a request and waits for its answer without blocking the async
/// runtime: an analysis may take minutes, and a Cancel must get through.
pub async fn request(app: &AppHandle, method: &str, params: Value) -> Reply {
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    {
        let mut slot = running().lock().unwrap();
        let alive = slot
            .as_mut()
            .is_some_and(|r| matches!(r.child.try_wait(), Ok(None)));
        if !alive {
            *slot = Some(start(app)?);
        }
        let r = slot.as_mut().unwrap();
        r.pending.lock().unwrap().insert(id, tx);
        let line = json!({ "id": id, "method": method, "params": params }).to_string();
        if let Err(e) = writeln!(r.stdin, "{line}").and_then(|_| r.stdin.flush()) {
            r.pending.lock().unwrap().remove(&id);
            *slot = None;
            return Err(format!("helper-exited: {e}"));
        }
    }
    tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or(Err("helper-exited".into())))
        .await
        .unwrap_or_else(|e| Err(e.to_string()))
}

/// Stops the helper and every process it started (R included). Called when
/// the app quits, so no Rscript is left running in the background.
pub fn shutdown() {
    let Some(mut r) = running().lock().unwrap().take() else { return };
    let pid = r.child.id();
    #[cfg(windows)]
    {
        let mut kill = Command::new("taskkill");
        kill.args(["/PID", &pid.to_string(), "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null());
        hide_window(&mut kill);
        let _ = kill.status();
    }
    // Elsewhere the helper is asked to stop first: it stops the R runs it
    // started (each in its own process group) and leaves. If it is still
    // there after a moment, its whole group is stopped.
    #[cfg(unix)]
    {
        let pid = pid as libc::pid_t;
        unsafe { libc::kill(pid, libc::SIGTERM) };
        for _ in 0..20 {
            if matches!(r.child.try_wait(), Ok(Some(_))) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        unsafe { libc::killpg(pid, libc::SIGKILL) };
    }
    let _ = r.child.kill();
    let _ = r.child.wait();
}

/// For the interface's first contact and for diagnosing an installation:
/// starts the helper if needed and returns its Node version and folders.
#[tauri::command]
pub async fn labiia_helper_ping(app: AppHandle) -> Result<Value, String> {
    request(&app, "ping", Value::Null).await
}

#[cfg(test)]
mod plain_path_tests {
    use super::plain_path;
    use std::path::PathBuf;

    #[test]
    fn long_path_prefix_is_removed_so_r_can_open_the_scripts() {
        assert_eq!(plain_path(PathBuf::from(r"\\?\C:\Program Files\labiia_quali")), PathBuf::from(r"C:\Program Files\labiia_quali"));
        assert_eq!(plain_path(PathBuf::from(r"\\?\UNC\server\share\x")), PathBuf::from(r"\\server\share\x"));
        assert_eq!(plain_path(PathBuf::from(r"C:\Usuários\pasta com espaço")), PathBuf::from(r"C:\Usuários\pasta com espaço"));
    }
}

#[cfg(test)]
mod classify_tests {
    use super::{Line, classify};
    use serde_json::json;

    #[test]
    fn a_call_is_never_taken_for_an_event_so_its_reply_cannot_reach_the_window() {
        let call = json!({ "call": 3, "method": "ai.token", "params": { "service": "openai" } });
        assert!(matches!(classify(&call), Line::Call { call: 3, .. }));
        // Even a line that carries both fields is a call.
        let both = json!({ "call": 4, "event": "x:y", "method": "ai.token" });
        assert!(matches!(classify(&both), Line::Call { call: 4, .. }));
    }

    #[test]
    fn events_responses_and_noise_keep_their_kinds() {
        assert_eq!(
            classify(&json!({ "event": "lexical:run-progress", "payload": 1 })),
            Line::Event { name: "lexical-run-progress".into(), payload: json!(1) }
        );
        assert_eq!(classify(&json!({ "id": 7, "ok": true, "result": 2 })), Line::Response { id: 7, reply: Ok(json!(2)) });
        assert_eq!(classify(&json!({ "id": 8, "ok": false, "error": "boom" })), Line::Response { id: 8, reply: Err("boom".into()) });
        assert_eq!(classify(&json!({ "hello": 1 })), Line::Other);
    }
}
