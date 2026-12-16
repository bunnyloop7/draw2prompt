pub mod errors;
pub mod ipc;
pub mod platform;
pub mod providers;
pub mod state;
pub mod storage;

use crate::state::AppState;
use crate::storage::{load_settings, TempCaptureStore};
use tauri::{
    http::{Response, StatusCode},
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = app.emit("draw2prompt://trigger-capture", ());
                        if let Some(main_win) = app.get_webview_window("main") {
                            let _ = main_win.show();
                            let _ = main_win.set_focus();
                        }
                    }
                })
                .build(),
        )
        .register_uri_scheme_protocol("drawframe", |ctx, request| {
            let token = request
                .uri()
                .path()
                .trim_start_matches('/')
                .to_string();
            let app_handle = ctx.app_handle();
            let state = app_handle.state::<AppState>();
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
                    .body(rgba)
                    .unwrap_or_else(|_| Response::new(Vec::new())),
                None => Response::builder()
                    .status(StatusCode::NOT_FOUND)
                    .body(b"frame not found".to_vec())
                    .unwrap_or_else(|_| Response::new(Vec::new())),
            }
        })
        .setup(|app| {
            let app_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("draw2prompt"));
            let settings_path = app_data.join("settings.json");
            let temp_dir = app_data.join("tmp");

            let settings = load_settings(&settings_path).unwrap_or_default();
            let initial_shortcut = settings.global_shortcut.clone();
            let temp_store = TempCaptureStore::new(temp_dir.clone());
            let _ = temp_store.cleanup_expired();

            app.manage(AppState::new(settings, settings_path, temp_dir));

            // Register initial global shortcut (best-effort; conflict does not crash startup)
            let _ = app.global_shortcut().register(initial_shortcut.as_str());

            // Resident system tray menu
            if let Ok(capture_i) = MenuItem::with_id(app, "capture", "Capture Screen", true, None::<&str>) {
                if let Ok(open_i) = MenuItem::with_id(app, "open", "Open Editor", true, None::<&str>) {
                    if let Ok(quit_i) = MenuItem::with_id(app, "quit", "Quit draw2prompt", true, None::<&str>) {
                        if let Ok(menu) = Menu::with_items(app, &[&capture_i, &open_i, &quit_i]) {
                            let mut tray = TrayIconBuilder::new().menu(&menu).on_menu_event(|app, event| {
                                match event.id.as_ref() {
                                    "capture" => {
                                        let _ = app.emit("draw2prompt://trigger-capture", ());
                                    }
                                    "open" => {
                                        if let Some(w) = app.get_webview_window("main") {
                                            let _ = w.show();
                                            let _ = w.set_focus();
                                        }
                                    }
                                    "quit" => app.exit(0),
                                    _ => {}
                                }
                            });
                            if let Some(icon) = app.default_window_icon() {
                                tray = tray.icon(icon.clone());
                            }
                            let _ = tray.build(app);
                        }
                    }
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ipc::get_session_state,
            ipc::get_settings,
            ipc::save_settings,
            ipc::save_mode1_api_key,
            ipc::start_monitor_capture,
            ipc::get_frame_rgba_binary,
            ipc::open_clipboard_image_session,
            ipc::open_still_image_bytes,
            ipc::commit_mode0_copy,
            ipc::get_last_result_summary,
            ipc::recopy_last_result,
            ipc::cancel_current_session,
            ipc::diagnose_cli_fast,
            ipc::run_mode1_background_analysis,
            ipc::run_mode2_background_analysis,
            ipc::update_global_shortcut,
            ipc::record_user_consent_timestamp,
        ])
        .run(tauri::generate_context!())
        .expect("error while running draw2prompt");
}
