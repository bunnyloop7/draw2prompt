//! Tauri IPC surface. Every command checks the calling window label against a fixed policy:
//! settings, credentials, doctor and consent are `main`-only; overlay lifecycle reports are
//! `overlay`-only.

pub mod analysis;
pub mod settings;

use crate::errors::{AppError, ErrorCode};
use crate::image_input;
use crate::lifecycle::{self, MAIN_LABEL, OVERLAY_LABEL};
use crate::overlay::{OverlayReadyStage, OverlayStatus, ReadyDecision};
use crate::platform;
use crate::providers::{self, external};
use crate::state::{
    AppState, CaptureFrameMeta, EditorHandoff, LastResultEntry, LastResultSummary, RecentSession,
    RecentSessionSummary, SessionStateSnapshot, SessionStatus, StoredFrame,
};
use crate::storage::TempCaptureStore;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::sync::Arc;
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use ts_rs::TS;

/// Extracts the raw binary body from a Tauri v2 `InvokeBody::Raw` request.
pub fn raw_body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<&'a [u8], AppError> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.as_slice()),
        tauri::ipc::InvokeBody::Json(_) => Err(AppError::new(
            ErrorCode::InternalStateError,
            "expected raw binary IPC payload",
        )),
    }
}

/// Unpacks `[u32_le meta_len][UTF-8 JSON meta][raw binary payload]` without JSON array expansion
/// or HTTP header size limits.
pub fn unpack_binary_envelope<T: DeserializeOwned>(body: &[u8]) -> Result<(T, &[u8]), AppError> {
    const MAX_META_BYTES: usize = 4 * 1024 * 1024;
    if body.len() < 4 {
        return Err(AppError::new(ErrorCode::ImageInvalidOrTooLarge, "binary payload truncated"));
    }
    let meta_len = u32::from_le_bytes([body[0], body[1], body[2], body[3]]) as usize;
    if meta_len > MAX_META_BYTES || body.len() < 4 + meta_len {
        return Err(AppError::new(ErrorCode::ImageInvalidOrTooLarge, "binary payload metadata out of bounds"));
    }
    let meta: T = serde_json::from_slice(&body[4..4 + meta_len])
        .map_err(|e| AppError::new(ErrorCode::InternalStateError, format!("invalid binary IPC metadata: {e}")))?;
    Ok((meta, &body[4 + meta_len..]))
}

pub const MAIN_ONLY: &[&str] = &[MAIN_LABEL];
pub const OVERLAY_ONLY: &[&str] = &[OVERLAY_LABEL];
pub const ANY_UI: &[&str] = &[MAIN_LABEL, OVERLAY_LABEL];

pub fn label_allowed(label: &str, allowed: &[&str]) -> bool {
    allowed.contains(&label)
}

pub fn guard(window: &WebviewWindow, allowed: &[&str]) -> Result<(), AppError> {
    if label_allowed(window.label(), allowed) {
        Ok(())
    } else {
        Err(AppError::new(
            ErrorCode::InternalStateError,
            format!("command not allowed from window '{}'", window.label()),
        ))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct CommitResultPayload {
    pub temp_png_path: Option<String>,
    pub clipboard_written: bool,
    pub clipboard_conflict: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct EditorHandoffPayload {
    pub session_id: String,
    pub meta: CaptureFrameMeta,
    pub editor_state_json: String,
}

#[tauri::command]
pub fn get_session_state(window: WebviewWindow, state: State<'_, AppState>) -> Result<SessionStateSnapshot, AppError> {
    guard(&window, ANY_UI)?;
    Ok(state.lock()?.snapshot())
}

/// Main-window capture (legacy path and editor "capture again"). Hides our own windows first.
#[tauri::command]
pub async fn start_monitor_capture(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<CaptureFrameMeta, AppError> {
    guard(&window, ANY_UI)?;
    lifecycle::hide_overlay(&app, &state);
    let app2 = app.clone();
    let captured = tauri::async_runtime::spawn_blocking(move || {
        let st = app2.state::<AppState>();
        let _guard = lifecycle::CaptureInFlightGuard::try_acquire(&st.capture_in_flight)
            .ok_or_else(|| AppError::new(ErrorCode::OverlayNotReady, "another screen capture is already running"))?;
        lifecycle::capture_hiding_own_windows(&app2, true)
    })
        .await
        .map_err(|e| AppError::internal(format!("capture task: {e}")))??;
    let meta = lifecycle::store_screen_frame(&state, captured)?;
    // The main-window editor displays this frame (also when the app was resident in the tray).
    if window.label() == MAIN_LABEL {
        lifecycle::show_main(&app);
    }
    Ok(meta)
}

/// Binary IPC (`tauri::ipc::Response`): raw RGBA without JSON serialization; releases the state
/// mutex before copying pixels.
#[tauri::command]
pub fn get_frame_rgba_binary(
    window: WebviewWindow,
    state: State<'_, AppState>,
    frame_token: String,
) -> Result<tauri::ipc::Response, AppError> {
    guard(&window, ANY_UI)?;
    let rgba = {
        let inner = state.lock()?;
        inner
            .frames
            .get(&frame_token)
            .ok_or_else(|| AppError::new(ErrorCode::SessionExpired, "frame token expired or unknown"))?
            .rgba
            .clone()
    };
    Ok(tauri::ipc::Response::new(rgba.as_ref().clone()))
}

fn store_still_frame(state: &AppState, source: &str, w: u32, h: u32, rgba: Vec<u8>) -> Result<CaptureFrameMeta, AppError> {
    let mut inner = state.lock()?;
    let (generation, session_id) = inner.begin_new_session(SessionStatus::Annotating)?;
    let meta = lifecycle::new_frame_meta(session_id, generation, source, w, h, (0, 0), None, Vec::new());
    inner.frames.clear();
    inner.frames.insert(meta.frame_token.clone(), StoredFrame { meta: meta.clone(), rgba: Arc::new(rgba) });
    Ok(meta)
}

#[tauri::command]
pub fn open_clipboard_image_session(window: WebviewWindow, state: State<'_, AppState>) -> Result<CaptureFrameMeta, AppError> {
    guard(&window, ANY_UI)?;
    let (w, h, rgba) = platform::read_clipboard_image()?;
    store_still_frame(&state, "clipboard", w, h, rgba)
}

/// PNG/JPEG/WebP/BMP, <= 50 MiB, <= 8K pixels; EXIF orientation applied; first animation frame.
/// Accepts raw binary bytes via `tauri::ipc::Request` (no JSON integer-array expansion).
#[tauri::command]
pub fn open_still_image_bytes(
    window: WebviewWindow,
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<CaptureFrameMeta, AppError> {
    guard(&window, ANY_UI)?;
    let bytes = raw_body(&request)?;
    let decoded = image_input::decode_still_image(bytes)?;
    store_still_frame(&state, "file", decoded.width, decoded.height, decoded.rgba)
}

#[tauri::command]
pub fn open_still_image_path(
    window: WebviewWindow,
    state: State<'_, AppState>,
    path: String,
) -> Result<CaptureFrameMeta, AppError> {
    guard(&window, MAIN_ONLY)?;
    let p = std::path::Path::new(&path);
    let meta = std::fs::metadata(p).map_err(|e| {
        AppError::new(ErrorCode::ImageInvalidOrTooLarge, format!("cannot read dropped file: {e}"))
    })?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > 50 * 1024 * 1024 {
        return Err(AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            "dropped file is empty, not a regular file, or exceeds 50 MiB",
        ));
    }
    let bytes = std::fs::read(p).map_err(|e| {
        AppError::new(ErrorCode::ImageInvalidOrTooLarge, format!("cannot read dropped file: {e}"))
    })?;
    let decoded = image_input::decode_still_image(&bytes)?;
    store_still_frame(&state, "file", decoded.width, decoded.height, decoded.rgba)
}

#[tauri::command]
pub fn copy_plain_text(window: WebviewWindow, text: String) -> Result<(), AppError> {
    guard(&window, ANY_UI)?;
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.len() > 256 {
        return Err(AppError::new(ErrorCode::InternalStateError, "invalid clipboard text payload"));
    }
    platform::write_clipboard_text(trimmed)
}

#[derive(Debug, Deserialize)]
struct CommitMode0Meta {
    capture_id: String,
    mode0_text: String,
    geometry_json: String,
    copy_mode: String,
    save_temp_file: bool,
}

/// Mode 0 copy. Accepts binary envelope `[u32_le meta_len][CommitMode0Meta JSON][PNG bytes]`.
/// The temp PNG path (WSL-converted when enabled) is substituted only here, into final clipboard text.
#[tauri::command]
pub fn commit_mode0_copy(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<CommitResultPayload, AppError> {
    guard(&window, ANY_UI)?;
    let (meta, png_bytes): (CommitMode0Meta, &[u8]) = unpack_binary_envelope(raw_body(&request)?)?;
    let clean_png = providers::reencode_clean_sdr_png(png_bytes)?;
    let (temp_dir, wsl) = {
        let inner = state.lock()?;
        inner.require_active_frame(&meta.capture_id)?;
        (inner.temp_dir.clone(), inner.settings.wsl_path_conversion)
    };
    let temp_png_path = if meta.save_temp_file {
        Some(TempCaptureStore::new(temp_dir).save_annotated_png(&meta.capture_id, &clean_png)?)
    } else {
        None
    };
    let final_text = external::finalize_clipboard_text(&meta.mode0_text, temp_png_path.as_deref(), wsl);

    let mut inner = state.lock()?;
    inner.require_active_frame(&meta.capture_id)?;
    if inner.status.is_resting() && inner.status != SessionStatus::ClipboardConflict {
        inner.transition(SessionStatus::Annotating)?;
    }
    inner.transition(SessionStatus::Copying)?;
    let written = if meta.copy_mode == "image" {
        platform::write_clipboard_png(&clean_png)
    } else {
        platform::write_clipboard_text(&final_text)
    };
    if let Err(e) = written {
        let _ = inner.transition(SessionStatus::Failed);
        inner.active_error = Some(e.detail.clone());
        return Err(e);
    }
    let session_id = inner.session_id.clone();
    inner.last_result = Some(LastResultEntry {
        capture_id: meta.capture_id,
        session_id,
        mode0_text: final_text,
        analysis_text: None,
        geometry_json: meta.geometry_json,
        png_bytes: clean_png,
        temp_png_path: temp_png_path.clone(),
        clipboard_conflict_pending: false,
        created_at: Instant::now(),
    });
    inner.transition(SessionStatus::Complete)?;
    inner.frames.clear();
    inner.recent_session = None;
    inner.last_preview_png = None;
    drop(inner);
    lifecycle::hide_overlay(&app, &state);
    Ok(CommitResultPayload {
        temp_png_path: temp_png_path.map(|p| p.display().to_string()),
        clipboard_written: true,
        clipboard_conflict: false,
    })
}

#[tauri::command]
pub fn get_last_result_summary(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<LastResultSummary>, AppError> {
    guard(&window, ANY_UI)?;
    let mut inner = state.lock()?;
    Ok(inner.valid_last_result().map(|r| LastResultSummary {
        capture_id: r.capture_id.clone(),
        session_id: r.session_id.clone(),
        mode0_text: r.mode0_text.clone(),
        analysis_text: r.analysis_text.clone(),
        geometry_json: r.geometry_json.clone(),
        temp_png_path: r.temp_png_path.as_ref().map(|p| p.display().to_string()),
        clipboard_conflict_pending: r.clipboard_conflict_pending,
        age_seconds: r.created_at.elapsed().as_secs(),
    }))
}

/// Re-copies the last result (5-minute in-memory window) without changing the session state.
#[tauri::command]
pub fn recopy_last_result(window: WebviewWindow, state: State<'_, AppState>, as_image: bool) -> Result<(), AppError> {
    guard(&window, ANY_UI)?;
    let (png, text) = {
        let mut inner = state.lock()?;
        let entry = inner.valid_last_result().ok_or_else(|| {
            AppError::new(ErrorCode::SessionExpired, "no recent result in memory (expired after 5 minutes)")
        })?;
        (
            entry.png_bytes.clone(),
            entry.analysis_text.clone().unwrap_or_else(|| entry.mode0_text.clone()),
        )
    };
    if as_image {
        platform::write_clipboard_png(&png)
    } else {
        platform::write_clipboard_text(&text)
    }
}

/// Esc: cancels the session (and any analysis) and keeps frame + editor state for 5 minutes.
#[tauri::command]
pub fn cancel_current_session(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    editor_state_json: Option<String>,
) -> Result<(), AppError> {
    guard(&window, ANY_UI)?;
    {
        let mut inner = state.lock()?;
        inner.cancel_analysis();
        let frame_token = inner.frames.keys().next().cloned();
        if let Some(token) = frame_token {
            if let Some(frame) = inner.frames.remove(&token) {
                inner.recent_session = Some(RecentSession {
                    frame,
                    editor_state_json: editor_state_json.unwrap_or_else(|| "{}".to_string()),
                    created_at: Instant::now(),
                });
            }
        }
        inner.frames.clear();
        inner.editor_handoff = None;
        inner.last_preview_png = None;
        if !inner.status.is_resting() {
            inner.transition(SessionStatus::Cancelled)?;
        }
        inner.generation += 1;
    }
    lifecycle::hide_overlay(&app, &state);
    Ok(())
}

#[tauri::command]
pub fn reopen_recent_session(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<lifecycle::RecentSessionPayload, AppError> {
    guard(&window, ANY_UI)?;
    lifecycle::reopen_recent(&app, &state)
}

#[tauri::command]
pub fn get_recent_session_summary(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<RecentSessionSummary>, AppError> {
    guard(&window, ANY_UI)?;
    let mut inner = state.lock()?;
    Ok(inner.valid_recent_session().map(|r| RecentSessionSummary {
        session_id: r.frame.meta.session_id.clone(),
        capture_id: r.frame.meta.capture_id.clone(),
        width_px: r.frame.meta.width_px,
        height_px: r.frame.meta.height_px,
        age_seconds: r.created_at.elapsed().as_secs(),
    }))
}

// ---------------------------------------------------------------------------
// Overlay lifecycle (overlay window only)
// ---------------------------------------------------------------------------

/// The overlay may remember only the capture mode, never submit an entire settings object.
#[tauri::command]
pub fn overlay_set_capture_mode(
    window: WebviewWindow,
    state: State<'_, AppState>,
    mode: crate::storage::CaptureRegionMode,
) -> Result<(), AppError> {
    guard(&window, OVERLAY_ONLY)?;
    let mut inner = state.lock()?;
    let previous = inner.settings.last_capture_mode;
    inner.settings.last_capture_mode = mode;
    if let Err(e) = settings::persist(&inner) {
        inner.settings.last_capture_mode = previous;
        return Err(e);
    }
    Ok(())
}

/// Called by the overlay page once loaded: marks it pre-warmed and parks it (cloaked/alpha 0).
#[tauri::command]
pub fn overlay_attach(window: WebviewWindow, state: State<'_, AppState>) -> Result<OverlayStatus, AppError> {
    guard(&window, OVERLAY_ONLY)?;
    platform::park_overlay_window(&window)?;
    let mut inner = state.lock()?;
    inner.overlay.attach();
    Ok(inner.overlay.status())
}

#[tauri::command]
pub fn overlay_report_ready(
    window: WebviewWindow,
    state: State<'_, AppState>,
    frame_token: String,
    stage: OverlayReadyStage,
) -> Result<OverlayStatus, AppError> {
    guard(&window, OVERLAY_ONLY)?;
    let decision = state.lock()?.overlay.report(&frame_token, stage, Instant::now());
    if decision == ReadyDecision::Reveal {
        platform::reveal_overlay_window(&window)?;
        state.lock()?.overlay.mark_visible(&frame_token);
    }
    Ok(state.lock()?.overlay.status())
}

#[tauri::command]
pub fn overlay_report_cleared(window: WebviewWindow, state: State<'_, AppState>) -> Result<OverlayStatus, AppError> {
    guard(&window, OVERLAY_ONLY)?;
    let mut inner = state.lock()?;
    inner.overlay.report_cleared();
    Ok(inner.overlay.status())
}

#[tauri::command]
pub fn get_overlay_status(window: WebviewWindow, state: State<'_, AppState>) -> Result<OverlayStatus, AppError> {
    guard(&window, ANY_UI)?;
    Ok(state.lock()?.overlay.status())
}

/// `E` in the overlay: hand the in-progress editor state to the main window.
#[tauri::command]
pub fn overlay_open_editor(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    editor_state_json: String,
) -> Result<(), AppError> {
    guard(&window, OVERLAY_ONLY)?;
    let (session_id, frame_token) = {
        let mut inner = state.lock()?;
        let session_id = inner
            .session_id
            .clone()
            .ok_or_else(|| AppError::new(ErrorCode::SessionExpired, "no active session"))?;
        let frame_token = inner
            .frames
            .keys()
            .next()
            .cloned()
            .ok_or_else(|| AppError::new(ErrorCode::SessionExpired, "no frame for this session"))?;
        inner.editor_handoff = Some(EditorHandoff {
            session_id: session_id.clone(),
            frame_token: frame_token.clone(),
            editor_state_json,
        });
        (session_id, frame_token)
    };
    lifecycle::hide_overlay(&app, &state);
    lifecycle::show_main(&app);
    let _ = app.emit_to(
        MAIN_LABEL,
        lifecycle::EVT_EDITOR_OPEN,
        serde_json::json!({ "session_id": session_id, "frame_token": frame_token }),
    );
    Ok(())
}

#[tauri::command]
pub fn take_editor_handoff(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<EditorHandoffPayload>, AppError> {
    guard(&window, MAIN_ONLY)?;
    let mut inner = state.lock()?;
    let Some(handoff) = inner.editor_handoff.take() else { return Ok(None) };
    if inner.session_id.as_deref() != Some(handoff.session_id.as_str()) {
        return Ok(None);
    }
    let meta = inner
        .frames
        .get(&handoff.frame_token)
        .map(|f| f.meta.clone())
        .ok_or_else(|| AppError::new(ErrorCode::SessionExpired, "handoff frame expired"))?;
    Ok(Some(EditorHandoffPayload {
        session_id: handoff.session_id,
        meta,
        editor_state_json: handoff.editor_state_json,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_label_policy_table() {
        assert!(label_allowed("main", MAIN_ONLY));
        assert!(!label_allowed("overlay", MAIN_ONLY));
        assert!(label_allowed("overlay", OVERLAY_ONLY));
        assert!(!label_allowed("main", OVERLAY_ONLY));
        assert!(label_allowed("main", ANY_UI) && label_allowed("overlay", ANY_UI));
        assert!(!label_allowed("devtools", ANY_UI));
        assert!(!label_allowed("", ANY_UI));
    }

    #[test]
    fn overlay_capability_is_window_and_event_only() {
        let cap: serde_json::Value =
            serde_json::from_str(include_str!("../../capabilities/overlay.json")).unwrap();
        assert_eq!(cap["windows"], serde_json::json!(["overlay"]));
        for permission in cap["permissions"].as_array().unwrap() {
            assert!(matches!(permission.as_str(), Some("core:window:allow-hide"
                | "core:window:allow-show" | "core:window:allow-set-focus" | "core:event:default")));
        }
    }

    #[test]
    fn binary_envelope_roundtrips_meta_and_raw_bytes() {
        #[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
        struct M { a: String, n: u32 }
        let json = serde_json::to_vec(&M { a: "한글".into(), n: 42 }).unwrap();
        let mut buf = (json.len() as u32).to_le_bytes().to_vec();
        buf.extend_from_slice(&json);
        buf.extend_from_slice(&[0x89, b'P', b'N', b'G']);
        let (m, bytes): (M, &[u8]) = unpack_binary_envelope(&buf).unwrap();
        assert_eq!(m, M { a: "한글".into(), n: 42 });
        assert_eq!(bytes, &[0x89, b'P', b'N', b'G']);
        assert!(unpack_binary_envelope::<M>(&[1, 0]).is_err());
        assert!(unpack_binary_envelope::<M>(&[99, 0, 0, 0, b'{', b'}']).is_err());
    }
}
