//! A system notification when an AI analysis stops on its own (finished, a
//! usage limit, an error, the helper cut off) while labiia_quali is in the
//! background: the runs take long, and the person is likely doing something
//! else. The window's icon also asks for attention in the taskbar.
//!
//! The notification names the analysis kind and what happened, never the
//! research question or any text of the analysis.

use serde_json::Value;
use tauri::{AppHandle, Manager};

/// The notification title's key for a run that stopped with `status`, when
/// no window of the program has the focus. A pause or a cancel is the
/// person's own act and gets none, and neither does a run still going.
pub(crate) fn title_key(status: &str, focused: bool) -> Option<&'static str> {
    if focused {
        return None;
    }
    match status {
        "done" => Some("labiia.ai.notify.done"),
        "limit" => Some("labiia.ai.notify.limit"),
        "error" => Some("labiia.ai.notify.error"),
        "interrupted" => Some("labiia.ai.notify.interrupted"),
        _ => None,
    }
}

/// The analysis's name as the notification says it.
pub(crate) fn kind_key(kind: Option<&str>) -> &'static str {
    match kind {
        Some("atr") => "labiia.ai.notify.kindAtr",
        Some("ac") => "labiia.ai.notify.kindAc",
        Some("tf") => "labiia.ai.notify.kindTf",
        Some("ad") => "labiia.ai.notify.kindAd",
        _ => "labiia.ai.notify.kindOther",
    }
}

/// Looks at an `ai-run-progress` payload and notifies when it ends a run.
pub fn on_progress(app: &AppHandle, payload: &Value) {
    let Some(status) = payload.get("status").and_then(Value::as_str) else {
        return;
    };
    let windows = app.webview_windows();
    let focused = windows.values().any(|w| w.is_focused().unwrap_or(false));
    let Some(title) = title_key(status, focused) else {
        return;
    };
    use crate::i18n::{t, t_with};
    use tauri_plugin_notification::NotificationExt;
    let kind = t(kind_key(payload.get("kind").and_then(Value::as_str)));
    let _ = app
        .notification()
        .builder()
        .title(t_with(title, &[("kind", &kind)]))
        .body(t("labiia.ai.notify.body"))
        .show();
    for window in windows.values() {
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_run_that_stops_on_its_own_is_announced_only_when_the_program_is_in_the_background() {
        assert_eq!(title_key("done", false), Some("labiia.ai.notify.done"));
        assert_eq!(title_key("limit", false), Some("labiia.ai.notify.limit"));
        assert_eq!(title_key("error", false), Some("labiia.ai.notify.error"));
        assert_eq!(title_key("interrupted", false), Some("labiia.ai.notify.interrupted"));
        // The person is looking at the program: the screen already says it.
        assert_eq!(title_key("done", true), None);
    }

    #[test]
    fn a_pause_a_cancel_or_a_run_still_going_is_not_announced() {
        for status in ["running", "paused", "cancelled", "anything"] {
            assert_eq!(title_key(status, false), None, "{status}");
        }
    }

    #[test]
    fn the_notification_names_the_analysis_kind_or_a_generic_name() {
        assert_eq!(kind_key(Some("atr")), "labiia.ai.notify.kindAtr");
        assert_eq!(kind_key(Some("ac")), "labiia.ai.notify.kindAc");
        assert_eq!(kind_key(Some("tf")), "labiia.ai.notify.kindTf");
        assert_eq!(kind_key(Some("ad")), "labiia.ai.notify.kindAd");
        assert_eq!(kind_key(None), "labiia.ai.notify.kindOther");
    }
}
