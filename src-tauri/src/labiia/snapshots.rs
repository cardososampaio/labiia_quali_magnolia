//! Restore points: copies of the project file the researcher can go back to.
//!
//! They live in `<project>.restauracao/` beside the project, so they move and
//! are backed up with it. When Windows or an antivirus won't let that folder
//! be written, they go to the program's data folder, and the interface says
//! so. A point is a whole `.qdpx`: all of the research material, unmasked.
//!
//! The date and the kind of a point are in its file name, so the list
//! survives a lost index; only the labels are kept in `indice.json`.
//!
//! The program takes an automatic point before changing many things at once:
//! at most one every ten minutes, keeping the five newest. Points made by the
//! researcher are deleted only by them.

use crate::i18n::{t, t_with};
use chrono::{DateTime, FixedOffset, Local, TimeDelta};
use magnolia_core::qdpx::{archive::read_entry, checkout, format};
use magnolia_core::util::replace_file;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const FOLDER_SUFFIX: &str = ".restauracao";
const DATA_SUBFOLDER: &str = "restauracao";
const INDEX: &str = "indice.json";
const STAMP: &str = "%Y-%m-%d_%H-%M-%S%.3f%z";
const AUTOMATIC_KEPT: usize = 5;
const AUTOMATIC_EVERY: TimeDelta = TimeDelta::minutes(10);

/// Where a point is, the first part of its id.
const BESIDE: &str = "beside";
const IN_DATA: &str = "data";

/// One change to the folders at a time: two windows, or a bulk change that
/// starts while a point is being made, must not write the index over each other.
static BUSY: Mutex<()> = Mutex::new(());

/// The two folders a project's points can be in.
#[derive(Clone)]
struct Folders {
    beside: PathBuf,
    data: PathBuf,
}

impl Folders {
    fn of(project: &Path, data_dir: &Path) -> Folders {
        let stem = project.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let beside = project.with_file_name(format!("{stem}{FOLDER_SUFFIX}"));
        // Projects of the same name in different folders share nothing.
        let data = data_dir.join(DATA_SUBFOLDER).join(format!("{stem}-{:08x}", path_hash(project)));
        Folders { beside, data }
    }

    fn all(&self) -> [(&'static str, &Path); 2] {
        [(BESIDE, &self.beside), (IN_DATA, &self.data)]
    }
}

/// FNV-1a of the project's path: the same in every version of the program.
/// Windows and macOS don't tell capitals apart in paths.
fn path_hash(path: &Path) -> u32 {
    path.to_string_lossy()
        .to_lowercase()
        .bytes()
        .fold(0x811c_9dc5_u32, |h, b| (h ^ u32::from(b)).wrapping_mul(0x0100_0193))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub id: String,
    pub at: String,
    pub label: String,
    pub automatic: bool,
    pub size: u64,
    pub in_data_folder: bool,
    #[serde(skip)]
    time: DateTime<FixedOffset>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    pub points: Vec<Point>,
    /// The folder beside the project.
    pub folder: String,
    /// The folder used when that one can't be written.
    pub data_folder: String,
}

#[derive(Debug)]
pub enum Problem {
    /// No project file yet: there is nothing to copy.
    NeverSaved,
    Missing,
    Newer,
    InUse(String),
    OtherProject,
    Io(String),
}

impl Problem {
    fn message(&self) -> String {
        match self {
            Problem::NeverSaved => t("labiia.snapshots.neverSaved"),
            Problem::Missing => t("labiia.snapshots.missing"),
            Problem::Newer => t("labiia.snapshots.newer"),
            Problem::InUse(name) => t_with("labiia.snapshots.inUse", &[("name", name)]),
            Problem::OtherProject => t("labiia.snapshots.otherProject"),
            Problem::Io(detail) => t_with("labiia.snapshots.ioFailed", &[("detail", detail)]),
        }
    }
}

fn io(e: std::io::Error) -> Problem {
    Problem::Io(e.to_string())
}

// ── Names and the index ───────────────────────────────────────────────

fn file_name(at: DateTime<FixedOffset>, automatic: bool) -> String {
    format!("{}_{}.qdpx", at.format(STAMP), if automatic { "auto" } else { "manual" })
}

/// The date and kind a file name says, or nothing for a file that isn't a
/// point (someone's own copy left in the folder is never listed or deleted).
fn parse_name(name: &str) -> Option<(DateTime<FixedOffset>, bool)> {
    if name.contains(['/', '\\']) {
        return None;
    }
    let (stamp, kind) = name.strip_suffix(".qdpx")?.rsplit_once('_')?;
    let automatic = match kind {
        "auto" => true,
        "manual" => false,
        _ => return None,
    };
    Some((DateTime::parse_from_str(stamp, STAMP).ok()?, automatic))
}

#[derive(Serialize, Deserialize, Clone)]
struct IndexEntry {
    at: String,
    automatic: bool,
    label: String,
}

fn read_index(folder: &Path) -> BTreeMap<String, IndexEntry> {
    std::fs::read(folder.join(INDEX))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| serde_json::from_value(v.get("points")?.clone()).ok())
        .unwrap_or_default()
}

/// The index only adds labels, so failing to write it loses nothing else.
fn write_index(folder: &Path, points: &BTreeMap<String, IndexEntry>) {
    let path = folder.join(INDEX);
    let written = if points.is_empty() {
        std::fs::remove_file(&path)
    } else {
        let tmp = folder.join("indice.json.tmp");
        std::fs::write(&tmp, json!({ "version": 1, "points": points }).to_string()).and_then(|()| replace_file(&tmp, &path))
    };
    if let Err(e) = written
        && e.kind() != std::io::ErrorKind::NotFound
    {
        log::warn!("the list of restore points could not be written: {e}");
    }
}

// ── Listing, creating, deleting ───────────────────────────────────────

/// Every point of the project, newest first.
fn points(folders: &Folders) -> Vec<Point> {
    let mut out = Vec::new();
    for (place, folder) in folders.all() {
        let Ok(entries) = std::fs::read_dir(folder) else { continue };
        let index = read_index(folder);
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some((time, automatic)) = parse_name(&name) else { continue };
            out.push(Point {
                id: format!("{place}/{name}"),
                at: time.to_rfc3339(),
                label: index.get(&name).map(|e| e.label.clone()).unwrap_or_default(),
                automatic,
                size: entry.metadata().map(|m| m.len()).unwrap_or(0),
                in_data_folder: place == IN_DATA,
                time,
            });
        }
    }
    out.sort_by(|a, b| b.time.cmp(&a.time).then_with(|| b.id.cmp(&a.id)));
    out
}

/// Copies the project whole into `folder`: into a temporary file first, so a
/// full disk never leaves half a project that looks like a point.
fn put(folder: &Path, project: &Path, name: &str) -> std::io::Result<u64> {
    std::fs::create_dir_all(folder)?;
    let tmp = folder.join(format!("{name}.tmp"));
    let copied = std::fs::copy(project, &tmp).and_then(|size| replace_file(&tmp, &folder.join(name)).map(|()| size));
    if copied.is_err() {
        let _ = std::fs::remove_file(&tmp);
        // Only goes when nothing else is in it.
        let _ = std::fs::remove_dir(folder);
    }
    copied
}

/// Nothing when an automatic point is not yet due. `keep` is a point that
/// pruning must leave: the one being restored.
fn create(
    folders: &Folders,
    project: &Path,
    label: &str,
    automatic: bool,
    forced: bool,
    keep: Option<&str>,
    now: DateTime<FixedOffset>,
) -> Result<Option<Point>, Problem> {
    if !project.is_file() {
        return Err(Problem::NeverSaved);
    }
    // `abs`: a clock set back must not stop the points for hours.
    if automatic && !forced && points(folders).iter().any(|p| p.automatic && (now - p.time).abs() < AUTOMATIC_EVERY) {
        return Ok(None);
    }
    let mut at = now;
    while folders.all().iter().any(|(_, f)| f.join(file_name(at, automatic)).exists()) {
        at += TimeDelta::milliseconds(1);
    }
    let name = file_name(at, automatic);
    let (place, size) = match put(&folders.beside, project, &name) {
        Ok(size) => (BESIDE, size),
        Err(beside) => {
            log::warn!("no restore point beside the project: {beside}");
            (IN_DATA, put(&folders.data, project, &name).map_err(io)?)
        }
    };
    let folder = if place == BESIDE { &folders.beside } else { &folders.data };
    let mut index = read_index(folder);
    index.retain(|file, _| folder.join(file).is_file());
    index.insert(name.clone(), IndexEntry { at: at.to_rfc3339(), automatic, label: label.to_string() });
    write_index(folder, &index);
    let id = format!("{place}/{name}");
    if automatic {
        let old: Vec<String> = points(folders)
            .into_iter()
            .filter(|p| p.automatic)
            .skip(AUTOMATIC_KEPT)
            .map(|p| p.id)
            .filter(|old| *old != id && Some(old.as_str()) != keep)
            .collect();
        if let Err(e) = delete(folders, &old) {
            log::warn!("old automatic restore points could not be removed: {}", e.message());
        }
    }
    Ok(Some(Point { id, at: at.to_rfc3339(), label: label.to_string(), automatic, size, in_data_folder: place == IN_DATA, time: at }))
}

/// The file an id names, and the folder it is in.
fn resolve<'a>(folders: &'a Folders, id: &str) -> Result<(&'a Path, String), Problem> {
    let (place, name) = id.split_once('/').ok_or(Problem::Missing)?;
    parse_name(name).ok_or(Problem::Missing)?;
    let (_, folder) = folders.all().into_iter().find(|(p, _)| *p == place).ok_or(Problem::Missing)?;
    Ok((folder, name.to_string()))
}

/// How many were deleted. All that can go do; the first failure is reported.
fn delete(folders: &Folders, ids: &[String]) -> Result<usize, Problem> {
    let mut deleted = 0;
    let mut failed = None;
    for id in ids {
        let (folder, name) = resolve(folders, id)?;
        match std::fs::remove_file(folder.join(&name)) {
            Ok(()) => deleted += 1,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => failed = failed.or(Some(io(e))),
        }
    }
    for (_, folder) in folders.all() {
        if !folder.is_dir() {
            continue;
        }
        let mut index = read_index(folder);
        let before = index.len();
        index.retain(|file, _| folder.join(file).is_file());
        if index.len() != before {
            write_index(folder, &index);
        }
        // An empty folder is not left beside the project.
        let _ = std::fs::remove_dir(folder);
    }
    failed.map_or(Ok(deleted), Err)
}

// ── Restoring ─────────────────────────────────────────────────────────

fn project_id(path: &Path) -> Option<String> {
    checkout::parse_project_id(&read_entry(path, checkout::PROJECT_ID_ENTRY)?)
}

/// The restored file keeps who has the project now, not who had it when the
/// point was made.
fn settle_lock(copy: &Path, current: Option<&checkout::CheckoutMarker>) -> std::io::Result<()> {
    let written = match current {
        Some(mine) => checkout::write_checkout_marker(copy, &mine.user_name, checkout::CheckoutAction::CheckOut { steal: true })?,
        None => match checkout::read_checkout_marker(copy) {
            Some(then) => checkout::write_checkout_marker(copy, &then.user_name, checkout::CheckoutAction::CheckIn)?,
            None => return Ok(()),
        },
    };
    if written.ok { Ok(()) } else { Err(std::io::Error::other("the project lock could not be set")) }
}

/// Puts the point in place of the project, after making a point of the
/// project as it is, which is returned. Nothing is changed when anything
/// before the last step fails.
fn restore(
    folders: &Folders,
    project: &Path,
    id: &str,
    user: Option<&str>,
    label_before: &str,
    now: DateTime<FixedOffset>,
) -> Result<Point, Problem> {
    let (folder, name) = resolve(folders, id)?;
    let source = folder.join(name);
    if !source.is_file() {
        return Err(Problem::Missing);
    }
    if !project.is_file() {
        return Err(Problem::NeverSaved);
    }
    if format::newer_format_at(project).is_some() || format::newer_format_at(&source).is_some() {
        return Err(Problem::Newer);
    }
    let marker = checkout::read_checkout_marker(project);
    if let Some(m) = marker.as_ref().filter(|m| Some(m.user_name.as_str()) != user) {
        return Err(Problem::InUse(m.user_name.clone()));
    }
    // A project deleted and another made with its name would find its points.
    if let (Some(now), Some(then)) = (project_id(project), project_id(&source))
        && now != then
    {
        return Err(Problem::OtherProject);
    }
    let tmp = project.with_extension("qdpx.labiia-restore");
    let restored = (|| {
        std::fs::copy(&source, &tmp).map_err(io)?;
        let before = create(folders, project, label_before, true, true, Some(id), now)?.ok_or(Problem::Missing)?;
        settle_lock(&tmp, marker.as_ref()).map_err(io)?;
        replace_file(&tmp, project).map_err(io)?;
        Ok(before)
    })();
    if restored.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    restored
}

// ── Commands ──────────────────────────────────────────────────────────

/// Runs `work` off the interface's thread, on the folders of a project the
/// researcher opened or saved themselves.
async fn on_project<T: Send + 'static>(
    project_path: String,
    work: impl FnOnce(&Folders, &Path) -> Result<T, Problem> + Send + 'static,
) -> Result<T, String> {
    crate::access::check_writable_project(&project_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _one_at_a_time = BUSY.lock().unwrap_or_else(|e| e.into_inner());
        let project = PathBuf::from(project_path);
        let folders = Folders::of(&project, &crate::storage::user_data_dir());
        work(&folders, &project).map_err(|p| {
            let message = p.message();
            log::warn!("restore points: {p:?}");
            message
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn now() -> DateTime<FixedOffset> {
    Local::now().fixed_offset()
}

/// Copies the project as it is on disk; the interface saves it first. Null
/// when an automatic point is not due yet.
#[tauri::command]
pub async fn labiia_snapshot_create(project_path: String, label: String, automatic: bool) -> Result<Option<Point>, String> {
    on_project(project_path, move |folders, project| create(folders, project, label.trim(), automatic, false, None, now())).await
}

#[tauri::command]
pub async fn labiia_snapshot_list(project_path: String) -> Result<Listing, String> {
    on_project(project_path, |folders, _| {
        Ok(Listing {
            points: points(folders),
            folder: folders.beside.to_string_lossy().into_owned(),
            data_folder: folders.data.to_string_lossy().into_owned(),
        })
    })
    .await
}

#[tauri::command]
pub async fn labiia_snapshot_delete(project_path: String, ids: Vec<String>) -> Result<usize, String> {
    on_project(project_path, move |folders, _| delete(folders, &ids)).await
}

/// The interface then opens the project again. Returns the point made of the
/// project as it was.
#[tauri::command]
pub async fn labiia_snapshot_restore(
    project_path: String,
    id: String,
    user_name: Option<String>,
    label_before: String,
) -> Result<Point, String> {
    on_project(project_path, move |folders, project| {
        let user = user_name.as_deref().map(str::trim).filter(|u| !u.is_empty());
        let before = restore(folders, project, &id, user, &label_before, now())?;
        // Closing without saving must not undo a restore with an older copy.
        crate::labiia::last_saved::forget();
        Ok(before)
    })
    .await
}

/// Opens the folder of the points in Explorer or Finder.
#[tauri::command]
pub async fn labiia_snapshot_open_folder(app: tauri::AppHandle, project_path: String, in_data_folder: bool) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let folder = on_project(project_path, move |folders, _| {
        let folder = if in_data_folder { folders.data.clone() } else { folders.beside.clone() };
        if folder.is_dir() { Ok(folder) } else { Err(Problem::Missing) }
    })
    .await?;
    app.opener().open_path(super::package::for_others(&folder), None::<&str>).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use magnolia_core::qdpx::archive_write::AtomicZip;

    /// A project file with a lock slot and an id, like a saved one.
    fn write_project(path: &Path, content: &[u8], id: &str, holder: Option<&str>) {
        let marker = holder.map(|user_name| checkout::CheckoutMarker {
            project_id: id.into(),
            user_name: user_name.into(),
            checked_out_at: "2030-01-01T00:00:00.000Z".into(),
        });
        let mut zip = AtomicZip::create(path).unwrap();
        zip.add("project.qde", content).unwrap();
        zip.add(checkout::PROJECT_ID_ENTRY, json!({ "projectId": id }).to_string().as_bytes()).unwrap();
        zip.add_stored(checkout::LOCK_ENTRY, &checkout::lock_entry_bytes(marker.as_ref())).unwrap();
        zip.commit().unwrap();
    }

    fn content(path: &Path) -> String {
        String::from_utf8(read_entry(path, "project.qde").unwrap()).unwrap()
    }

    fn holder(path: &Path) -> Option<String> {
        checkout::read_checkout_marker(path).map(|m| m.user_name)
    }

    fn at(minutes: i64) -> DateTime<FixedOffset> {
        DateTime::parse_from_rfc3339("2030-03-10T09:00:00.000-03:00").unwrap() + TimeDelta::minutes(minutes)
    }

    struct Setup {
        _dir: tempfile::TempDir,
        project: PathBuf,
        folders: Folders,
    }

    fn setup(holder: Option<&str>) -> Setup {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("Estudo é.qdpx");
        write_project(&project, b"first", "A", holder);
        let folders = Folders::of(&project, &dir.path().join("data"));
        Setup { _dir: dir, project, folders }
    }

    fn manual(s: &Setup, label: &str, minutes: i64) -> Point {
        create(&s.folders, &s.project, label, false, false, None, at(minutes)).unwrap().unwrap()
    }

    fn automatic(s: &Setup, minutes: i64) -> Option<Point> {
        create(&s.folders, &s.project, "before", true, false, None, at(minutes)).unwrap()
    }

    #[test]
    fn a_point_is_a_whole_copy_beside_the_project_and_survives_a_lost_index() {
        let s = setup(None);
        let made = manual(&s, "before recoding", 0);
        assert!(!made.in_data_folder);
        assert!(s.folders.beside.ends_with("Estudo é.restauracao"));
        let file = s.folders.beside.join(made.id.split_once('/').unwrap().1);
        assert_eq!(std::fs::read(&file).unwrap(), std::fs::read(&s.project).unwrap());
        assert_eq!(points(&s.folders)[0].label, "before recoding");

        std::fs::remove_file(s.folders.beside.join(INDEX)).unwrap();
        std::fs::write(s.folders.beside.join("my own copy.qdpx"), "kept").unwrap();
        let listed = points(&s.folders);
        assert_eq!(listed.len(), 1, "a file that isn't a point is not listed");
        assert_eq!((listed[0].label.as_str(), listed[0].automatic, listed[0].at.as_str()), ("", false, made.at.as_str()));
    }

    #[test]
    fn automatic_points_come_at_most_every_ten_minutes_and_only_the_newest_five_stay() {
        let s = setup(None);
        let kept = manual(&s, "mine", 0);
        assert!(automatic(&s, 0).is_some(), "a manual point does not count");
        assert!(automatic(&s, 9).is_none());
        for n in 1..=7 {
            assert!(automatic(&s, n * 10).is_some());
        }
        let listed = points(&s.folders);
        let autos: Vec<&Point> = listed.iter().filter(|p| p.automatic).collect();
        assert_eq!(autos.len(), 5);
        assert_eq!(autos[0].at, at(70).to_rfc3339());
        assert_eq!(autos[4].at, at(30).to_rfc3339());
        assert!(listed.iter().any(|p| p.id == kept.id), "only the researcher deletes a manual point");
        assert_eq!(read_index(&s.folders.beside).len(), 6);
    }

    #[test]
    fn a_folder_that_cannot_be_written_sends_the_point_to_the_data_folder() {
        let s = setup(None);
        // A file where the folder would be: it can't be created.
        std::fs::write(&s.folders.beside, "in the way").unwrap();
        let made = manual(&s, "elsewhere", 0);
        assert!(made.in_data_folder);
        assert!(made.id.starts_with("data/"));
        assert_eq!(points(&s.folders)[0].label, "elsewhere");
        assert_eq!(delete(&s.folders, std::slice::from_ref(&made.id)).unwrap(), 1);
        assert!(points(&s.folders).is_empty());
        assert!(!s.folders.data.exists());
    }

    #[test]
    fn a_project_never_saved_has_nothing_to_copy() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("New.qdpx");
        let folders = Folders::of(&project, dir.path());
        assert!(matches!(create(&folders, &project, "", false, false, None, at(0)), Err(Problem::NeverSaved)));
        assert!(!folders.beside.exists());
    }

    #[test]
    fn only_points_can_be_deleted() {
        let s = setup(None);
        manual(&s, "", 0);
        for id in ["beside/../Estudo é.qdpx", "beside/indice.json", "other/x.qdpx", "Estudo é.qdpx"] {
            assert!(delete(&s.folders, &[id.to_string()]).is_err(), "{id}");
        }
        assert!(s.project.is_file());
        assert_eq!(points(&s.folders).len(), 1);
    }

    #[test]
    fn restoring_brings_the_point_back_and_keeps_the_project_as_it_was() {
        let s = setup(Some("Ana"));
        let point = manual(&s, "first", 0);
        write_project(&s.project, b"second", "A", Some("Ana"));
        let before = restore(&s.folders, &s.project, &point.id, Some("Ana"), "before restoring", at(1)).unwrap();
        assert_eq!(content(&s.project), "first");
        assert_eq!(holder(&s.project).as_deref(), Some("Ana"));
        let (folder, name) = resolve(&s.folders, &before.id).unwrap();
        assert_eq!(content(&folder.join(name)), "second");
        assert!(before.automatic);
        assert!(!s.project.with_extension("qdpx.labiia-restore").exists());
    }

    #[test]
    fn restoring_keeps_the_lock_of_now_not_of_then() {
        let s = setup(Some("Ana"));
        let point = manual(&s, "locked then", 0);
        write_project(&s.project, b"second", "A", None);
        restore(&s.folders, &s.project, &point.id, Some("Bia"), "", at(1)).unwrap();
        assert_eq!(content(&s.project), "first");
        assert_eq!(holder(&s.project), None);
    }

    #[test]
    fn restoring_the_oldest_automatic_point_does_not_prune_it_away() {
        let s = setup(None);
        let oldest = automatic(&s, 0).unwrap();
        for n in 1..5 {
            automatic(&s, n * 10).unwrap();
        }
        write_project(&s.project, b"second", "A", None);
        restore(&s.folders, &s.project, &oldest.id, None, "", at(41)).unwrap();
        assert_eq!(content(&s.project), "first");
        assert!(points(&s.folders).iter().any(|p| p.id == oldest.id));
    }

    #[test]
    fn a_restore_is_refused_without_touching_the_project() {
        let s = setup(None);
        let point = manual(&s, "", 0);
        let refused = |user: Option<&str>| {
            let before = std::fs::read(&s.project).unwrap();
            let result = restore(&s.folders, &s.project, &point.id, user, "", at(1));
            assert_eq!(std::fs::read(&s.project).unwrap(), before);
            assert_eq!(points(&s.folders).len(), 1, "no point is made for a refused restore");
            result.unwrap_err()
        };
        write_project(&s.project, b"theirs", "A", Some("Bia"));
        assert!(matches!(refused(Some("Ana")), Problem::InUse(name) if name == "Bia"));
        assert!(matches!(refused(None), Problem::InUse(_)));
        write_project(&s.project, b"another", "B", None);
        assert!(matches!(refused(Some("Ana")), Problem::OtherProject));
        let mut zip = AtomicZip::create(&s.project).unwrap();
        zip.add("project.qde", b"future").unwrap();
        zip.add("magnolia-format.json", json!({ "format": 999, "savedBy": "later" }).to_string().as_bytes()).unwrap();
        zip.commit().unwrap();
        assert!(matches!(refused(Some("Ana")), Problem::Newer));
    }

    /// `cargo test -p <app> large_project_timing -- --ignored --nocapture`
    #[test]
    #[ignore = "a measurement, not a rule"]
    fn large_project_timing() {
        let s = setup(Some("Ana"));
        // Media doesn't compress, so this is the size on disk.
        let mut seed = 0x2545_f491_4f6c_dd1d_u64;
        let noise: Vec<u8> = (0..50 * 1024 * 1024 / 8)
            .flat_map(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                seed.to_le_bytes()
            })
            .collect();
        write_project(&s.project, &noise, "A", Some("Ana"));
        let time = |what: &str, run: &mut dyn FnMut()| {
            let started = std::time::Instant::now();
            run();
            println!("{what}: {} ms", started.elapsed().as_millis());
        };
        println!("file: {} MB", std::fs::metadata(&s.project).unwrap().len() / 1024 / 1024);
        let mut made = None;
        time("create", &mut || made = Some(manual(&s, "", 0)));
        time("list", &mut || assert_eq!(points(&s.folders).len(), 1));
        let id = made.unwrap().id;
        time("restore", &mut || {
            restore(&s.folders, &s.project, &id, Some("Ana"), "", at(20)).unwrap();
        });
    }
}
