//! The project as the researcher last saved it, for "No" when closing.
//!
//! The program writes the project file by itself a moment after each edit,
//! so the file on disk is never "the last time I saved". Before the first
//! of those automatic saves, the file as it was (just opened, or last saved
//! by the researcher) is copied to the data folder. Closing without saving
//! puts that copy back; saving, opening another project or closing with
//! everything saved discards it.
//!
//! One copy is kept at a time, for the open project only. When it cannot
//! be made (a full disk, say) the automatic save still goes ahead, because
//! losing work would be worse than losing the way back, and the question on
//! closing does not offer what the program could not do.

use magnolia_core::qdpx::checkout;
use magnolia_core::util::replace_file;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

struct Kept {
    project: PathBuf,
    /// None when the file could not be copied.
    copy: Option<PathBuf>,
}

static KEPT: Mutex<Option<Kept>> = Mutex::new(None);

fn folder() -> PathBuf {
    crate::storage::user_data_dir().join("last-saved")
}

/// Before a project file is written. An automatic save keeps the file as it
/// was, unless a copy from the same saved point is already there.
pub fn before_write(path: &Path, by_the_person: bool) {
    if !by_the_person {
        keep(&folder(), path);
    }
}

/// After the researcher saved: that is the point to go back to from now on.
pub fn after_write(by_the_person: bool) {
    if by_the_person {
        forget();
    }
}

/// Another project is open, or the program is closing with nothing to undo.
pub fn forget() {
    let mut kept = KEPT.lock().unwrap();
    if let Some(Kept { copy: Some(copy), .. }) = kept.take() {
        let _ = std::fs::remove_file(copy);
    }
}

/// The program is ending. The copy holds research material, so it goes with
/// the session. After "No" it is already gone, unless the project could not
/// be put back: then it stays, as the only file with the last save.
pub fn on_exit(without_saving: bool) {
    if !without_saving {
        forget();
    }
}

/// Whether "No" can put the project back: false when its copy failed.
pub fn can_go_back() -> bool {
    KEPT.lock().unwrap().as_ref().is_none_or(|k| k.copy.is_some())
}

fn keep(folder: &Path, path: &Path) {
    let mut kept = KEPT.lock().unwrap();
    if kept.as_ref().is_some_and(|k| k.project == path) || !path.is_file() {
        return;
    }
    // Copies left by a session that ended badly are of no use to this one:
    // the project was opened as it is on disk.
    let _ = std::fs::remove_dir_all(folder);
    let copy = folder.join("project.qdpx");
    let made = std::fs::create_dir_all(folder).and_then(|()| std::fs::copy(path, &copy));
    if let Err(e) = &made {
        log::warn!("the project as last saved could not be kept: {e}");
        let _ = std::fs::remove_file(&copy);
    }
    *kept = Some(Kept { project: path.to_path_buf(), copy: made.is_ok().then_some(copy) });
}

/// Puts the project file back as the researcher last saved it. False when
/// there was nothing to do: no automatic save since, or someone else has
/// taken control of the project, whose work must not be written over.
fn go_back(path: &Path, user: Option<&str>) -> std::io::Result<bool> {
    let mut kept = KEPT.lock().unwrap();
    let Some(copy) = kept.as_ref().filter(|k| k.project == path).and_then(|k| k.copy.clone()) else {
        return Ok(false);
    };
    if checkout::read_checkout_marker(path).is_some_and(|m| Some(m.user_name.as_str()) != user) {
        return Ok(false);
    }
    // Written whole beside the project and moved into place, like a save.
    let tmp = path.with_extension("qdpx.labiia-tmp");
    let put = std::fs::copy(&copy, &tmp).and_then(|_| replace_file(&tmp, path));
    if put.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    put?;
    let _ = std::fs::remove_file(&copy);
    *kept = None;
    Ok(true)
}

/// Closing without saving. On failure the project stays as it is, with the
/// automatic saves, and the window stays open to say so.
#[tauri::command]
pub async fn labiia_back_to_last_saved(file_path: String, user_name: Option<String>) -> Result<bool, String> {
    crate::access::check_writable_project(&file_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let user = user_name.as_deref().map(str::trim).filter(|u| !u.is_empty());
        go_back(Path::new(&file_path), user).map_err(|e| {
            log::warn!("the project could not be put back as last saved: {e}");
            e.to_string()
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    // One test, in order: the kept copy is one for the whole program.
    #[test]
    fn closing_without_saving_returns_to_the_last_save_by_the_person() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("last-saved");
        let project = dir.path().join("Projeto é.qdpx");
        let read = || std::fs::read_to_string(&project).unwrap();
        std::fs::write(&project, "as opened").unwrap();

        // Several automatic saves: the point is still the opening.
        keep(&folder, &project);
        std::fs::write(&project, "automatic 1").unwrap();
        keep(&folder, &project);
        std::fs::write(&project, "automatic 2").unwrap();
        assert!(can_go_back());
        assert!(go_back(&project, None).unwrap());
        assert_eq!(read(), "as opened");
        assert!(!go_back(&project, None).unwrap(), "nothing left to undo");

        // A save by the person moves the point.
        keep(&folder, &project);
        std::fs::write(&project, "saved by the person").unwrap();
        after_write(true);
        keep(&folder, &project);
        std::fs::write(&project, "automatic 3").unwrap();
        assert!(go_back(&project, None).unwrap());
        assert_eq!(read(), "saved by the person");

        // Another project's copy is never put over this one.
        let other = dir.path().join("Outro.qdpx");
        std::fs::write(&other, "other").unwrap();
        keep(&folder, &other);
        assert!(!go_back(&project, None).unwrap());
        assert_eq!(read(), "saved by the person");

        // Ending the program leaves no copy of the project behind, except
        // when "No" could not put it back.
        let copy = folder.join("project.qdpx");
        on_exit(true);
        assert!(copy.is_file());
        on_exit(false);
        assert!(!copy.exists());

        // A copy that failed: the question must not offer to go back.
        forget();
        let blocked = dir.path().join("a file, not a folder");
        std::fs::write(&blocked, "").unwrap();
        keep(&blocked.join("last-saved"), &project);
        assert!(!can_go_back());
        assert!(!go_back(&project, None).unwrap());
        assert_eq!(read(), "saved by the person");
        forget();
        assert!(can_go_back());
    }
}
