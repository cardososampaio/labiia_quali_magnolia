//! Where the AI apps the program can start are: Claude Code and
//! Antigravity's command line. The only place that looks for them, so the
//! list of services, the analyses and the connection all agree on whether an
//! app is installed and which file runs.
//!
//! - The app's own installation folder comes first, then the PATH.
//! - On Windows only a real `.exe` counts: a `.cmd` or `.ps1` would run
//!   through a command interpreter, which reads the arguments its own way.
//! - Only absolute folders of the PATH are looked in: a relative one would
//!   mean whatever folder the program happens to be in.

use serde_json::{Value, json};
use std::path::{Path, PathBuf};

/// The apps, by the name of their service.
const SERVICES: [&str; 2] = ["claude-code", "antigravity"];

/// The folders the apps are looked for in; tests give their own.
#[derive(Default)]
struct Places {
    home: Option<PathBuf>,
    /// `%APPDATA%` and `%LOCALAPPDATA%`; only used on Windows.
    roaming: Option<PathBuf>,
    local: Option<PathBuf>,
    path: Vec<PathBuf>,
}

impl Places {
    fn of_this_computer() -> Places {
        Places {
            home: dirs::home_dir(),
            roaming: dirs::config_dir(),
            local: dirs::data_local_dir(),
            path: std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default(),
        }
    }
}

/// Every file that could be the app, in the order they are tried.
fn candidates(service: &str, places: &Places, windows: bool) -> Vec<PathBuf> {
    let name = match service {
        "claude-code" => "claude",
        "antigravity" => "agy",
        _ => return Vec::new(),
    };
    let under = |base: &Option<PathBuf>, rel: &str| base.as_ref().map(|b| b.join(rel));
    let own: Vec<Option<PathBuf>> = match (windows, name) {
        (true, "claude") => vec![
            under(&places.home, ".local/bin/claude.exe"),
            under(&places.roaming, "npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe"),
        ],
        (true, _) => vec![under(&places.local, "agy/bin/agy.exe")],
        (false, _) => {
            let mut dirs = vec![under(&places.home, ".local/bin"), Some("/opt/homebrew/bin".into()), Some("/usr/local/bin".into())];
            if name == "claude" {
                dirs.push(under(&places.home, ".claude/local"));
            }
            dirs.into_iter().map(|d| d.map(|d| d.join(name))).collect()
        }
    };
    let file = if windows { format!("{name}.exe") } else { name.to_string() };
    let on_path = places
        .path
        .iter()
        .filter(|d| d.is_absolute())
        // Windows keeps the aliases of Store apps here, among them the ones
        // of Claude Desktop, which is not Claude Code.
        .filter(|d| !(windows && d.ends_with("Microsoft/WindowsApps")))
        .map(|d| d.join(&file));
    own.into_iter().flatten().chain(on_path).collect()
}

/// Whether the system can run the file.
fn runs(file: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(file).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    file.is_file()
}

fn find(service: &str, places: &Places) -> Option<PathBuf> {
    candidates(service, places, cfg!(windows)).into_iter().find(|f| runs(f))
}

/// The file that runs the app of `service` ("claude-code" or
/// "antigravity"), or nothing if it is not on this computer.
pub fn app_path(service: &str) -> Option<PathBuf> {
    find(service, &Places::of_this_computer())
}

/// Which of the apps the program can start are on this computer:
/// `{"claude-code": bool, "antigravity": bool}`. Only looks for files, so the
/// window may ask whenever it lists the services.
#[tauri::command]
pub fn ai_app_found() -> Value {
    let places = Places::of_this_computer();
    SERVICES.iter().map(|&s| (s.to_string(), json!(find(s, &places).is_some()))).collect::<serde_json::Map<_, _>>().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(file: &Path) {
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, b"").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    fn places(root: &Path) -> Places {
        Places {
            home: Some(root.join("pessoa é")),
            roaming: Some(root.join("roaming")),
            local: Some(root.join("local")),
            path: vec![root.join("bin 1"), root.join("bin 2")],
        }
    }

    const EXE: &str = std::env::consts::EXE_SUFFIX;

    #[test]
    fn the_apps_own_folder_comes_before_the_path() {
        let dir = tempfile::tempdir().unwrap();
        let p = places(dir.path());
        let on_path = dir.path().join("bin 2").join(format!("claude{EXE}"));
        program(&on_path);
        let own = p.home.as_ref().unwrap().join(".local/bin").join(format!("claude{EXE}"));
        program(&own);
        assert_eq!(find("claude-code", &p), Some(own.clone()));
        std::fs::remove_file(own).unwrap();
        assert_eq!(find("claude-code", &p), Some(on_path));
    }

    #[test]
    fn a_service_that_is_not_an_app_to_start_has_no_file() {
        let p = places(Path::new("/"));
        for service in ["connected-app", "openai", "claude", "../claude", ""] {
            assert!(candidates(service, &p, cfg!(windows)).is_empty(), "{service}");
        }
    }

    #[test]
    fn a_folder_with_the_apps_name_is_not_the_app() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = places(dir.path());
        std::fs::create_dir_all(p.path[0].join(format!("agy{EXE}"))).unwrap();
        // Only this computer's own folders could hold it on a Mac.
        p.path.truncate(1);
        assert_ne!(find("antigravity", &p), Some(p.path[0].join(format!("agy{EXE}"))));
    }

    #[test]
    fn relative_folders_of_the_path_are_not_looked_in() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = places(dir.path());
        p.path = vec![PathBuf::from("."), PathBuf::from("bin"), PathBuf::new(), dir.path().join("certa")];
        let listed = candidates("claude-code", &p, cfg!(windows));
        assert!(listed.iter().all(|f| f.is_absolute()), "{listed:?}");
        assert!(listed.contains(&dir.path().join("certa").join(format!("claude{EXE}"))));
    }

    #[test]
    fn on_windows_only_an_exe_counts_and_never_the_alias_of_claude_desktop() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = places(dir.path());
        p.path.push(dir.path().join("Microsoft").join("WindowsApps"));
        for service in SERVICES {
            let listed = candidates(service, &p, true);
            assert!(listed.iter().all(|f| f.extension().is_some_and(|e| e == "exe")), "{listed:?}");
            assert!(!listed.iter().any(|f| f.to_string_lossy().contains("WindowsApps")), "{listed:?}");
        }
        assert!(candidates("claude-code", &p, true).contains(&dir.path().join("roaming/npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe")));
        assert_eq!(candidates("antigravity", &p, true)[0], dir.path().join("local/agy/bin/agy.exe"));
    }

    #[test]
    fn on_a_mac_the_usual_folders_come_before_the_path() {
        let p = places(Path::new("/x"));
        let listed = candidates("claude-code", &p, false);
        let at = |f: &Path| listed.iter().position(|c| c == f).unwrap();
        assert_eq!(at(Path::new("/opt/homebrew/bin/claude")), 1);
        assert!(at(Path::new("/x/pessoa é/.claude/local/claude")) < listed.len());
        assert!(!candidates("antigravity", &p, false).iter().any(|f| f.to_string_lossy().contains(".claude")));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_be_run_is_not_the_app() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("claude");
        program(&file);
        assert!(runs(&file));
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(!runs(&file));
    }

    #[test]
    fn the_window_hears_about_each_app_by_its_service() {
        let found = ai_app_found();
        assert_eq!(found.as_object().unwrap().keys().collect::<Vec<_>>(), SERVICES);
        assert!(found.as_object().unwrap().values().all(Value::is_boolean));
    }
}
