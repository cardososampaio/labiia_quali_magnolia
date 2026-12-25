//! How labiia_quali's windows come up.
//!
//! Every window is created visible, painted in the look's background colour
//! until its page loads, instead of hidden and shown once loaded. Security
//! software for Brazilian online banking (Warsaw, by Topaz OFD) treats a
//! program that runs a browser engine in a hidden window as banking malware
//! (that is how such malware drives a browser out of sight): after the first
//! start it stops the program from launching WebView2, and the program ran
//! with no window at all. A visible window does not trip that rule.
//!
//! If the first window still cannot be created, the person is told why and
//! the program closes, instead of staying open with no window.

use tauri::AppHandle;
use tauri::window::Color;

/// The look's background colour, so a window shows no white flash while its
/// page loads (the light and dark Windows looks of labiia-shell.css).
pub fn background() -> Color {
    let theme = crate::storage::load_preferences()
        .get("theme")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if theme.contains("dark") {
        Color(0x1F, 0x1F, 0x1F, 0xFF)
    } else {
        Color(0xF3, 0xF4, 0xF6, 0xFF)
    }
}

/// The first window (welcome or main) could not be created: say so and quit,
/// so the program does not linger with no window.
pub fn first_window_failed(app: &AppHandle, error: &str) {
    log::error!("no window could be opened: {error}");
    // The installer puts WebView2 in place when a computer lacks it; the
    // Microsoft Store's version has no installer, so the person is told.
    let missing = cfg!(windows) && tauri::webview_version().is_err();
    let detail = if missing { "labiia.webviewMissing" } else { "labiia.windowFailedDetail" };
    let (title, detail) = (crate::i18n::t("labiia.windowFailedTitle"), crate::i18n::t(detail));
    // The Mac's own box would wait for the thread this runs on.
    #[cfg(windows)]
    super::message_box::Message::notice(super::message_box::Kind::Error, title, detail).show(app, None);
    #[cfg(not(windows))]
    eprintln!("{title}\n\n{detail}");
    app.exit(1);
}
