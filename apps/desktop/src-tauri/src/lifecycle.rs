//! Capture trigger routing (global shortcut / tray), pre-warmed overlay handoff with deadline
//! watchdog and re-creation, overlay hide, and recent-session re-open.

use crate::errors::{AppError, ErrorCode};
use crate::overlay::{OverlayPhase, OVERLAY_READY_TIMEOUT};
use crate::platform::{self, CapturedMonitor};
use crate::state::{AppState, CaptureFrameMeta, SessionStatus, StoredFrame};
use serde::{Deserialize, Serialize};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder};
use ts_rs::TS;

pub const MAIN_LABEL: &str = "main";
pub const OVERLAY_LABEL: &str = "overlay";

/// Legacy path: the main window editor captures for itself (`start_monitor_capture`).
pub const EVT_TRIGGER_CAPTURE: &str = "draw2prompt://trigger-capture";
pub const EVT_CAPTURE_ERROR: &str = "draw2prompt://capture-error";
/// Overlay: fetch + decode + composite this frame, then report `overlay_report_ready`.
pub const EVT_OVERLAY_PREPARE: &str = "draw2prompt://overlay-prepare";
/// Overlay: clear the canvas (window is already cloaked), then `overlay_report_cleared`.
pub const EVT_OVERLAY_CLEAR: &str = "draw2prompt://overlay-clear";
/// Main: overlay missed its deadline; open this already-captured frame in the editor.
pub const EVT_CAPTURE_READY: &str = "draw2prompt://capture-ready";
/// Main: overlay handed its editor state over (`E`); call `take_editor_handoff`.
pub const EVT_EDITOR_OPEN: &str = "draw2prompt://editor-open";
pub const EVT_SESSION_REOPEN: &str = "draw2prompt://session-reopen";
pub const EVT_ANALYSIS_PROGRESS: &str = "draw2prompt://analysis-progress";
pub const EVT_UPDATE_REQUESTED: &str = "draw2prompt://update-check-requested";

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct OverlayPreparePayload {
    pub meta: CaptureFrameMeta,
    /// Serialized editor state to restore (re-opened sessions); `null` for fresh captures.
    pub editor_state_json: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct RecentSessionPayload {
    pub meta: CaptureFrameMeta,
    pub editor_state_json: String,
    /// `overlay` or `main`
    pub opened_in: String,
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_LABEL) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Captures the cursor monitor with our own windows out of the frame (no self-capture).
pub fn capture_hiding_own_windows(app: &AppHandle, restore_main: bool) -> Result<CapturedMonitor, AppError> {
    let main = app.get_webview_window(MAIN_LABEL);
    let main_visible = main
        .as_ref()
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if let (true, Some(w)) = (main_visible, main.as_ref()) {
        #[cfg(windows)]
        let _ = platform::cloak_window(w, true);
        let _ = w.hide();
        // Give the compositor a frame to drop the window before the screen is read.
        std::thread::sleep(Duration::from_millis(150));
    }
    let result = platform::capture_monitor_at_cursor();
    #[cfg(windows)]
    if let (true, Some(w)) = (main_visible, main.as_ref()) {
        let _ = platform::cloak_window(w, false);
    }
    if restore_main && main_visible {
        show_main(app);
    }
    result
}

pub fn new_frame_meta(
    session_id: String,
    generation: u64,
    source: &str,
    width_px: u32,
    height_px: u32,
    origin: (i32, i32),
    scale_factor: Option<f64>,
    windows: Vec<platform::WindowRect>,
) -> CaptureFrameMeta {
    CaptureFrameMeta {
        session_id,
        generation,
        capture_id: format!("cap_{}", uuid::Uuid::new_v4().simple()),
        frame_token: uuid::Uuid::new_v4().simple().to_string(),
        source: source.to_string(),
        width_px,
        height_px,
        origin_x: origin.0,
        origin_y: origin.1,
        scale_factor,
        windows,
    }
}

/// Stores a fresh screen capture as the only in-memory frame of a new session generation.
pub fn store_screen_frame(state: &AppState, captured: CapturedMonitor) -> Result<CaptureFrameMeta, AppError> {
    let mut inner = state.lock()?;
    let (generation, session_id) = inner.begin_new_session(SessionStatus::Capturing)?;
    let meta = new_frame_meta(
        session_id,
        generation,
        "screen",
        captured.width_px,
        captured.height_px,
        (captured.origin_x, captured.origin_y),
        Some(captured.scale_factor),
        captured.windows,
    );
    inner.frames.clear();
    inner.frames.insert(
        meta.frame_token.clone(),
        StoredFrame {
            meta: meta.clone(),
            rgba: Arc::new(captured.rgba),
        },
    );
    inner.transition(SessionStatus::SelectingRegion)?;
    Ok(meta)
}

fn position_overlay(overlay: &WebviewWindow, meta: &CaptureFrameMeta) {
    #[cfg(target_os = "macos")]
    {
        let scale = meta.scale_factor.filter(|s| *s > 0.0).unwrap_or(1.0);
        let _ = overlay.set_size(tauri::LogicalSize::new(
            meta.width_px as f64 / scale,
            meta.height_px as f64 / scale,
        ));
        let _ = overlay.set_position(tauri::LogicalPosition::new(
            meta.origin_x as f64 / scale,
            meta.origin_y as f64 / scale,
        ));
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = overlay.set_position(tauri::PhysicalPosition::new(meta.origin_x, meta.origin_y));
        let _ = overlay.set_size(tauri::PhysicalSize::new(meta.width_px, meta.height_px));
    }
}

fn window_builder<'a>(
    app: &'a AppHandle,
    label: &str,
) -> tauri::Result<WebviewWindowBuilder<'a, tauri::Wry, AppHandle>> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == label)
        .ok_or(tauri::Error::WindowNotFound)?;
    let builder = WebviewWindowBuilder::from_config(app, config)?;
    #[cfg(windows)]
    let builder = if label == OVERLAY_LABEL { builder.shadow(false) } else { builder };
    Ok(builder)
}

/// Call only after `AppState` is managed: the pages invoke commands as soon as they load.
pub fn create_windows(app: &AppHandle) -> tauri::Result<()> {
    for label in [MAIN_LABEL, OVERLAY_LABEL] {
        window_builder(app, label)?.build()?;
    }
    Ok(())
}

/// Destroys and rebuilds the hidden overlay window. The new page must call `overlay_attach`.
pub fn recreate_overlay(app: &AppHandle) -> Result<(), AppError> {
    if let Some(w) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = w.destroy();
    }
    let mut last_err = String::new();
    for _ in 0..20 {
        if app.get_webview_window(OVERLAY_LABEL).is_none() {
            match window_builder(app, OVERLAY_LABEL).and_then(|b| b.focused(false).build()) {
                Ok(_) => return Ok(()),
                Err(e) => last_err = e.to_string(),
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Err(AppError::new(
        ErrorCode::OverlayNotReady,
        format!("overlay re-creation failed: {last_err}"),
    ))
}

/// Cloak first, then ask the overlay to clear its canvas (no ghost frame on the next reveal).
pub fn hide_overlay(app: &AppHandle, state: &AppState) {
    let must_park = state.lock().map(|mut i| i.overlay.begin_hide()).unwrap_or(false);
    if let Some(w) = app.get_webview_window(OVERLAY_LABEL) {
        if must_park {
            if platform::park_overlay_window(&w).is_err() {
                let _ = w.hide();
            }
            let _ = w.emit_to(OVERLAY_LABEL, EVT_OVERLAY_CLEAR, ());
        } else {
            let _ = w.hide();
        }
    }
}

/// Hands a stored frame to the parked overlay and arms the deadline watchdog.
/// If emitting to the overlay fails after `begin()`, resets the controller and recreates the
/// overlay so it can never get stuck in `Preparing`.
fn route_to_overlay(
    app: &AppHandle,
    state: &AppState,
    meta: &CaptureFrameMeta,
    editor_state_json: Option<String>,
) -> Result<(), AppError> {
    let overlay = app
        .get_webview_window(OVERLAY_LABEL)
        .ok_or_else(|| AppError::new(ErrorCode::OverlayNotReady, "overlay window missing"))?;
    state
        .lock()?
        .overlay
        .begin(&meta.frame_token, Instant::now(), OVERLAY_READY_TIMEOUT)?;
    position_overlay(&overlay, meta);
    let payload = OverlayPreparePayload {
        meta: meta.clone(),
        editor_state_json,
    };
    if let Err(e) = overlay.emit_to(OVERLAY_LABEL, EVT_OVERLAY_PREPARE, &payload) {
        if let Ok(mut inner) = state.lock() {
            inner.overlay.reset_for_recreate();
        }
        let app2 = app.clone();
        std::thread::spawn(move || {
            let _ = recreate_overlay(&app2);
        });
        show_main(app);
        let _ = app.emit_to(MAIN_LABEL, EVT_CAPTURE_READY, &payload);
        return Err(AppError::new(ErrorCode::OverlayNotReady, format!("overlay emit: {e}")));
    }

    let app2 = app.clone();
    let token = meta.frame_token.clone();
    std::thread::spawn(move || {
        std::thread::sleep(OVERLAY_READY_TIMEOUT + Duration::from_millis(50));
        let state = app2.state::<AppState>();
        let timed_out = state
            .lock()
            .map(|mut i| i.overlay.check_timeout(&token, Instant::now()))
            .unwrap_or(false);
        if timed_out {
            // The window never became visible (still cloaked), so nothing stale was shown.
            let _ = recreate_overlay(&app2);
            show_main(&app2);
            let _ = app2.emit_to(MAIN_LABEL, EVT_CAPTURE_READY, &payload);
        }
    });
    Ok(())
}

fn overlay_ready(state: &AppState) -> Result<bool, AppError> {
    let inner = state.lock()?;
    Ok(inner.overlay.can_begin())
}

pub struct CaptureInFlightGuard<'a>(&'a std::sync::atomic::AtomicBool);

impl<'a> CaptureInFlightGuard<'a> {
    pub fn try_acquire(flag: &'a std::sync::atomic::AtomicBool) -> Option<Self> {
        flag.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Self(flag))
    }
}

impl Drop for CaptureInFlightGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Global shortcut / tray "Capture": pre-warmed overlay when attached, else the legacy main path.
/// Serialized via `capture_in_flight` so rapid shortcut/tray bursts cannot overlap.
pub fn trigger_capture(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let Some(_guard) = CaptureInFlightGuard::try_acquire(&state.capture_in_flight) else {
            return;
        };
        if let Err(e) = trigger_capture_blocking(&app, &state) {
            show_main(&app);
            let _ = app.emit_to(MAIN_LABEL, EVT_CAPTURE_ERROR, &e);
            if let Ok(mut inner) = state.lock() {
                inner.active_error = Some(format!("{:?}: {}", e.code, e.detail));
            }
        }
    });
}

fn trigger_capture_blocking(app: &AppHandle, state: &AppState) -> Result<(), AppError> {
    if state.lock()?.overlay.phase() == OverlayPhase::Visible {
        hide_overlay(app, state);
    }
    if !overlay_ready(state)? {
        let _ = app.emit_to(MAIN_LABEL, EVT_TRIGGER_CAPTURE, ());
        return Ok(());
    }
    let captured = capture_hiding_own_windows(app, false)?;
    let meta = store_screen_frame(state, captured)?;
    route_to_overlay(app, state, &meta, None)
}

fn restore_recent(state: &AppState) -> Result<(CaptureFrameMeta, String), AppError> {
    let mut inner = state.lock()?;
    if inner.valid_recent_session().is_none() {
        return Err(AppError::new(
            ErrorCode::SessionExpired,
            "no recent session to re-open (kept for 5 minutes)",
        ));
    }
    let recent = inner
        .recent_session
        .take()
        .ok_or_else(|| AppError::internal("recent session vanished"))?;
    let (generation, session_id) = inner.begin_new_session(SessionStatus::Annotating)?;
    let old = recent.frame.meta;
    let mut meta = new_frame_meta(
        session_id,
        generation,
        &old.source,
        old.width_px,
        old.height_px,
        (old.origin_x, old.origin_y),
        old.scale_factor,
        old.windows,
    );
    let editor_state_json = if recent.copied {
        let field = |id: &str| format!(r#""captureId":"{id}""#);
        recent.editor_state_json.replace(&field(&old.capture_id), &field(&meta.capture_id))
    } else {
        meta.capture_id = old.capture_id;
        recent.editor_state_json
    };
    inner.frames.clear();
    inner.frames.insert(
        meta.frame_token.clone(),
        StoredFrame {
            meta: meta.clone(),
            rgba: recent.frame.rgba,
        },
    );
    Ok((meta, editor_state_json))
}

/// Re-opens the session cancelled with Esc or copied with Mode 0 (within 5 minutes).
pub fn reopen_recent(app: &AppHandle, state: &AppState) -> Result<RecentSessionPayload, AppError> {
    let (meta, editor_state_json) = restore_recent(state)?;
    let opened_in = if meta.source == "screen" && overlay_ready(state)?
        && route_to_overlay(app, state, &meta, Some(editor_state_json.clone())).is_ok()
    {
        OVERLAY_LABEL
    } else {
        show_main(app);
        MAIN_LABEL
    };
    let payload = RecentSessionPayload {
        meta,
        editor_state_json,
        opened_in: opened_in.to_string(),
    };
    if opened_in == MAIN_LABEL {
        let _ = app.emit_to(MAIN_LABEL, EVT_SESSION_REOPEN, &payload);
    }
    Ok(payload)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::SettingsV1;
    use std::path::PathBuf;

    fn state_with_frame() -> (AppState, String) {
        let state = AppState::new(SettingsV1::default(), PathBuf::from("s.json"), PathBuf::from("tmp"));
        let captured = CapturedMonitor {
            width_px: 2,
            height_px: 1,
            origin_x: 0,
            origin_y: 0,
            scale_factor: 2.0,
            rgba: vec![7; 8],
            windows: Vec::new(),
        };
        let id = store_screen_frame(&state, captured).unwrap().capture_id;
        (state, id)
    }

    fn editor_state(id: &str) -> String {
        format!(r#"{{"session":{{"captureId":"{id}","globalMemo":"say \"captureId\":\"{id}\""}},"selecting":false}}"#)
    }

    #[test]
    fn a_copied_session_reopens_with_its_edits_under_a_new_capture_id() {
        let (state, id) = state_with_frame();
        state.lock().unwrap().finish_copied_session(Some(editor_state(&id)));
        assert!(state.lock().unwrap().frames.is_empty());
        let (meta, json) = restore_recent(&state).unwrap();
        assert_ne!(meta.capture_id, id);
        assert_eq!((meta.width_px, meta.height_px, meta.scale_factor), (2, 1, Some(2.0)));
        let parsed: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed["session"]["captureId"], meta.capture_id.as_str());
        assert_eq!(parsed["session"]["globalMemo"], format!(r#"say "captureId":"{id}""#));
        let inner = state.lock().unwrap();
        inner.require_active_frame(&meta.capture_id).unwrap();
        assert!(inner.require_active_frame(&id).is_err());
        assert_eq!(*inner.frames[&meta.frame_token].rgba, vec![7; 8]);
        drop(inner);
        assert_eq!(restore_recent(&state).unwrap_err().code, ErrorCode::SessionExpired);
    }

    #[test]
    fn a_cancelled_session_keeps_its_capture_id_and_a_copy_without_state_leaves_nothing() {
        let (state, id) = state_with_frame();
        state.lock().unwrap().cancel_session(Some(editor_state(&id))).unwrap();
        let (meta, json) = restore_recent(&state).unwrap();
        assert_eq!((meta.capture_id.as_str(), json), (id.as_str(), editor_state(&id)));
        state.lock().unwrap().finish_copied_session(None);
        assert!(state.lock().unwrap().frames.is_empty());
        assert_eq!(restore_recent(&state).unwrap_err().code, ErrorCode::SessionExpired);
    }
}
