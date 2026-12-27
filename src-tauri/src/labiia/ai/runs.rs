//! Long AI analysis runs, on the program's side.
//!
//! The helper runs the conversation; the program prepares the analysis
//! folder before it starts (manifest, corpus copy and, for a thematic
//! analysis, the skill), passes on pause, resume and cancel, and lists the
//! analyses of a project from what is on disk.
//!
//! - `reconcile`: a run the disk says is running, but that no helper is
//!   running, was cut off (the helper was killed or the program closed). It
//!   becomes `interrupted`, which can be resumed. It runs when a helper
//!   starts, when a helper dies with the program open (the window is told by
//!   an event), and before the first list of a session if no helper started
//!   yet. Only states saved before that moment change: a run started by a
//!   newer helper saves after it, and is left alone.
//! - Nothing here reads or sends a key; the run spec holds model names only,
//!   and the helper keeps only the spec's known fields.

use super::workspace::{self, AnalysisKind, ProgramArea};
use crate::labiia::helper::request;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter};

/// The packaged skill of each method, under the resources; the translations
/// are beside it, with `-es` and `-en`.
const SKILL_FOLDER: &str = "ai/analise-tematica-reflexiva";
/// The quick thematic analysis follows a shorter method of its own.
const QUICK_SKILL_FOLDER: &str = "ai/analise-tematica-rapida";
const GROUNDED_SKILL_FOLDER: &str = "ai/teoria-fundamentada";
const DISCOURSE_SKILL_FOLDER: &str = "ai/analise-discurso";
/// Largest manifest read when listing.
const MANIFEST_LIMIT: u64 = 1024 * 1024;
/// The window's event for a run's progress (the helper's `ai:run-progress`).
const PROGRESS_EVENT: &str = "ai-run-progress";
/// How long closing the program waits for the run to pause.
const PAUSE_ALL_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

/// Whether stale `running` states were already reconciled in this session.
static RECONCILED: AtomicBool = AtomicBool::new(false);
/// Whether leftovers of an earlier session were already swept.
static SWEPT: AtomicBool = AtomicBool::new(false);
/// Analyses being built right now under their temporary name: the sweep
/// leaves them alone.
static PREPARING: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// Whether this session asked the helper to run anything: without that,
/// closing has nothing to pause and must not start a helper to ask.
static RUN_ASKED: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, Deserialize)]
pub struct CorpusFile {
    /// Relative to the folder of its `area`, with `/`.
    pub path: String,
    pub text: String,
    /// Where the file goes: `corpus/` unless the window says `contexto` or `programa`.
    #[serde(default)]
    pub area: FileArea,
}

/// The folders of an analysis the window may fill when it starts.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FileArea {
    #[default]
    Corpus,
    /// The researcher's context attachment, outside the corpus.
    Contexto,
    /// The program's own working files (a content analysis's units and codebook).
    Programa,
}

impl FileArea {
    fn program_area(self) -> ProgramArea {
        match self {
            FileArea::Corpus => ProgramArea::Corpus,
            FileArea::Contexto => ProgramArea::Context,
            FileArea::Programa => ProgramArea::Program,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub id: String,
    pub kind: Option<String>,
    /// `None` when the folder has no run state (an analysis brought back
    /// from the project file): the project's own record says how it ended.
    pub status: Option<String>,
    pub created_at: Option<String>,
    pub service: Option<String>,
    /// The evaluators' service, when they have a model of their own.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub secondary_service: Option<String>,
    pub model: Option<String>,
    pub question: Option<String>,
    pub calls: u64,
    pub files: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<String>,
    /// Why the run stopped: an i18n key only, never a provider's text.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_key: Option<String>,
    /// When the run state was last saved, so the window can say how long
    /// ago the run last did something.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    /// The content analysis's mode (`ai` or `codebook`), the depth of the
    /// thematic analysis and of the grounded theory, or the discourse
    /// analysis's reading.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    /// What the window shows of the run (phase, activity, counts, time), as
    /// the helper saved it: tool names, paths and numbers only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<Value>,
}

fn data_dir() -> &'static Path {
    crate::storage::user_data_dir()
}

fn str_field(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_string)
}

/// The files of a folder, relative and with `/`, without links and without
/// hidden entries (a `.git` or `.DS_Store` beside the skill is not the skill).
/// A folder or entry that cannot be read fails the whole walk: a partial
/// skill must never be copied as if it were the skill.
fn walk_files(base: &Path, folder: &Path, out: &mut Vec<(String, PathBuf)>) -> Result<(), String> {
    let unreadable = |_| "skill-unreadable".to_string();
    for entry in std::fs::read_dir(folder).map_err(unreadable)? {
        let entry = entry.map_err(unreadable)?;
        let kind = entry.file_type().map_err(unreadable)?;
        if kind.is_symlink() || entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let path = entry.path();
        if kind.is_dir() {
            walk_files(base, &path, out)?;
        } else if kind.is_file() {
            if let Ok(rel) = path.strip_prefix(base) {
                let text = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect::<Vec<_>>()
                    .join("/");
                out.push((text, path));
            }
        }
    }
    Ok(())
}

/// Creates the analysis folder of `spec` and fills what only the program
/// writes. Any failure removes the folder, so a retry starts clean.
pub(crate) fn prepare_in(
    data_dir: &Path,
    spec: &Value,
    manifest: &Value,
    files: &[CorpusFile],
    skill: Option<&Path>,
) -> Result<String, String> {
    let id = str_field(spec, "id").ok_or("invalid-run-spec")?;
    workspace::dir_in(data_dir, &id)?;
    let kind: AnalysisKind = spec
        .get("kind")
        .cloned()
        .and_then(|k| serde_json::from_value(k).ok())
        .ok_or("invalid-run-spec")?;
    // Every analysis but the content analysis follows a skill: without it
    // there is nothing to follow, and the start fails before any folder is
    // made.
    let mut skill_files = Vec::new();
    if kind != AnalysisKind::Ac {
        let folder = skill.filter(|s| s.is_dir()).ok_or("skill-missing")?;
        walk_files(folder, folder, &mut skill_files)?;
        if skill_files.is_empty() {
            return Err("skill-missing".into());
        }
    }
    let Value::Object(fields) = manifest else {
        return Err("invalid-manifest".into());
    };
    let mut fields = fields.clone();
    // The anonymising tool works only where the manifest says so: it follows the run.
    let anonymize = spec
        .get("anonymize")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    fields.insert("anonymize".into(), Value::Bool(anonymize));
    let dir = workspace::dir_in(data_dir, &id)?;
    if dir.exists() {
        return Err("already-exists".into());
    }
    // Built under a temporary name and renamed when complete: a program
    // killed part-way leaves no folder that lists as an analysis.
    let staging = workspace::staging_dir_in(data_dir, &id)?;
    let _preparing = Preparing::new(&id);
    let _ = std::fs::remove_dir_all(&staging);
    if let Some(root) = staging.parent() {
        std::fs::create_dir_all(root).map_err(|_| "io-error".to_string())?;
    }
    workspace::build_at(&staging, &id, kind, &Value::Object(fields))?;
    let fill = || -> Result<(), String> {
        for file in files {
            workspace::write_program_file_at(
                &staging,
                file.area.program_area(),
                &file.path,
                file.text.as_bytes(),
            )?;
        }
        for (rel, path) in &skill_files {
            let bytes = std::fs::read(path).map_err(|_| "skill-unreadable".to_string())?;
            workspace::write_program_file_at(&staging, ProgramArea::Skill, rel, &bytes)?;
        }
        if dir.exists() {
            return Err("already-exists".into());
        }
        std::fs::rename(&staging, &dir).map_err(|_| "io-error".to_string())
    };
    if let Err(error) = fill() {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(error);
    }
    Ok(id)
}

/// Marks an analysis as being built for as long as it lives.
struct Preparing(String);

impl Preparing {
    fn new(id: &str) -> Self {
        PREPARING
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(id.to_string());
        Preparing(id.to_string())
    }
}

impl Drop for Preparing {
    fn drop(&mut self) {
        PREPARING
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|id| id != &self.0);
    }
}

/// Removes what an earlier session left behind: temporary state files
/// written by another process, and analyses never finished being built
/// (except those named in `building`). Returns how many entries went.
pub(crate) fn sweep_in(data_dir: &Path, own_pid: u32, building: &[String]) -> usize {
    let root = data_dir.join("ia-analises");
    let Ok(entries) = std::fs::read_dir(&root) else {
        return 0;
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !entry.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        if let Some(id) = name.strip_prefix(".preparando-") {
            if !building.iter().any(|b| b == id) && std::fs::remove_dir_all(entry.path()).is_ok() {
                removed += 1;
            }
            continue;
        }
        if workspace::dir_in(data_dir, &name).is_err() {
            continue;
        }
        let Ok(files) = std::fs::read_dir(entry.path()) else {
            continue;
        };
        for file in files.flatten() {
            let file_name = file.file_name().to_string_lossy().into_owned();
            let stale = workspace::is_state_temp(&file_name)
                && workspace::state_temp_pid(&file_name) != Some(own_pid);
            if stale
                && file.file_type().is_ok_and(|t| t.is_file())
                && std::fs::remove_file(file.path()).is_ok()
            {
                removed += 1;
            }
        }
    }
    removed
}

/// Sweeps once per session, before the first reconcile scan.
fn sweep_once() {
    if SWEPT.swap(true, Ordering::SeqCst) {
        return;
    }
    let building = PREPARING.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let removed = sweep_in(data_dir(), std::process::id(), &building);
    if removed > 0 {
        crate::labiia::helper::log_line(&format!("ai leftovers removed: {removed}"));
    }
}

fn analysis_dirs(data_dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(entries) = std::fs::read_dir(data_dir.join("ia-analises")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| {
            let id = e.file_name().to_str()?.to_string();
            let dir = workspace::dir_in(data_dir, &id).ok()?;
            Some((id, dir))
        })
        .collect()
}

fn read_manifest(dir: &Path) -> Option<Value> {
    let path = dir.join("labiia-manifesto.json");
    if std::fs::metadata(&path).ok()?.len() > MANIFEST_LIMIT {
        return None;
    }
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

/// A run marked interrupted, with the numbers its event carries.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Interrupted {
    pub id: String,
    pub calls: u64,
    pub files: u64,
}

impl Interrupted {
    /// The `ai-run-progress` payload that tells the window.
    fn event(&self) -> Value {
        json!({ "id": self.id, "status": "interrupted", "calls": self.calls, "files": self.files })
    }
}

fn files_of(state: &Value) -> u64 {
    state
        .pointer("/main/filesWritten")
        .and_then(Value::as_array)
        .map_or(0, |a| a.len() as u64)
}

/// Saved before `cutoff`, or with no readable time (then it cannot be newer).
fn saved_before(state: &Value, cutoff: DateTime<Utc>) -> bool {
    state
        .get("updatedAt")
        .and_then(Value::as_str)
        .and_then(|t| DateTime::parse_from_rfc3339(t).ok())
        .is_none_or(|t| t.with_timezone(&Utc) < cutoff)
}

/// Every analysis whose state says `running` and was saved before `cutoff`
/// becomes `interrupted`; the rest of the state is kept, so it resumes from
/// its last step. Returns the runs changed.
pub(crate) fn reconcile_in(data_dir: &Path, cutoff: DateTime<Utc>) -> Vec<Interrupted> {
    let mut changed = Vec::new();
    for (id, _) in analysis_dirs(data_dir) {
        let Some(mut state) = workspace::load_state_in(data_dir, &id) else {
            continue;
        };
        if state.get("status").and_then(Value::as_str) != Some("running")
            || !saved_before(&state, cutoff)
        {
            continue;
        }
        let calls = state.get("calls").and_then(Value::as_u64).unwrap_or(0);
        let files = files_of(&state);
        let Some(fields) = state.as_object_mut() else {
            continue;
        };
        fields.insert("status".into(), json!("interrupted"));
        fields.insert("updatedAt".into(), json!(Utc::now().to_rfc3339()));
        if workspace::save_state_in(data_dir, &id, &state).is_ok() {
            changed.push(Interrupted { id, calls, files });
        }
    }
    changed.sort_by(|a, b| a.id.cmp(&b.id));
    changed
}

/// A `labiia.` key made of letters, digits, `_` and dots: nothing else is
/// passed on as a reason.
fn is_i18n_key(key: &str) -> bool {
    key.len() <= 120
        && key.starts_with("labiia.")
        && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_')
}

/// The analyses of one project, from their manifests and run states.
pub(crate) fn list_in(data_dir: &Path, project_id: &str) -> Vec<RunSummary> {
    let mut out: Vec<RunSummary> = analysis_dirs(data_dir)
        .into_iter()
        .filter_map(|(id, dir)| {
            let manifest = read_manifest(&dir)?;
            if manifest.get("projectId").and_then(Value::as_str) != Some(project_id) {
                return None;
            }
            let state = workspace::load_state_in(data_dir, &id);
            // A state file that cannot be read is not the same as none.
            let damaged = state.is_none() && dir.join("estado.json").exists();
            let state = state.as_ref();
            let number = |v: Option<&Value>| v.and_then(Value::as_u64).unwrap_or(0);
            Some(RunSummary {
                id,
                kind: str_field(&manifest, "kind"),
                status: if damaged {
                    Some("unreadable".into())
                } else {
                    state.and_then(|s| str_field(s, "status"))
                },
                created_at: str_field(&manifest, "createdAt"),
                service: str_field(&manifest, "service"),
                secondary_service: str_field(&manifest, "secondaryService"),
                model: str_field(&manifest, "model"),
                question: str_field(&manifest, "question"),
                calls: number(state.and_then(|s| s.get("calls"))),
                files: state.map_or(0, files_of),
                resets_at: state
                    .and_then(|s| s.pointer("/error/resetsAt"))
                    .and_then(Value::as_str)
                    .map(str::to_string),
                error_key: state
                    .and_then(|s| s.pointer("/error/key"))
                    .and_then(Value::as_str)
                    .filter(|k| is_i18n_key(k))
                    .map(str::to_string),
                updated_at: state.and_then(|s| str_field(s, "updatedAt")),
                mode: ["mode", "depth", "leitura"].iter().find_map(|field| str_field(&manifest, field)),
                detail: state
                    .and_then(|s| s.get("detail"))
                    .filter(|d| d.is_object())
                    .cloned(),
            })
        })
        .collect();
    out.sort_by(|a, b| {
        a.created_at
            .cmp(&b.created_at)
            .then_with(|| a.id.cmp(&b.id))
    });
    out
}

/// When a new helper starts, no run is alive in it: every `running` state
/// saved before now was cut off, and the window hears it. The scan runs on
/// its own thread, so a helper start (a lexical one too) does not wait.
pub fn reconcile(app: &AppHandle) {
    let cutoff = Utc::now();
    RECONCILED.store(true, Ordering::SeqCst);
    let app = app.clone();
    std::thread::spawn(move || {
        sweep_once();
        report_interrupted(&app, cutoff);
    });
}

/// Marks the runs cut off before `cutoff` and tells the window about each.
fn report_interrupted(app: &AppHandle, cutoff: DateTime<Utc>) {
    let count = reconcile_and_emit_in(data_dir(), cutoff, |name, payload| {
        let _ = app.emit(name, payload);
    });
    if count > 0 {
        crate::labiia::helper::log_line(&format!("ai runs marked interrupted: {count}"));
    }
}

/// Every reconcile path: marks the runs cut off and sends each as an
/// `ai-run-progress` event. Returns how many changed.
pub(crate) fn reconcile_and_emit_in(
    data_dir: &Path,
    cutoff: DateTime<Utc>,
    mut emit: impl FnMut(&str, Value),
) -> usize {
    let events = interrupted_events_in(data_dir, cutoff);
    for event in &events {
        emit(PROGRESS_EVENT, event.clone());
    }
    events.len()
}

/// Marks the runs cut off and returns the events that tell the window.
pub(crate) fn interrupted_events_in(data_dir: &Path, cutoff: DateTime<Utc>) -> Vec<Value> {
    reconcile_in(data_dir, cutoff)
        .iter()
        .map(Interrupted::event)
        .collect()
}

/// The helper died while the program stays open, and no newer helper took
/// its place: its run is interrupted, and the window hears it.
pub fn on_helper_exit(app: &AppHandle) {
    // Unlike the runs found cut off when the program starts, this one stopped
    // while the person may be away: it gets a notification too.
    let count = reconcile_and_emit_in(data_dir(), Utc::now(), |name, payload| {
        super::notify::on_progress(app, &payload);
        let _ = app.emit(name, payload);
    });
    if count > 0 {
        crate::labiia::helper::log_line(&format!("ai runs marked interrupted: {count}"));
    }
}

/// Whether an analysis folder holds a state that says `running`.
pub(crate) fn running_in(data_dir: &Path) -> bool {
    analysis_dirs(data_dir).into_iter().any(|(id, _)| {
        workspace::load_state_in(data_dir, &id)
            .is_some_and(|s| s.get("status").and_then(Value::as_str) == Some("running"))
    })
}

/// Whether this session asked a helper to run anything.
pub fn run_asked() -> bool {
    RUN_ASKED.load(Ordering::SeqCst)
}

/// Whether a run of this session is in progress. A `running` state left by
/// an earlier session is not one: no run was asked of a helper since the
/// program opened, and the next start marks it interrupted.
pub fn any_running() -> bool {
    RUN_ASKED.load(Ordering::SeqCst) && running_in(data_dir())
}

/// When the program closes: pauses the runs in progress and waits up to 5 s
/// for them to save. Returns the ids paused.
pub async fn pause_all(app: &AppHandle) -> Vec<String> {
    if !RUN_ASKED.load(Ordering::SeqCst) {
        return Vec::new();
    }
    match tokio::time::timeout(PAUSE_ALL_WAIT, request(app, "ai.pauseAll", Value::Null)).await {
        Ok(Ok(reply)) => reply
            .get("paused")
            .and_then(Value::as_array)
            .map(|ids| {
                ids.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default(),
        _ => Vec::new(),
    }
}

/// Where the packaged skill is: found like the lexical resources (beside
/// the installed program's resources or, in development builds, in the
/// repository), so both always come from the same place. A place whose
/// `ai/` lacks the skill falls through to the next one.
fn skill_source(app: &AppHandle, spec: &Value) -> Option<PathBuf> {
    crate::labiia::helper::resource_folder(app, &skill_folder(spec))
}

/// The skill of the analysis's method, in the analysis's language. An analysis
/// without a language is in Portuguese, the language the methods were written in.
fn skill_folder(spec: &Value) -> String {
    let quick = spec.pointer("/atr/depth").and_then(Value::as_str) == Some("rapida");
    let folder = match spec.get("kind").and_then(Value::as_str) {
        Some("tf") => GROUNDED_SKILL_FOLDER,
        Some("ad") => DISCOURSE_SKILL_FOLDER,
        _ if quick => QUICK_SKILL_FOLDER,
        _ => SKILL_FOLDER,
    };
    match spec.get("language").and_then(Value::as_str) {
        Some(lang @ ("es" | "en")) => format!("{folder}-{lang}"),
        _ => folder.to_string(),
    }
}

fn id_params(id: &str) -> Result<Value, String> {
    workspace::dir_in(data_dir(), id)?;
    Ok(json!({ "id": id }))
}

/// Prepares the folder and starts the run in the helper, which answers at
/// once; progress arrives as `ai-run-progress` events. A refused start
/// (too many runs in progress) leaves no folder behind.
#[tauri::command]
pub async fn ai_run_start(
    app: AppHandle,
    spec: Value,
    manifest: Value,
    files: Vec<CorpusFile>,
) -> Result<(), String> {
    let skill = skill_source(&app, &spec);
    let prepared = spec.clone();
    let id = tauri::async_runtime::spawn_blocking(move || {
        prepare_in(data_dir(), &prepared, &manifest, &files, skill.as_deref())
    })
    .await
    .map_err(|_| "io-error".to_string())??;
    RUN_ASKED.store(true, Ordering::SeqCst);
    if let Err(error) = request(&app, "ai.run", spec).await {
        let _ = workspace::delete_in(data_dir(), &id);
        return Err(error);
    }
    Ok(())
}

#[tauri::command]
pub async fn ai_run_pause(app: AppHandle, id: String) -> Result<(), String> {
    request(&app, "ai.pause", id_params(&id)?).await.map(|_| ())
}

#[tauri::command]
pub async fn ai_run_resume(app: AppHandle, id: String) -> Result<(), String> {
    let params = id_params(&id)?;
    RUN_ASKED.store(true, Ordering::SeqCst);
    request(&app, "ai.resume", params).await.map(|_| ())
}

#[tauri::command]
pub async fn ai_run_cancel(app: AppHandle, id: String) -> Result<(), String> {
    let params = id_params(&id)?;
    RUN_ASKED.store(true, Ordering::SeqCst);
    request(&app, "ai.cancel", params).await.map(|_| ())
}

#[tauri::command]
pub async fn ai_run_list(app: AppHandle, project_id: String) -> Result<Vec<RunSummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // No helper started in this session yet, so none is running a run.
        if !RECONCILED.swap(true, Ordering::SeqCst) {
            sweep_once();
            report_interrupted(&app, Utc::now());
        }
        list_in(data_dir(), &project_id)
    })
    .await
    .map_err(|_| "io-error".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(project: &str, created: &str) -> Value {
        json!({ "projectId": project, "createdAt": created, "service": "openai", "model": "m", "question": "Q?" })
    }

    fn state(status: &str) -> Value {
        json!({
            "version": 1,
            "spec": { "id": "x", "kind": "ac" },
            "status": status,
            "main": { "turns": [], "segment": 1, "idle": 0, "calls": 3, "filesWritten": ["a.md", "b.md"] },
            "calls": 4,
            "updatedAt": "2026-12-05T10:00:00Z"
        })
    }

    fn atr_spec(id: &str) -> Value {
        json!({ "id": id, "kind": "atr", "anonymize": true, "main": { "service": "openai", "model": "m", "effort": "high" } })
    }

    fn skill_fixture(root: &Path) -> PathBuf {
        let skill = root.join("skill-fonte");
        std::fs::create_dir_all(skill.join("referencias")).unwrap();
        std::fs::write(skill.join("SKILL.md"), "# skill").unwrap();
        std::fs::write(skill.join("referencias/fases.md"), "F0").unwrap();
        std::fs::write(skill.join(".DS_Store"), "x").unwrap();
        skill
    }

    #[test]
    fn running_state_without_a_live_run_becomes_interrupted() {
        let root = tempfile::tempdir().unwrap();
        for (id, status) in [("a1", "running"), ("a2", "paused"), ("a3", "done")] {
            workspace::create_in(root.path(), id, AnalysisKind::Ac, &manifest("p", "t")).unwrap();
            workspace::save_state_in(root.path(), id, &state(status)).unwrap();
        }
        workspace::create_in(root.path(), "a4", AnalysisKind::Ac, &manifest("p", "t")).unwrap();
        let ids = |v: Vec<Interrupted>| v.into_iter().map(|i| i.id).collect::<Vec<_>>();
        assert_eq!(ids(reconcile_in(root.path(), Utc::now())), ["a1"]);
        let a1 = workspace::load_state_in(root.path(), "a1").unwrap();
        assert_eq!(a1["status"], "interrupted");
        // The last step stays, so the run resumes from it.
        assert_eq!(a1["main"], state("running")["main"]);
        assert_eq!(a1["calls"], 4);
        assert_eq!(
            workspace::load_state_in(root.path(), "a2").unwrap()["status"],
            "paused"
        );
        assert_eq!(
            workspace::load_state_in(root.path(), "a3").unwrap()["status"],
            "done"
        );
        assert!(workspace::load_state_in(root.path(), "a4").is_none());
        // A second pass finds nothing to change.
        assert!(reconcile_in(root.path(), Utc::now()).is_empty());
    }

    #[test]
    fn runs_helper_exit_marks_cut_off_runs_and_reports_them() {
        let root = tempfile::tempdir().unwrap();
        for id in ["e1", "e2"] {
            workspace::create_in(root.path(), id, AnalysisKind::Ac, &manifest("p", "t")).unwrap();
        }
        workspace::save_state_in(root.path(), "e1", &state("running")).unwrap();
        // Saved after the helper died: a run of a newer helper, left alone.
        let cutoff = Utc::now();
        let mut newer = state("running");
        newer["updatedAt"] = json!((cutoff + chrono::Duration::seconds(1)).to_rfc3339());
        workspace::save_state_in(root.path(), "e2", &newer).unwrap();

        let mut sent = Vec::new();
        let count = reconcile_and_emit_in(root.path(), cutoff, |name, payload| {
            sent.push((name.to_string(), payload))
        });
        assert_eq!(count, 1);
        assert_eq!(
            sent,
            [(
                "ai-run-progress".to_string(),
                json!({ "id": "e1", "status": "interrupted", "calls": 4, "files": 2 })
            )]
        );
        let events: Vec<Value> = sent.into_iter().map(|(_, p)| p).collect();
        assert_eq!(
            workspace::load_state_in(root.path(), "e1").unwrap()["status"],
            "interrupted"
        );
        assert_eq!(
            workspace::load_state_in(root.path(), "e2").unwrap()["status"],
            "running"
        );
        // The event carries numbers only: nothing of the conversation.
        assert!(!events[0].to_string().contains("turns"));
    }

    #[test]
    fn runs_sweep_removes_leftovers_of_other_sessions_only() {
        let root = tempfile::tempdir().unwrap();
        workspace::create_in(root.path(), "k1", AnalysisKind::Ac, &manifest("p", "t")).unwrap();
        let dir = root.path().join("ia-analises/k1");
        for name in [
            "estado.json.111-1.tmp",
            "estado.json.222-7.tmp",
            "estado.json.tmp",
            "estado.json.x",
        ] {
            std::fs::write(dir.join(name), "{").unwrap();
        }
        workspace::save_state_in(root.path(), "k1", &state("paused")).unwrap();
        for id in ["velho", "agora"] {
            std::fs::create_dir_all(
                root.path()
                    .join(format!("ia-analises/.preparando-{id}/corpus")),
            )
            .unwrap();
        }
        let removed = sweep_in(root.path(), 222, &["agora".to_string()]);
        assert_eq!(removed, 3);
        let left: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with("estado.json"))
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect();
        // This process's own temporary file, the state and a name that is not a temporary file stay.
        assert_eq!(
            left,
            ["estado.json", "estado.json.222-7.tmp", "estado.json.x"]
        );
        assert!(!root.path().join("ia-analises/.preparando-velho").exists());
        assert!(root.path().join("ia-analises/.preparando-agora").exists());
        assert_eq!(
            workspace::load_state_in(root.path(), "k1").unwrap()["status"],
            "paused"
        );
    }

    #[test]
    fn runs_failed_state_save_leaves_no_temporary_file() {
        let root = tempfile::tempdir().unwrap();
        workspace::create_in(root.path(), "f1", AnalysisKind::Ac, &manifest("p", "t")).unwrap();
        let dir = root.path().join("ia-analises/f1");
        // The state's place is taken by a folder: the rename fails.
        std::fs::create_dir_all(dir.join("estado.json/x")).unwrap();
        assert!(workspace::save_state_in(root.path(), "f1", &state("running")).is_err());
        let temps = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| workspace::is_state_temp(&e.file_name().to_string_lossy()))
            .count();
        assert_eq!(temps, 0);
    }

    #[test]
    fn runs_running_state_on_disk_is_found() {
        let root = tempfile::tempdir().unwrap();
        assert!(!running_in(root.path()));
        workspace::create_in(root.path(), "g1", AnalysisKind::Ac, &manifest("p", "t")).unwrap();
        workspace::save_state_in(root.path(), "g1", &state("paused")).unwrap();
        assert!(!running_in(root.path()));
        workspace::create_in(root.path(), "g2", AnalysisKind::Ac, &manifest("p", "t")).unwrap();
        workspace::save_state_in(root.path(), "g2", &state("running")).unwrap();
        assert!(running_in(root.path()));
    }

    #[test]
    fn runs_damaged_state_lists_as_unreadable() {
        let root = tempfile::tempdir().unwrap();
        workspace::create_in(root.path(), "d1", AnalysisKind::Ac, &manifest("p", "t")).unwrap();
        std::fs::write(root.path().join("ia-analises/d1/estado.json"), "{ quebrado").unwrap();
        assert_eq!(
            list_in(root.path(), "p")[0].status.as_deref(),
            Some("unreadable")
        );
    }

    #[test]
    fn runs_start_builds_under_a_temporary_name_and_refuses_an_existing_id() {
        let root = tempfile::tempdir().unwrap();
        let p = json!({ "projectId": "p" });
        // A half-built folder left by a killed program is neither listed nor in the way,
        // even with a manifest of the project.
        std::fs::create_dir_all(root.path().join("ia-analises/.preparando-s1/corpus")).unwrap();
        std::fs::write(
            root.path()
                .join("ia-analises/.preparando-s1/labiia-manifesto.json"),
            r#"{"projectId":"p"}"#,
        )
        .unwrap();
        assert!(list_in(root.path(), "p").is_empty());
        prepare_in(
            root.path(),
            &json!({ "id": "s1", "kind": "ac" }),
            &p,
            &[],
            None,
        )
        .unwrap();
        assert!(root
            .path()
            .join("ia-analises/s1/labiia-manifesto.json")
            .is_file());
        assert!(!root.path().join("ia-analises/.preparando-s1").exists());
        assert_eq!(
            prepare_in(
                root.path(),
                &json!({ "id": "s1", "kind": "ac" }),
                &p,
                &[],
                None
            )
            .unwrap_err(),
            "already-exists"
        );
    }

    #[cfg(unix)]
    #[test]
    fn runs_unreadable_skill_folder_fails_the_start() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let skill = skill_fixture(root.path());
        let locked = skill.join("referencias");
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        if std::fs::read_dir(&locked).is_ok() {
            // Running as a user that reads anything: nothing to check.
            return;
        }
        let got = prepare_in(
            root.path(),
            &atr_spec("u1"),
            &json!({ "projectId": "p" }),
            &[],
            Some(&skill),
        );
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(got.unwrap_err(), "skill-unreadable");
        assert!(!root.path().join("ia-analises/u1").exists());
    }

    #[test]
    fn run_list_shows_only_the_given_project() {
        let root = tempfile::tempdir().unwrap();
        workspace::create_in(
            root.path(),
            "b2",
            AnalysisKind::Ac,
            &manifest("p", "2026-12-05T11:00:00Z"),
        )
        .unwrap();
        workspace::create_in(
            root.path(),
            "b1",
            AnalysisKind::Atr,
            &manifest("p", "2026-12-05T10:00:00Z"),
        )
        .unwrap();
        workspace::create_in(
            root.path(),
            "c1",
            AnalysisKind::Ac,
            &manifest("outro", "2026-12-05T09:00:00Z"),
        )
        .unwrap();
        let mut limited = state("limit");
        limited["error"] = json!({ "key": "labiia.ai.connection.limitReached", "resetsAt": "2026-12-06T03:00:00Z" });
        // What the window shows of the run goes through as saved.
        limited["detail"] = json!({ "read": { "done": 3, "total": 9 }, "activeMs": 61000 });
        workspace::save_state_in(root.path(), "b1", &limited).unwrap();
        // A folder that is not an analysis is skipped.
        std::fs::create_dir_all(root.path().join("ia-analises/.restaurando-x")).unwrap();

        let list = list_in(root.path(), "p");
        assert_eq!(
            list.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(),
            ["b1", "b2"]
        );
        assert_eq!(
            list[0],
            RunSummary {
                id: "b1".into(),
                kind: Some("atr".into()),
                status: Some("limit".into()),
                created_at: Some("2026-12-05T10:00:00Z".into()),
                service: Some("openai".into()),
                secondary_service: None,
                model: Some("m".into()),
                question: Some("Q?".into()),
                calls: 4,
                files: 2,
                resets_at: Some("2026-12-06T03:00:00Z".into()),
                error_key: Some("labiia.ai.connection.limitReached".into()),
                updated_at: Some("2026-12-05T10:00:00Z".into()),
                mode: None,
                detail: Some(json!({ "read": { "done": 3, "total": 9 }, "activeMs": 61000 })),
            }
        );
        // No run state: the status is left to the project's own record.
        assert_eq!(list[1].status, None);
        assert_eq!(list[1].calls, 0);
        let sent = serde_json::to_value(&list[1]).unwrap();
        assert!(sent.get("resetsAt").is_none());
        assert_eq!(sent["createdAt"], "2026-12-05T11:00:00Z");
        assert_eq!(list_in(root.path(), "outro").len(), 1);
        assert!(list_in(root.path(), "nenhum").is_empty());
    }

    #[test]
    fn runs_start_writes_corpus_and_skill_program_side() {
        let root = tempfile::tempdir().unwrap();
        let skill = skill_fixture(root.path());
        let files = vec![
            CorpusFile {
                path: "d1.txt".into(),
                text: "fala um".into(),
                area: FileArea::Corpus,
            },
            CorpusFile {
                path: "entrevistas/d2.txt".into(),
                text: "fala dois".into(),
                area: FileArea::Corpus,
            },
        ];
        let id = prepare_in(
            root.path(),
            &atr_spec("r1"),
            &json!({ "projectId": "p" }),
            &files,
            Some(&skill),
        )
        .unwrap();
        assert_eq!(id, "r1");
        let dir = root.path().join("ia-analises/r1");
        assert_eq!(
            std::fs::read_to_string(dir.join("corpus/d1.txt")).unwrap(),
            "fala um"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("corpus/entrevistas/d2.txt")).unwrap(),
            "fala dois"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("skill/SKILL.md")).unwrap(),
            "# skill"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("skill/referencias/fases.md")).unwrap(),
            "F0"
        );
        assert!(!dir.join("skill/.DS_Store").exists());
        let manifest: Value =
            serde_json::from_slice(&std::fs::read(dir.join("labiia-manifesto.json")).unwrap())
                .unwrap();
        assert_eq!(manifest["kind"], "atr");
        assert_eq!(manifest["anonymize"], true);
        // The model still cannot write there.
        assert_eq!(
            workspace::write_file_in(root.path(), "r1", "corpus/d1.txt", "x").unwrap_err(),
            "read-only"
        );
    }

    /// The packaged skill in the repository, where development builds find it.
    fn packaged_skill() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("resources")
            .join(SKILL_FOLDER)
    }

    // The analysis follows the method in its own language; one created
    // before the translations has none and stays in Portuguese.
    #[test]
    fn skill_folder_follows_the_method_and_the_language_of_the_analysis() {
        for (spec, folder) in [
            (json!({}), SKILL_FOLDER.to_string()),
            (json!({ "language": "fr" }), SKILL_FOLDER.to_string()),
            (json!({ "language": "es" }), format!("{SKILL_FOLDER}-es")),
            (json!({ "language": "en" }), format!("{SKILL_FOLDER}-en")),
            (json!({ "atr": { "depth": "aprofundada" } }), SKILL_FOLDER.to_string()),
            (json!({ "atr": { "depth": "rapida" } }), QUICK_SKILL_FOLDER.to_string()),
            (json!({ "atr": { "depth": "rapida" }, "language": "es" }), format!("{QUICK_SKILL_FOLDER}-es")),
            (json!({ "atr": { "depth": "rapida" }, "language": "en" }), format!("{QUICK_SKILL_FOLDER}-en")),
            (json!({ "kind": "tf", "tf": { "depth": "essencial" } }), GROUNDED_SKILL_FOLDER.to_string()),
            (json!({ "kind": "tf", "language": "es" }), format!("{GROUNDED_SKILL_FOLDER}-es")),
            (json!({ "kind": "tf", "language": "en" }), format!("{GROUNDED_SKILL_FOLDER}-en")),
            (json!({ "kind": "ad" }), DISCOURSE_SKILL_FOLDER.to_string()),
            (json!({ "kind": "ad", "language": "es" }), format!("{DISCOURSE_SKILL_FOLDER}-es")),
            (json!({ "kind": "ad", "language": "en" }), format!("{DISCOURSE_SKILL_FOLDER}-en")),
        ] {
            assert_eq!(skill_folder(&spec), folder);
            let skill = Path::new(env!("CARGO_MANIFEST_DIR")).join("../resources").join(&folder);
            assert!(skill.join("SKILL.md").is_file(), "{folder}");
        }
    }

    // The skill is followed as written: every file of the packaged copy
    // reaches the analysis, byte for byte, line ends included.
    #[test]
    fn skill_copy_folder_is_copied_whole_and_byte_identical() {
        let source = packaged_skill();
        assert!(source.join("SKILL.md").is_file(), "packaged skill missing");
        let skill_md = std::fs::read(source.join("SKILL.md")).unwrap();
        // The repository keeps the skill's own line ends (.gitattributes -text).
        assert!(!skill_md.windows(2).any(|w| w == b"\r\n"));
        assert!(std::fs::read_to_string(source.join("VERSAO.txt"))
            .unwrap()
            .contains("3fb9a8984ad2d75e24e50fe1e076c0eb24a7fef9"));

        let root = tempfile::tempdir().unwrap();
        prepare_in(
            root.path(),
            &atr_spec("k1"),
            &json!({ "projectId": "p" }),
            &[],
            Some(&source),
        )
        .unwrap();
        let copy = root.path().join("ia-analises/k1/skill");
        let mut expected = Vec::new();
        walk_files(&source, &source, &mut expected).unwrap();
        let mut got = Vec::new();
        walk_files(&copy, &copy, &mut got).unwrap();
        let names = |v: &[(String, PathBuf)]| {
            v.iter()
                .map(|(n, _)| n.clone())
                .collect::<std::collections::BTreeSet<_>>()
        };
        assert_eq!(names(&got), names(&expected));
        for required in [
            "SKILL.md",
            "LICENSE",
            "VERSAO.txt",
            "scripts/aptidao/microcorpus.txt",
            "templates/fase-6-relatorio/relatorio-final.md",
        ] {
            assert!(names(&expected).contains(required), "{required}");
        }
        for (rel, path) in &expected {
            assert_eq!(
                std::fs::read(path).unwrap(),
                std::fs::read(copy.join(rel)).unwrap(),
                "{rel}"
            );
        }
    }

    // The researcher's context attachment is not data: it goes to
    // `contexto/`, never into the corpus the skill inventories.
    #[test]
    fn runs_context_attachment_goes_outside_the_corpus() {
        let root = tempfile::tempdir().unwrap();
        let files: Vec<CorpusFile> = serde_json::from_value(json!([
            { "path": "D001.txt", "text": "fala" },
            { "path": "roteiro.txt", "text": "perguntas", "area": "contexto" }
        ]))
        .unwrap();
        prepare_in(
            root.path(),
            &json!({ "id": "x1", "kind": "ac" }),
            &json!({ "projectId": "p" }),
            &files,
            None,
        )
        .unwrap();
        let dir = root.path().join("ia-analises/x1");
        assert_eq!(
            std::fs::read_to_string(dir.join("contexto/roteiro.txt")).unwrap(),
            "perguntas"
        );
        assert!(dir.join("corpus/D001.txt").is_file());
        assert!(!dir.join("corpus/roteiro.txt").exists());
        let bad: Vec<CorpusFile> = serde_json::from_value(
            json!([{ "path": "../x.txt", "text": "x", "area": "contexto" }]),
        )
        .unwrap();
        assert!(prepare_in(
            root.path(),
            &json!({ "id": "x2", "kind": "ac" }),
            &json!({ "projectId": "p" }),
            &bad,
            None
        )
        .is_err());
        assert!(!root.path().join("ia-analises/x2").exists());
    }

    // The program's own working files go to `programa/`, out of the
    // model's reach for writing.
    #[test]
    fn runs_program_files_go_to_the_program_folder() {
        let root = tempfile::tempdir().unwrap();
        let files: Vec<CorpusFile> = serde_json::from_value(json!([
            { "path": "U.txt", "text": "[U1]\nfala" },
            { "path": "unidades.jsonl", "text": "{}\n", "area": "programa" }
        ]))
        .unwrap();
        prepare_in(
            root.path(),
            &json!({ "id": "y1", "kind": "ac" }),
            &json!({ "projectId": "p" }),
            &files,
            None,
        )
        .unwrap();
        let dir = root.path().join("ia-analises/y1");
        assert_eq!(std::fs::read_to_string(dir.join("programa/unidades.jsonl")).unwrap(), "{}\n");
        assert!(!dir.join("unidades.jsonl").exists());
        assert!(!dir.join("corpus/unidades.jsonl").exists());
    }

    #[test]
    fn runs_grounded_theory_and_discourse_take_their_method_along_and_say_how_deep_they_go() {
        let root = tempfile::tempdir().unwrap();
        for (kind, choice, mode) in [
            ("tf", json!({ "projectId": "p", "vertente": "classica", "depth": "aprofundada" }), "aprofundada"),
            ("ad", json!({ "projectId": "p", "leitura": "intensiva" }), "intensiva"),
        ] {
            let spec = json!({ "id": kind, "kind": kind });
            assert_eq!(prepare_in(root.path(), &spec, &choice, &[], None).unwrap_err(), "skill-missing");
            let skill = Path::new(env!("CARGO_MANIFEST_DIR")).join("../resources").join(skill_folder(&spec));
            prepare_in(root.path(), &spec, &choice, &[], Some(&skill)).unwrap();
            assert!(root.path().join("ia-analises").join(kind).join("skill/SKILL.md").is_file());
            let listed = list_in(root.path(), "p");
            let run = listed.iter().find(|r| r.id == kind).unwrap();
            assert_eq!((run.kind.as_deref(), run.mode.as_deref()), (Some(kind), Some(mode)));
        }
    }

    #[test]
    fn runs_atr_start_without_the_skill_fails_with_a_short_code_and_leaves_nothing() {
        let root = tempfile::tempdir().unwrap();
        let empty = root.path().join("vazia");
        std::fs::create_dir_all(&empty).unwrap();
        let p = json!({ "projectId": "p" });
        for skill in [
            None,
            Some(empty.as_path()),
            Some(root.path().join("nao-existe").as_path()),
        ] {
            assert_eq!(
                prepare_in(root.path(), &atr_spec("r1"), &p, &[], skill).unwrap_err(),
                "skill-missing"
            );
        }
        assert!(!root.path().join("ia-analises/r1").exists());
        // A content analysis needs no skill.
        let ac = json!({ "id": "r2", "kind": "ac" });
        prepare_in(root.path(), &ac, &p, &[], None).unwrap();
        let manifest: Value = serde_json::from_slice(
            &std::fs::read(root.path().join("ia-analises/r2/labiia-manifesto.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(manifest["anonymize"], false);
    }

    #[test]
    fn runs_corpus_names_are_checked_and_a_bad_one_leaves_no_folder() {
        let root = tempfile::tempdir().unwrap();
        let p = json!({ "projectId": "p" });
        for bad in [
            "../fora.txt",
            "/x.txt",
            "C:/x.txt",
            "a\\b.txt",
            "NUL.txt",
            "a/../b.txt",
            "",
        ] {
            let files = vec![CorpusFile {
                path: bad.into(),
                text: "x".into(),
                area: FileArea::Corpus,
            }];
            assert!(
                prepare_in(
                    root.path(),
                    &json!({ "id": "r3", "kind": "ac" }),
                    &p,
                    &files,
                    None
                )
                .is_err(),
                "{bad:?}"
            );
            assert!(!root.path().join("ia-analises/r3").exists(), "{bad:?}");
            assert!(
                !root.path().join("ia-analises/.preparando-r3").exists(),
                "{bad:?}"
            );
        }
        assert!(!root.path().join("ia-analises/fora.txt").exists());
        assert_eq!(
            prepare_in(
                root.path(),
                &json!({ "id": "../r", "kind": "ac" }),
                &p,
                &[],
                None
            )
            .unwrap_err(),
            "invalid-id"
        );
        assert_eq!(
            prepare_in(
                root.path(),
                &json!({ "id": "r4", "kind": "x" }),
                &p,
                &[],
                None
            )
            .unwrap_err(),
            "invalid-run-spec"
        );
        assert_eq!(
            prepare_in(
                root.path(),
                &json!({ "id": "r4", "kind": "ac" }),
                &json!({}),
                &[],
                None
            )
            .unwrap_err(),
            "invalid-manifest"
        );
    }

    #[test]
    fn runs_program_writer_stays_inside_its_part_of_the_folder() {
        let root = tempfile::tempdir().unwrap();
        workspace::create_in(
            root.path(),
            "w1",
            AnalysisKind::Ac,
            &json!({ "projectId": "p" }),
        )
        .unwrap();
        let dir = workspace::dir_in(root.path(), "w1").unwrap();
        let write = |area, rel: &str| workspace::write_program_file_at(&dir, area, rel, b"x");
        assert!(write(ProgramArea::Skill, "a/b.md").is_ok());
        assert!(root.path().join("ia-analises/w1/skill/a/b.md").exists());
        assert_eq!(
            write(ProgramArea::Corpus, "../estado.json").unwrap_err(),
            "invalid-path"
        );
        assert!(write(ProgramArea::Corpus, "com1.txt").is_err());
        let big = vec![b'a'; (workspace::MAX_READ_ALL_BYTES + 1) as usize];
        assert_eq!(
            workspace::write_program_file_at(&dir, ProgramArea::Corpus, "grande.txt", &big)
                .unwrap_err(),
            "too-large"
        );
        assert!(write(ProgramArea::Corpus, "x.txt").is_ok());
        assert_eq!(
            workspace::write_program_file_at(
                &root.path().join("ia-analises/nao-existe"),
                ProgramArea::Corpus,
                "x.txt",
                b"x"
            )
            .unwrap_err(),
            "not-found"
        );
    }
}
