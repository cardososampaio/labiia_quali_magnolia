//! Magnolia desktop app: a Tauri shell around the React renderer, with all
//! project I/O, conversion and system integration in Rust.

pub mod mcp;
mod access;
mod automation;
mod commands;
mod geocode;
mod i18n;
mod labiia;
#[cfg(target_os = "linux")]
mod linux;
mod logging;
mod media;
mod menu;
mod print;
mod state;
mod storage;
mod updater;
#[cfg(target_os = "windows")]
mod win32;
mod windows;
mod zotero;

use state::AppState;
use tauri::{AppHandle, Manager, RunEvent};

/// A .qdpx path from the command line (Windows/Linux file association, or
/// `magnolia project.qdpx` in a terminal), made absolute against `cwd`, the
/// folder it was started in: a second launch hands its arguments to the
/// running Magnolia, whose own folder is somewhere else.
fn qdpx_from_args(args: &[String], cwd: &std::path::Path) -> Option<String> {
    args.iter()
        .skip(1)
        .filter(|a| a.to_lowercase().ends_with(".qdpx"))
        .map(|a| cwd.join(a))
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
}

fn open_path(app: &AppHandle, path: String) {
    windows::open_project_in_main(app, &path);
}

/// Finder opens that arrive before `setup` has run. macOS delivers the
/// double-clicked file as `RunEvent::Opened` before the app has finished
/// launching, when storage, preferences and the menu aren't set up yet —
/// opening a window then panicked (storage::init not called), which
/// macOS reports as a crash. `None` once setup is done.
static EARLY_OPENS: std::sync::Mutex<Option<Vec<String>>> = std::sync::Mutex::new(Some(Vec::new()));

/// Underline misspelt words as you type, in every window. WebKit checks
/// spelling while typing only when its `WebContinuousSpellCheckingEnabled`
/// default is on, which apps must ask for (Safari does). Registered as a
/// default rather than set, so turning it off from a text field's
/// right-click menu (Spelling and Grammar → Check Spelling While Typing)
/// sticks. Must run before the first webview is created.
#[cfg(target_os = "macos")]
fn enable_spell_checking() {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSDictionary, NSNumber, NSString, NSUserDefaults};
    let key = NSString::from_str("WebContinuousSpellCheckingEnabled");
    let yes = NSNumber::new_bool(true);
    let defaults: Retained<NSDictionary<NSString, AnyObject>> =
        NSDictionary::from_slices(&[&*key], &[yes.as_ref()]);
    unsafe { NSUserDefaults::standardUserDefaults().registerDefaults(&defaults) };
}

pub fn run() {
    #[cfg(target_os = "macos")]
    enable_spell_checking();
    let builder = tauri::Builder::default();
    // An automated screenshot run is a second copy of the app on purpose:
    // it mustn't hand its scratch project to a Magnolia the user has open.
    let builder = if automation::active() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            // labiia_quali: return from WM_COPYDATA before creating the project
            // window. Otherwise WebView2 waits on the blocked Windows event loop.
            // Calling run_on_main_thread here directly would run inline.
            let handle = app.clone();
            std::thread::spawn(move || {
                let app = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    match qdpx_from_args(&args, std::path::Path::new(&cwd)) {
                        Some(path) => open_path(&app, path),
                        None => {
                            if let Some(w) = app
                                .get_webview_window(windows::MAIN)
                                .or_else(|| app.get_webview_window(windows::WELCOME))
                            {
                                let _ = w.set_focus();
                            }
                        }
                    }
                });
            });
        }))
    };
    // Remember where windows sat — except under automation, whose
    // screenshots need the same window every run.
    let builder = if automation::active() {
        builder
    } else {
        builder.plugin(windows::window_state_plugin())
    };
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState::default())
        .register_uri_scheme_protocol(print::SCHEME, |_ctx, request| {
            let builder =
                tauri::http::Response::builder().header("Content-Type", "text/html; charset=utf-8");
            match print::serve(request.uri().path()) {
                Some((html, csp)) => builder
                    .header("Content-Security-Policy", csp)
                    .status(200)
                    .body(html.into_bytes()),
                None => builder.status(404).body(Vec::new()),
            }
            .unwrap()
        })
        .register_asynchronous_uri_scheme_protocol(media::SCHEME, |ctx, request, responder| {
            media::handle(ctx.app_handle(), request, responder)
        })
        .on_menu_event(|app, event| menu::handle_event(app, event.id().as_ref()))
        .on_page_load(|webview, payload| {
            #[cfg(target_os = "linux")]
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                linux::setup_webview(webview);
            }
            #[cfg(target_os = "windows")]
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                win32::setup_webview(webview);
            }
            #[cfg(target_os = "macos")]
            let _ = (webview, payload);
        })
        .invoke_handler(tauri::generate_handler![
            mcp::mcp_reply,
            mcp::mcp_set_enabled,
            mcp::mcp_connector_settings,
            mcp::mcp_add_to_claude_desktop,
            mcp::mcp_claude_desktop_found,
            labiia::mcp_setup::mcp_status, labiia::mcp_setup::mcp_remove_from_claude_desktop, labiia::mcp_codex::mcp_add_to_codex, labiia::mcp_codex::mcp_remove_from_codex, labiia::mcp_antigravity::mcp_add_to_antigravity, labiia::mcp_antigravity::mcp_remove_from_antigravity, labiia::mcp_claude_code::mcp_add_to_claude_code, labiia::mcp_claude_code::mcp_remove_from_claude_code, // labiia_quali: each step of the AI-app connection; removing its entry from Claude Desktop
            commands::open_external,
            commands::diagnostics_info,
            commands::open_project,
            zotero::zotero_get,
            zotero::zotero_file_path,
            geocode::geocode_search,
            geocode::geocode_reverse,
            commands::pick_project_file,
            commands::pick_project_files,
            commands::open_project_path,
            commands::set_active_project_path,
            commands::get_file_size,
            commands::read_media,
            media::media_size,
            media::read_media_range,
            commands::read_checkout_marker,
            commands::check_out_project,
            commands::check_in_project,
            commands::read_qdpx_for_compare,
            commands::missing_files,
            commands::import_merge_binary,
            commands::read_compare_binary,
            commands::save_project,
            commands::confirm_losing_changes,
            commands::show_message,
            commands::ask_confirm,
            commands::save_project_as,
            commands::create_project_copy,
            commands::create_new_project_file,
            commands::pick_import_files,
            commands::read_text_files,
            commands::dropped_file_path,
            commands::read_dropped_file,
            commands::reimport_document,
            commands::import_transcript,
            commands::export_pdf,
            commands::export_csv,
            commands::export_svg,
            commands::export_codebook,
            commands::import_codebook,
            commands::open_licence,
            commands::open_acknowledgements,
            commands::open_child_window,
            commands::update_query_results_window,
            commands::query_results_popped_out,
            commands::update_intercoder_results_window,
            commands::update_results_map_window,
            commands::close_child_window,
            commands::update_memos_window,
            commands::get_window_data,
            commands::drain_queued_events,
            commands::raise_other_windows,
            commands::focus_main_window,
            commands::quit_app,
            commands::update_panel_visibility,
            commands::flush_complete,
            commands::close_memo_windows,
            commands::flush_heartbeat,
            commands::flush_cancelled,
            commands::window_title_changed,
            commands::get_recent_projects,
            commands::track_recent_project,
            commands::welcome_action,
            commands::load_preferences,
            commands::save_preferences,
            commands::preferences_update,
            i18n::set_native_language,
            i18n::system_locale,
            commands::get_app_version,
            updater::get_update_badge,
            updater::update_install,
            updater::update_skip,
            updater::update_dismiss,
            updater::update_window_state,
            updater::update_window_fit,
            updater::check_for_updates,
            automation::automation_set_size,
            automation::automation_capture,
            automation::automation_eval,
            automation::automation_log,
            automation::automation_pdf,
            automation::automation_quit,
            labiia::helper::labiia_helper_ping,
            labiia::close::labiia_since_save,
            labiia::close::labiia_closing_without_saving,
            labiia::last_saved::labiia_back_to_last_saved,
            labiia::snapshots::labiia_snapshot_create, labiia::snapshots::labiia_snapshot_list, labiia::snapshots::labiia_snapshot_delete, labiia::snapshots::labiia_snapshot_restore, labiia::snapshots::labiia_snapshot_open_folder, // labiia_quali: restore points
            labiia::codebook::labiia_import_codebook,
            labiia::lexical::lexical_r_status,
            labiia::lexical::lexical_r_set_path,
            labiia::lexical::lexical_r_pick_path,
            labiia::lexical::lexical_r_check_packages,
            labiia::lexical::lexical_r_install_packages,
            labiia::lexical::lexical_r_cancel_install,
            labiia::lexical::lexical_run,
            labiia::lexical::lexical_cancel_run,
            labiia::lexical::lexical_save_file,
            labiia::lexical::lexical_forms,
            labiia::lexical::lexical_similar_terms,
            labiia::clustering::cluster_coding_profiles,
            labiia::example_project::labiia_example_status, labiia::example_project::labiia_example_prepare, labiia::example_project::labiia_example_download, labiia::example_project::labiia_example_cancel_download, // labiia_quali: the example project
            labiia::ocr::labiia_ocr_status, labiia::ocr::labiia_ocr_download, labiia::ocr::labiia_ocr_cancel_download, labiia::ocr::labiia_ocr_recognize, labiia::ocr::labiia_ocr_cancel, labiia::ocr::labiia_ocr_release, labiia::ocr_extra::labiia_ocr_extra_status, labiia::ocr_extra::labiia_ocr_extra_download, labiia::ocr_extra::labiia_ocr_extra_remove, labiia::ocr_extra::labiia_ocr_extra_turn, labiia::ocr_extra::labiia_ocr_extra_read, // labiia_quali: text recognition
            labiia::speech::labiia_speech_status, labiia::speech::labiia_speech_download, labiia::speech::labiia_speech_cancel_download, labiia::speech::labiia_speech_remove, labiia::speech::labiia_speech_audio, labiia::speech::labiia_speech_run, labiia::speech::labiia_speech_cancel, // labiia_quali: automatic transcription
            labiia::tables::labiia_export_table,
            labiia::corpus_export::labiia_export_corpus, // labiia_quali
            labiia::corpus_export::labiia_export_document, // labiia_quali: transparency report
            labiia::sheets::labiia_sheet_read, labiia::sheets::labiia_sheet_release, // labiia_quali: spreadsheets for the tabular import
            labiia::corpus_prep::corpus_prep_suggest,
            labiia::corpus_prep::corpus_prep_build,
            labiia::diagnostics::labiia_startup_check,
            labiia::diagnostics::labiia_diagnostics,
            labiia::diagnostics::labiia_dismiss_crash,
            labiia::diagnostics::labiia_open_logs_folder,
            labiia::ai::vault::ai_set_key, labiia::ai::vault::ai_delete_key, labiia::ai::vault::ai_key_status, labiia::ai::settings::ai_settings_get, labiia::ai::settings::ai_settings_set, // labiia_quali: AI credentials and settings
            labiia::ai::chatgpt::ai_chatgpt_login, labiia::ai::chatgpt::ai_chatgpt_status, labiia::ai::chatgpt::ai_chatgpt_logout, // labiia_quali: Sign in with ChatGPT
            labiia::ai::connections::ai_list_models, labiia::ai::connections::ai_test_connection, labiia::ai::connections::ai_go_usage, labiia::ai::connections::ai_complete, labiia::ai::context_file::ai_context_text, // labiia_quali: models, connection test, Go usage, one answer and the text of a context attachment
            labiia::ai::agents::ai_app_found, labiia::ai::steps::ai_step, // labiia_quali: AI apps the program can start; steps of an analysis for a connected app
            #[cfg(debug_assertions)] labiia::ai::connections::ai_probe_chatgpt_tools, // labiia_quali: development probe of the ChatGPT tool format
            labiia::ai::workspace::ai_analysis_files, labiia::ai::workspace::ai_analysis_read, labiia::ai::workspace::ai_analysis_read_all, labiia::ai::workspace::ai_analysis_delete, labiia::ai::qdpx::ai_analysis_restore, labiia::ai::qdpx::ai_save_skipped, // labiia_quali: working folder of an AI analysis, restored from the project; files a save left out
            labiia::ai::anonymize::ai_unanonymize, // labiia_quali: names brought back into the output of an anonymised AI analysis
            labiia::ai::export::ai_export_file, labiia::ai::export::ai_export_all, labiia::ai::export::ai_export_allowed, // labiia_quali: AI analysis files exported as the original, .txt and .docx
            labiia::ai::runs::ai_run_start, labiia::ai::runs::ai_run_pause, labiia::ai::runs::ai_run_resume, labiia::ai::runs::ai_run_cancel, labiia::ai::runs::ai_run_list, // labiia_quali: long AI analysis runs
            automation::automation_input,
            automation::automation_window_frame,
            automation::automation_set_position,
            automation::automation_grant,
        ])
        .setup(|app| {
            // An automated run works alongside whatever the user is doing:
            // on macOS it's an accessory app, so its windows don't make it
            // the active app or take the focus.
            #[cfg(target_os = "macos")]
            if automation::active() {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
            storage::init(app.handle());
            // labiia_quali: the log file and the crash record (Help → Program diagnostics).
            labiia::diagnostics::init(app.handle());
            labiia::speech::clear_recordings(); // labiia_quali: sound left by a transcription that was cut short
            // Before anything that might have something to report: until
            // now log::warn! and friends go nowhere (logging.rs).
            logging::init(&app.package_info().version.to_string());
            i18n::init_from_preferences(&storage::load_preferences());
            // AI apps on this computer may use Magnolia (Preferences → AI
            // Assistance): listen for them.
            if storage::load_preferences().get("aiAppsEnabled") == Some(&serde_json::Value::Bool(true)) {
                mcp::set_enabled(app.handle(), true);
            }
            i18n::install_core_translator();
            windows::listen_for_memo_cancel(app.handle());
            updater::preview_at_launch(app.handle());
            menu::rebuild(app.handle());
            // Launched by double-clicking a project (or with a path argument):
            // skip the welcome screen.
            let args: Vec<String> = std::env::args().collect();
            let early = EARLY_OPENS.lock().unwrap().take().unwrap_or_default();
            let cwd = std::env::current_dir().unwrap_or_default();
            match qdpx_from_args(&args, &cwd).or_else(|| early.last().cloned()) {
                Some(path) => open_path(app.handle(), path),
                None => {
                    // macOS delivers Finder opens as RunEvent::Opened right
                    // after launch; give it a moment before showing welcome.
                    let handle = app.handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(250));
                        if handle.webview_windows().is_empty() {
                            windows::show_welcome(&handle);
                        }
                    });
                }
            }
            Ok(())
        })
        .build(updater::with_endpoint_override(tauri::generate_context!()))
        .expect("error while building labiia_quali");

    app.run(|app, event| match event {
        // Finder double-click / "Open With" on macOS.
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            for url in urls {
                if let Ok(path) = url.to_file_path()
                    && path
                        .extension()
                        .is_some_and(|e| e.eq_ignore_ascii_case("qdpx"))
                {
                    let path = path.to_string_lossy().into_owned();
                    if let Some(early) = EARLY_OPENS.lock().unwrap().as_mut() {
                        early.push(path);
                    } else {
                        open_path(app, path);
                    }
                }
            }
        }
        // Clicking the Dock icon with no windows open.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } => {
            if app
                .webview_windows()
                .keys()
                .all(|l| l.starts_with(print::LABEL_PREFIX))
            {
                windows::show_welcome(app);
            }
        }
        RunEvent::ExitRequested { api, code, .. } => {
            let ui = app.state::<AppState>();
            let quitting = ui.ui.lock().unwrap().is_quitting;
            if code.is_none() && (!quitting || updater::installing()) {
                // The last window closed during main → welcome churn, or on
                // macOS where apps outlive their windows: stay alive. Real
                // quits go through windows::quit, which flushes first and
                // exits with an explicit code — after installing a
                // downloaded update, which runs on a thread of its own
                // once the windows have gone.
                api.prevent_exit();
            }
        }
        // labiia_quali: stop the lexical helper and any R it started.
        // Quitting: AI apps can't reach this Magnolia any more, so don't
        // leave them its address. labiia_quali: and stop the lexical helper
        // and any R it started.
        RunEvent::Exit => {
            mcp::stop_listening();
            labiia::helper::shutdown();
            labiia::last_saved::on_exit(labiia::close::labiia_closing_without_saving()); // labiia_quali
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_project_argument_is_found_from_the_folder_it_was_given_in() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("Study.QDPX"), b"").unwrap();
        let args = ["magnolia".to_string(), "--flag".to_string(), "Study.QDPX".to_string()];
        let found = super::qdpx_from_args(&args, dir.path()).unwrap();
        assert_eq!(std::path::Path::new(&found), dir.path().join("Study.QDPX"));
        // Not there (relative to some other folder): nothing to open.
        assert!(super::qdpx_from_args(&args, std::path::Path::new("/nonexistent")).is_none());
    }
}
