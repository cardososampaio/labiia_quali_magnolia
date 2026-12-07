//! Closing labiia_quali's project window.
//!
//! The researcher is asked before the program closes ("Fechar o
//! labiia_quali?", No by default), so a stray click on the window's ×
//! does not end the session. The project is saved automatically before
//! closing either way, as in Magnolia. Closing the project window ends the
//! program, as labiia_quali has always done, instead of returning to the
//! welcome window. No question is asked when the program restarts to
//! install an update.
//!
//! With an AI analysis in progress the same question says it will be
//! paused (there is no second question). On yes, the run is paused, with
//! up to 5 s for it to save, before the window closes: the helper is
//! stopped when the program exits, and a run stopped without pausing would
//! only be found interrupted next time.

use crate::state::AppState;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, CloseRequestApi, Manager};

/// The researcher said yes; the next close request goes through.
static CONFIRMED: AtomicBool = AtomicBool::new(false);
/// A question is on screen; further close requests wait for it.
static ASKING: AtomicBool = AtomicBool::new(false);

/// The key of the question's detail: it says when an AI analysis will be paused.
pub(crate) fn detail_key(ai_running: bool) -> &'static str {
    if ai_running {
        "labiia.closeDetailAiRun"
    } else {
        "labiia.closeDetail"
    }
}

/// What a yes does, in order: pause the AI run (when one is in progress),
/// then close the window, which ends the program and stops the helper.
pub(crate) fn on_confirmed(ai_running: bool, pause_runs: impl FnOnce(), close: impl FnOnce()) {
    if ai_running {
        pause_runs();
    }
    close();
}

/// Pauses the AI run in progress, waiting up to 5 s, on a way out that asks
/// no question (restarting to install an update, quitting with no project
/// window). Nothing happens, and no helper is started, without a run.
pub fn pause_runs_before_exit(app: &AppHandle) {
    if super::ai::runs::any_running() {
        off_runtime(|| {
            tauri::async_runtime::block_on(super::ai::runs::pause_all(app));
        });
    }
}

/// Runs `work` on a thread of its own and waits for it. Callers may be on an
/// async runtime's worker (an async command quitting), where blocking on a
/// future directly panics.
pub(crate) fn off_runtime(work: impl FnOnce() + Send) {
    std::thread::scope(|scope| {
        let _ = scope.spawn(work).join();
    });
}

/// Called first when the project window is asked to close. Returns true when
/// the close was held back (the question is showing, or was answered no).
pub fn intercept(app: &AppHandle, label: &str, api: &CloseRequestApi) -> bool {
    if CONFIRMED.load(Ordering::SeqCst) {
        return false;
    }
    let state = app.state::<AppState>();
    if state.ui.lock().unwrap().restart_after_quit {
        pause_runs_before_exit(app);
        return false;
    }
    api.prevent_close();
    if ASKING.swap(true, Ordering::SeqCst) {
        return true;
    }
    let app = app.clone();
    let label = label.to_string();
    std::thread::spawn(move || {
        let window = app.get_webview_window(&label);
        let ai_running = super::ai::runs::any_running();
        let yes = ask(&app, window.as_ref(), detail_key(ai_running));
        ASKING.store(false, Ordering::SeqCst);
        let state = app.state::<AppState>();
        if yes {
            CONFIRMED.store(true, Ordering::SeqCst);
            // The program ends once the project is saved and the window gone.
            state.ui.lock().unwrap().is_quitting = true;
            on_confirmed(
                ai_running,
                || {
                    tauri::async_runtime::block_on(super::ai::runs::pause_all(&app));
                },
                || {
                    if let Some(w) = window {
                        let _ = w.close();
                    }
                },
            );
        } else {
            // A Quit from the menu that was cancelled is no longer quitting.
            state.ui.lock().unwrap().is_quitting = false;
        }
    });
    true
}

/// Windows' own question box, with "No" as the default button, so pressing
/// Enter by accident keeps the program open. Its buttons read Yes / No in
/// the language of Windows.
#[cfg(windows)]
fn ask(_app: &AppHandle, window: Option<&tauri::WebviewWindow>, detail: &str) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_YESNO, MessageBoxW,
    };
    use windows::core::HSTRING;
    let owner = window
        .and_then(|w| w.hwnd().ok())
        .map(|h| HWND(h.0 as _))
        .unwrap_or_default();
    let text = HSTRING::from(format!(
        "{}\n\n{}",
        crate::i18n::t("labiia.closeTitle"),
        crate::i18n::t(detail)
    ));
    let caption = HSTRING::from("labiia_quali");
    let answer = unsafe { MessageBoxW(Some(owner), &text, &caption, MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) };
    answer == IDYES
}

#[cfg(not(windows))]
fn ask(app: &AppHandle, window: Option<&tauri::WebviewWindow>, detail: &str) -> bool {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    let mut dialog = app
        .dialog()
        .message(crate::i18n::t(detail))
        .title(crate::i18n::t("labiia.closeTitle"))
        .buttons(MessageDialogButtons::OkCancelCustom(
            crate::i18n::t("labiia.closeYes"),
            crate::i18n::t("labiia.closeCancel"),
        ));
    if let Some(w) = window {
        dialog = dialog.parent(w);
    }
    dialog.blocking_show()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn native(catalogue: &str, key: &str) -> Option<String> {
        let root: Value = serde_json::from_str(catalogue).ok()?;
        let mut v = root.get("native")?;
        for part in key.split('.') {
            v = v.get(part)?;
        }
        v.as_str().map(str::to_string)
    }

    // With an analysis in progress, the one close question says it will be
    // paused and can be resumed; without one, it stays as it was.
    #[test]
    fn close_text_mentions_the_running_analysis() {
        assert_eq!(detail_key(false), "labiia.closeDetail");
        let key = detail_key(true);
        let pt = native(include_str!("../../../src/renderer/locales/pt-BR.json"), key).unwrap();
        assert_eq!(
            pt,
            "Há uma análise com IA em andamento. Ela será pausada e pode ser retomada depois."
        );
        let en = native(include_str!("../../../src/renderer/locales/en.json"), key).unwrap();
        assert!(en.contains("AI analysis"), "{en}");
        assert_ne!(crate::i18n::t(key), key);
    }

    // Pausing before exit may be reached from an async command: blocking on
    // the pause there must not panic.
    #[test]
    fn close_pause_before_exit_works_from_inside_an_async_runtime() {
        let done = tauri::async_runtime::block_on(async {
            let mut done = false;
            off_runtime(|| {
                tauri::async_runtime::block_on(async { done = true });
            });
            done
        });
        assert!(done);
    }

    // The run is paused before the window closes, because closing ends the
    // program and stops the helper that runs it.
    #[test]
    fn close_pauses_runs_before_helper_shutdown() {
        let steps = std::cell::RefCell::new(Vec::new());
        on_confirmed(true, || steps.borrow_mut().push("pause"), || steps.borrow_mut().push("close"));
        assert_eq!(*steps.borrow(), ["pause", "close"]);
        steps.borrow_mut().clear();
        // Nothing running: nothing to pause, and no helper is started to ask.
        on_confirmed(false, || steps.borrow_mut().push("pause"), || steps.borrow_mut().push("close"));
        assert_eq!(*steps.borrow(), ["close"]);
    }
}
