//! What changes when the program comes from the Microsoft Store (an MSIX
//! package). Every answer is "no" or "nothing" in the other versions.
//!
//! - The program's folder is closed to other programs and its name changes
//!   with each version. Windows gives it a fixed name they can start, an
//!   *execution alias* (scripts/msix/AppxManifest.xml).
//! - What the program creates in AppData goes to a private folder that other
//!   programs do not see there. A file that already existed is changed where
//!   it is, unless it is replaced by another.

use std::path::{Path, PathBuf};

/// The package's family name: it tells packages apart and stays the same
/// between versions.
#[cfg(windows)]
fn family() -> Option<&'static str> {
    use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS};
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFamilyName;
    use windows::core::PWSTR;
    static FAMILY: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    FAMILY
        .get_or_init(|| {
            let mut len = 0u32;
            // The first call only asks for the size; outside a package it says so.
            if unsafe { GetCurrentPackageFamilyName(&mut len, None) } != ERROR_INSUFFICIENT_BUFFER {
                return None;
            }
            let mut name = vec![0u16; len as usize];
            if unsafe { GetCurrentPackageFamilyName(&mut len, Some(PWSTR(name.as_mut_ptr()))) } != ERROR_SUCCESS {
                return None;
            }
            let end = name.iter().position(|c| *c == 0).unwrap_or(name.len());
            Some(String::from_utf16_lossy(&name[..end]))
        })
        .as_deref()
}

#[cfg(not(windows))]
fn family() -> Option<&'static str> {
    None
}

pub fn packaged() -> bool {
    family().is_some()
}

/// Whether Windows has an execution alias at `path`. It is a link only
/// Windows can follow, so asking whether the file exists says no.
pub fn is_alias(path: &Path) -> bool {
    cfg!(windows) && std::fs::symlink_metadata(path).is_ok()
}

/// The name other programs start this one by, in the Store's version. The
/// person can turn it off in Windows, and then there is none.
pub fn alias() -> Option<PathBuf> {
    let apps = dirs::data_local_dir()?.join("Microsoft").join("WindowsApps");
    // The copy in the package's own folder cannot belong to another program.
    [apps.join(family()?), apps].into_iter().map(|d| d.join("labiia_quali.exe")).find(|p| is_alias(p))
}

/// Whether what the program creates at `path` would be private to it.
pub fn hides(path: &Path) -> bool {
    packaged() && under(path, &[dirs::data_local_dir(), dirs::config_dir()])
}

fn under(path: &Path, folders: &[Option<PathBuf>]) -> bool {
    let lower = |p: &Path| PathBuf::from(p.to_string_lossy().to_lowercase());
    folders.iter().flatten().any(|f| lower(path).starts_with(lower(f)))
}

/// Whether the file at `path` is one other programs see: it exists, and not
/// only in the private folder.
pub fn shared(path: &Path) -> bool {
    match (std::fs::canonicalize(path), family()) {
        (Ok(real), Some(name)) => !in_private_folder(&real, name),
        (real, _) => real.is_ok(),
    }
}

fn in_private_folder(real: &Path, family: &str) -> bool {
    real.to_string_lossy().to_lowercase().contains(&format!("\\packages\\{}\\localcache\\", family.to_lowercase()))
}

/// `path` as other programs, such as Explorer, have to be told it.
pub fn for_others(path: &Path) -> String {
    if packaged() { super::mcp_setup::real_path(path) } else { path.display().to_string() }
}

/// `labiia_quali.exe --agent-steps`: the connector of an analysis's steps,
/// started by Claude Code or Antigravity. They cannot start the Node inside
/// the package, so this program does and passes its input and output on.
pub fn run_agent_steps() -> i32 {
    let Some(dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) else { return 1 };
    let mut cmd = std::process::Command::new(dir.join("labiia-node.exe"));
    cmd.arg(dir.join("helper").join("agent-steps.cjs"));
    super::helper::hide_window(&mut cmd);
    cmd.status().ok().and_then(|s| s.code()).unwrap_or(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outside_the_store_nothing_changes() {
        assert!(!packaged());
        assert_eq!(alias(), None);
        assert!(!hides(&dirs::config_dir().unwrap().join("Claude")));
        assert_eq!(for_others(Path::new("pasta")), "pasta");
    }

    #[test]
    fn a_folder_is_told_apart_from_one_whose_name_starts_the_same() {
        let data = [Some(PathBuf::from("/Dados/AppData"))];
        assert!(under(Path::new("/dados/appdata/Claude/x.json"), &data));
        assert!(!under(Path::new("/dados/appdata2/x.json"), &data));
    }

    #[test]
    fn only_this_package_s_folder_is_private() {
        let real = r"\\?\C:\Users\p\AppData\Local\Packages\Labiia.Quali_abc\LocalCache\Roaming\Claude\x.json";
        assert!(in_private_folder(Path::new(real), "labiia.quali_ABC"));
        assert!(!in_private_folder(Path::new(real), "Claude_abc"));
    }
}
