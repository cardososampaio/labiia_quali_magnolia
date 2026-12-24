//! The surroundings of the programs labiia_quali starts (R through the
//! helper, LibreOffice, Claude Code) when it runs from a Linux AppImage.
//!
//! An AppImage points the program at its own copies of the system's
//! libraries through variables such as LD_LIBRARY_PATH and GTK_PATH, which
//! any program started from it inherits. Those copies come from an older
//! system: the person's own R or LibreOffice loading them can fail to
//! start. So what points inside the AppImage is taken out, and every other
//! value the person's system set is kept.

use std::ffi::OsString;
use std::path::Path;
use std::process::Command;

/// Names only the AppImage itself uses.
const OF_THE_APPIMAGE: [&str; 4] = ["APPDIR", "APPIMAGE", "ARGV0", "OWD"];

/// What changes for a program started from an AppImage mounted at `mount`:
/// each variable's new value, or nothing when it is to be removed.
fn changes(vars: impl IntoIterator<Item = (OsString, OsString)>, mount: &Path) -> Vec<(OsString, Option<String>)> {
    vars.into_iter()
        .filter_map(|(name, value)| {
            if OF_THE_APPIMAGE.iter().any(|n| name == *n) {
                return Some((name, None));
            }
            let text = value.to_str()?;
            let kept: Vec<&str> = text.split(':').filter(|p| !Path::new(p).starts_with(mount)).collect();
            if kept.len() == text.split(':').count() {
                return None;
            }
            // An empty entry means "the current folder" in PATH and
            // LD_LIBRARY_PATH: the AppImage leaves one when it adds itself
            // to a variable that was not set.
            let kept: Vec<&str> = kept.into_iter().filter(|p| !p.is_empty()).collect();
            Some((name, (!kept.is_empty()).then(|| kept.join(":"))))
        })
        .collect()
}

/// Gives `cmd` the person's own system instead of the AppImage's. Does
/// nothing outside an AppImage.
pub(crate) fn use_system(cmd: &mut Command) {
    if !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_none() {
        return;
    }
    let Some(mount) = std::env::var_os("APPDIR").filter(|d| Path::new(d).is_absolute()) else { return };
    // What the caller already set or removed for this program stays.
    let set: Vec<OsString> = cmd.get_envs().map(|(n, _)| n.to_owned()).collect();
    for (name, value) in changes(std::env::vars_os(), Path::new(&mount)) {
        if set.contains(&name) {
            continue;
        }
        match value {
            Some(v) => cmd.env(&name, v),
            None => cmd.env_remove(&name),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn after(name: &str, value: &str) -> Option<Option<String>> {
        changes([(name.into(), value.into())], Path::new("/tmp/.mount_labiiaX")).pop().map(|(_, v)| v)
    }

    #[test]
    fn what_points_inside_the_appimage_is_taken_out_and_the_rest_kept() {
        assert_eq!(after("LD_LIBRARY_PATH", "/tmp/.mount_labiiaX/usr/lib:/opt/R/lib"), Some(Some("/opt/R/lib".into())));
        assert_eq!(after("PATH", "/tmp/.mount_labiiaX/usr/bin:/usr/bin:/bin"), Some(Some("/usr/bin:/bin".into())));
        assert_eq!(after("GTK_PATH", "/tmp/.mount_labiiaX/usr/lib/gtk-3.0"), Some(None));
        assert_eq!(after("LD_LIBRARY_PATH", "/tmp/.mount_labiiaX/usr/lib:"), Some(None));
    }

    #[test]
    fn the_persons_own_values_are_not_touched() {
        assert_eq!(after("LD_LIBRARY_PATH", "/opt/R/lib"), None);
        assert_eq!(after("LANG", "pt_BR.UTF-8"), None);
        // Another AppImage's folder, whose name only starts the same way.
        assert_eq!(after("PATH", "/tmp/.mount_labiiaXY/usr/bin:/bin"), None);
    }

    #[test]
    fn the_appimages_own_names_do_not_reach_the_program() {
        for name in OF_THE_APPIMAGE {
            assert_eq!(after(name, "x"), Some(None), "{name}");
        }
    }
}
