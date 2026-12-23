//! Closing labiia_quali's project window.
//!
//! With changes made since the researcher last saved, the program asks
//! whether to save them: Yes saves and closes, No closes and leaves the
//! project as it was at that save (see last_saved.rs), Cancel stays. With
//! everything saved it only asks "Fechar o labiia_quali?" (No by default),
//! so a stray click on the window's × does not end the session; the same
//! question is asked when there is no copy to go back to, because then the
//! automatic saves are already in the file. Closing the project window ends the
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
use crate::i18n::{t, t_with};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, CloseRequestApi, Manager};

/// The researcher said yes; the next close request goes through.
static CONFIRMED: AtomicBool = AtomicBool::new(false);
/// A question is on screen; further close requests wait for it.
static ASKING: AtomicBool = AtomicBool::new(false);

/// The researcher chose to close without saving.
static WITHOUT_SAVING: AtomicBool = AtomicBool::new(false);
/// What the interface last said about the open project.
static SINCE_SAVE: Mutex<SinceSave> = Mutex::new(SinceSave::nothing());

/// The open project's changes since the researcher last saved it.
#[derive(serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SinceSave {
    changed: bool,
    name: String,
    /// When the researcher last saved, as shown to them; none when the
    /// project has not been saved since it was opened.
    saved_at: Option<String>,
    /// The project has a file (one never saved is lost on "No").
    has_file: bool,
    /// An AI analysis was started or finished since.
    ai_analysis: bool,
}

impl SinceSave {
    const fn nothing() -> Self {
        SinceSave { changed: false, name: String::new(), saved_at: None, has_file: false, ai_analysis: false }
    }
}

/// The interface tells of changes as they happen, so the question can be
/// asked even when the window is too busy to answer.
#[tauri::command]
pub fn labiia_since_save(state: SinceSave) {
    *SINCE_SAVE.lock().unwrap() = state;
}

/// Whether the window is closing without saving, for the interface to put
/// the project back instead of writing it.
#[tauri::command]
pub fn labiia_closing_without_saving() -> bool {
    WITHOUT_SAVING.load(Ordering::SeqCst)
}

/// The close is off after the question was answered (a save that failed, a
/// memo kept open): the next close asks again.
pub fn cancelled() {
    CONFIRMED.store(false, Ordering::SeqCst);
    WITHOUT_SAVING.store(false, Ordering::SeqCst);
}

/// Memo windows ask to save their own changes when they close. Closing
/// without saving, they just go: the project they would save into is about
/// to be put back.
pub fn close_memo(window: &tauri::WebviewWindow) {
    let _ = if WITHOUT_SAVING.load(Ordering::SeqCst) { window.destroy() } else { window.close() };
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Answer {
    Save,
    DontSave,
    Stay,
}

/// The save question: what each answer does, and what "No" loses.
pub(crate) fn save_question(s: &SinceSave, ai_running: bool) -> (String, String) {
    let no = match (&s.saved_at, s.has_file) {
        (_, false) => t("labiia.closeNoNeverSaved"),
        (Some(at), _) => t_with("labiia.closeNoSavedAt", &[("time", at)]),
        (None, _) => t("labiia.closeNoAsOpened"),
    };
    let mut lines = vec![t("labiia.closeYesSaves"), no];
    if s.ai_analysis {
        lines.push(t("labiia.closeNoAiAnalysis"));
    }
    lines.push(t("labiia.closeCancelStays"));
    if ai_running {
        lines.push(t(detail_key(true)));
    }
    (t_with("labiia.closeSaveTitle", &[("name", &s.name)]), lines.join("\n\n"))
}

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
        let since = SINCE_SAVE.lock().unwrap().clone();
        let answer = if since.changed && super::last_saved::can_go_back() {
            let (title, detail) = save_question(&since, ai_running);
            ask_to_save(&app, window.as_ref(), &title, &detail)
        } else if ask(&app, window.as_ref(), detail_key(ai_running)) {
            Answer::Save
        } else {
            Answer::Stay
        };
        ASKING.store(false, Ordering::SeqCst);
        let state = app.state::<AppState>();
        if answer != Answer::Stay {
            WITHOUT_SAVING.store(answer == Answer::DontSave, Ordering::SeqCst);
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

/// Windows' own question box: Yes / No / Cancel in the language of Windows.
/// Yes is the default, as nothing is lost by it.
#[cfg(windows)]
fn ask_to_save(_app: &AppHandle, window: Option<&tauri::WebviewWindow>, title: &str, detail: &str) -> Answer {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{IDNO, IDYES, MB_ICONQUESTION, MB_YESNOCANCEL, MessageBoxW};
    use windows::core::HSTRING;
    let owner = window
        .and_then(|w| w.hwnd().ok())
        .map(|h| HWND(h.0 as _))
        .unwrap_or_default();
    let text = HSTRING::from(format!("{title}\n\n{detail}"));
    let caption = HSTRING::from("labiia_quali");
    match unsafe { MessageBoxW(Some(owner), &text, &caption, MB_YESNOCANCEL | MB_ICONQUESTION) } {
        IDYES => Answer::Save,
        IDNO => Answer::DontSave,
        _ => Answer::Stay,
    }
}

#[cfg(not(windows))]
fn ask_to_save(app: &AppHandle, window: Option<&tauri::WebviewWindow>, title: &str, detail: &str) -> Answer {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogResult};
    let (yes, no) = (t("labiia.closeYes"), t("labiia.closeNo"));
    let mut dialog = app.dialog().message(detail).title(title).buttons(MessageDialogButtons::YesNoCancelCustom(
        yes.clone(),
        no.clone(),
        t("labiia.closeCancel"),
    ));
    if let Some(w) = window {
        dialog = dialog.parent(w);
    }
    match dialog.blocking_show_with_result() {
        MessageDialogResult::Yes => Answer::Save,
        MessageDialogResult::No => Answer::DontSave,
        MessageDialogResult::Custom(label) if label == yes => Answer::Save,
        MessageDialogResult::Custom(label) if label == no => Answer::DontSave,
        _ => Answer::Stay,
    }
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

    // "No" throws work away, so the question says from which point, and
    // names an AI analysis, which cost time and the service's allowance.
    #[test]
    fn close_save_question_says_what_no_loses() {
        let since = SinceSave { changed: true, name: "Horta".into(), saved_at: Some("14:32".into()), has_file: true, ai_analysis: false };
        let (title, detail) = save_question(&since, false);
        assert!(title.contains("Horta"), "{title}");
        assert!(detail.contains("14:32"), "{detail}");
        assert!(!detail.contains(&t("labiia.closeNoAiAnalysis")), "{detail}");
        let (_, detail) = save_question(&SinceSave { saved_at: None, ai_analysis: true, ..since.clone() }, true);
        for key in ["labiia.closeNoAsOpened", "labiia.closeNoAiAnalysis", "labiia.closeDetailAiRun"] {
            assert!(detail.contains(&t(key)) && t(key) != key, "{key}: {detail}");
        }
        let (_, detail) = save_question(&SinceSave { has_file: false, ..since }, false);
        assert!(detail.contains(&t("labiia.closeNoNeverSaved")), "{detail}");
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
