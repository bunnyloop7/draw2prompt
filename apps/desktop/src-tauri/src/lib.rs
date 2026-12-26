pub mod bundle;
pub mod errors;
pub mod handoff;
pub mod image_input;
pub mod ipc;
pub mod lifecycle;
pub mod overlay;
pub mod platform;
pub mod providers;
pub mod state;
pub mod storage;
pub mod update;

use crate::lifecycle::{MAIN_LABEL, OVERLAY_LABEL};
use crate::state::{AppState, StartupReport};
use crate::storage::{load_settings_with_recovery, save_settings_atomic, SettingsLoadNote, TempCaptureStore};
use tauri::{
    http::{Response, StatusCode},
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const AUTOSTART_ARG: &str = "--autostart";

fn settings_note(note: &SettingsLoadNote) -> (String, Option<String>) {
    match note {
        SettingsLoadNote::Fresh => ("fresh".into(), None),
        SettingsLoadNote::Loaded => ("loaded".into(), None),
        SettingsLoadNote::Migrated { from_version, backup } => {
            (format!("migrated_from_v{from_version}"), Some(backup.display().to_string()))
        }
        SettingsLoadNote::RecoveredCorrupt { backup } => ("recovered_corrupt".into(), Some(backup.display().to_string())),
        SettingsLoadNote::NewerSchemaProtected => ("newer_schema_protected".into(), None),
        SettingsLoadNote::Unreadable => ("unreadable".into(), None),
    }
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let capture = MenuItem::with_id(app, "capture", "Capture Screen", true, None::<&str>)?;
    let reopen = MenuItem::with_id(app, "reopen", "Reopen Last Session", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Editor", true, None::<&str>)?;
    let update = MenuItem::with_id(app, "update", "Check for Updates", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit draw2prompt", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&capture, &reopen, &open, &update, &quit])?;
    let mut tray = TrayIconBuilder::new().menu(&menu).on_menu_event(|app, event| match event.id.as_ref() {
        "capture" => lifecycle::trigger_capture(app),
        "reopen" => {
            let app = app.clone();
            std::thread::spawn(move || {
                let state = app.state::<AppState>();
                if let Err(e) = lifecycle::reopen_recent(&app, &state) {
                    if let Ok(mut inner) = state.lock() {
                        inner.active_error = Some(e.detail.clone());
                    }
                    lifecycle::show_main(&app);
                    let _ = app.emit_to(MAIN_LABEL, lifecycle::EVT_CAPTURE_ERROR, &e);
                }
            });
        }
        "open" => lifecycle::show_main(app),
        "update" => {
            lifecycle::show_main(app);
            let _ = app.emit_to(MAIN_LABEL, lifecycle::EVT_UPDATE_REQUESTED, ());
        }
        "quit" => app.exit(0),
        _ => {}
    });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch only focuses the running instance.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            lifecycle::show_main(app);
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![AUTOSTART_ARG])))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        lifecycle::trigger_capture(app);
                    }
                })
                .build(),
        )
        .register_uri_scheme_protocol("drawframe", |ctx, request| {
            let token = request.uri().path().trim_start_matches('/').to_string();
            let state = ctx.app_handle().state::<AppState>();
            let body = state
                .inner
                .lock()
                .ok()
                .and_then(|inner| inner.frames.get(&token).map(|f| f.rgba.clone()));
            match body {
                Some(rgba) => Response::builder()
                    .status(StatusCode::OK)
                    .header("Content-Type", "application/octet-stream")
                    .header("Cache-Control", "no-store")
                    .body(rgba.as_ref().clone())
                    .unwrap_or_else(|_| Response::new(Vec::new())),
                None => Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(b"frame not found".to_vec())
                    .unwrap_or_else(|_| Response::new(Vec::new())),
            }
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                match window.label() {
                    // The app stays resident in the tray when a tray icon exists; otherwise allow normal exit.
                    MAIN_LABEL => {
                        if app.state::<AppState>().tray_available.load(std::sync::atomic::Ordering::SeqCst) {
                            api.prevent_close();
                            let _ = window.hide();
                        }
                    }
                    OVERLAY_LABEL => {
                        api.prevent_close();
                        lifecycle::hide_overlay(app, &app.state::<AppState>());
                    }
                    _ => {}
                }
            }
        })
        .setup(|app| {
            let app_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("draw2prompt"));
            let settings_path = app_data.join("settings.json");
            let temp_dir = app_data.join("tmp");
            let _ = TempCaptureStore::new(temp_dir.clone()).cleanup_expired();

            let loaded = load_settings_with_recovery(&settings_path);
            let (note, backup) = settings_note(&loaded.note);
            let mut settings = loaded.settings;
            if !settings.agent_handoff_enabled {
                let _ = handoff::remove_records(&handoff::io_lock(), &temp_dir);
            }
            let started_hidden = std::env::args().any(|a| a == AUTOSTART_ARG);
            let mut startup = StartupReport {
                settings_note: note,
                settings_backup_path: backup,
                settings_persist_blocked: loaded.persist_blocked.clone(),
                shortcut_error: None,
                autostart_error: None,
                started_hidden,
            };

            // OS login-item state wins over the stored flag (user may change it in OS settings).
            match app.autolaunch().is_enabled() {
                Ok(os_enabled) if os_enabled != settings.launch_on_startup => {
                    settings.launch_on_startup = os_enabled;
                    if loaded.persist_blocked.is_none() {
                        let _ = save_settings_atomic(&settings_path, &settings);
                    }
                }
                Ok(_) => {}
                Err(e) => {
                    startup.autostart_error = Some(errors::AppError::new(
                        errors::ErrorCode::AutostartFailed,
                        format!("launch at login state: {e}"),
                    ))
                }
            }

            if let Err(e) = app.global_shortcut().register(settings.global_shortcut.as_str()) {
                startup.shortcut_error = Some(errors::AppError::new(
                    errors::ErrorCode::HotkeyConflict,
                    format!("shortcut '{}' could not be registered: {e}", settings.global_shortcut),
                ));
            }

            let state = AppState::new(settings, settings_path, temp_dir);
            if let Ok(mut inner) = state.lock() {
                inner.settings_persist_blocked = loaded.persist_blocked;
                inner.startup = startup;
            }
            app.manage(state);
            lifecycle::create_windows(app.handle())?;

            if started_hidden {
                if let Some(w) = app.get_webview_window(MAIN_LABEL) {
                    let _ = w.hide();
                }
            }
            match build_tray(app) {
                Ok(()) => {
                    app.state::<AppState>()
                        .tray_available
                        .store(true, std::sync::atomic::Ordering::SeqCst);
                }
                Err(e) => {
                    eprintln!("tray unavailable: {e}");
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ipc::get_session_state,
            ipc::start_monitor_capture,
            ipc::get_frame_rgba_binary,
            ipc::open_clipboard_image_session,
            ipc::open_still_image_bytes,
            ipc::open_still_image_path,
            ipc::copy_plain_text,
            ipc::commit_mode0_copy,
            ipc::bundle::add_to_bundle,
            ipc::bundle::get_bundle,
            ipc::bundle::move_bundle_item,
            ipc::bundle::remove_bundle_item,
            ipc::bundle::clear_bundle,
            ipc::bundle::commit_bundle_copy,
            ipc::get_last_result_summary,
            ipc::recopy_last_result,
            ipc::cancel_current_session,
            ipc::reopen_recent_session,
            ipc::get_recent_session_summary,
            ipc::overlay_attach,
            ipc::overlay_set_capture_mode,
            ipc::overlay_report_ready,
            ipc::overlay_report_cleared,
            ipc::get_overlay_status,
            ipc::overlay_open_editor,
            ipc::take_editor_handoff,
            ipc::settings::get_settings,
            ipc::settings::save_settings,
            ipc::settings::update_mode1_config,
            ipc::settings::update_mode2_config,
            ipc::settings::save_mode1_api_key,
            ipc::settings::clear_mode1_api_key,
            ipc::settings::has_mode1_api_key,
            ipc::settings::get_mode1_provider_presets,
            ipc::settings::list_mode1_models,
            ipc::settings::save_mode2_api_key,
            ipc::settings::clear_mode2_api_key,
            ipc::settings::has_mode2_api_key,
            ipc::settings::list_mode2_models,
            ipc::settings::diagnose_mode1_fast,
            ipc::settings::diagnose_cli_fast,
            ipc::settings::request_doctor_approval,
            ipc::settings::run_doctor_live,
            ipc::settings::record_provider_consent,
            ipc::settings::get_backend_gate_status,
            ipc::settings::update_global_shortcut,
            ipc::settings::set_launch_on_startup,
            ipc::settings::set_agent_handoff_enabled,
            ipc::settings::get_mcp_registration_commands,
            ipc::settings::copy_mcp_registration_command,
            ipc::settings::check_for_updates,
            ipc::settings::get_startup_report,
            ipc::analysis::start_background_analysis,
            ipc::analysis::cancel_analysis,
            ipc::analysis::copy_analysis_result,
            ipc::analysis::preview_external_payload,
            ipc::analysis::preview_external_png,
        ])
        .run(tauri::generate_context!())
        .expect("error while running draw2prompt");
}
